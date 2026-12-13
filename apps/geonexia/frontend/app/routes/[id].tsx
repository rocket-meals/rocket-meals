import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import {
	MyMap,
	MyMapHandle,
	SettingsList,
	SettingsListGroupTitle,
	SettingsListSelectOption,
	SettingsListSelectOptionItem,
	SettingsListTextInput,
	type SettingsListTextInputSuggestion,
	useMyScrollViewModal,
	useTheme,
	FontHelper,
} from 'repo-depkit-common-ui';
import { useDispatch, useSelector } from 'react-redux';

import { SavedRoute, loadRoute, loadRoutes, saveRoute, deleteRoute } from '../../helpers/RouteStorage';
import { deleteActivity, loadActivities, saveActivity, SavedActivity, RoutePoint } from '../../helpers/ActivityStorage';
import { generateRandomIdSuffix } from '../../helpers/IdHelper';
import SettingsListActivity from '../../components/SettingsListActivity';
import ActivityAggregateStatsSection from '../../components/ActivityAggregateStatsSection';
import SettingsListMapFeature from '../../components/SettingsListMapFeature';
import ModalTextInput from '../../components/ModalTextInput';
import CalendarDatePickerContent from '../../components/CalendarDatePicker';
import { HEX_TILE_SCRIPT } from '../../assets/hexTileScript';
import { isAvailable as isH3Available, computeRouteLengthKm, gridDisk, cellToLatLng, cellToBoundary, getResolution, polygonToCells, areNeighborCells, type CoordPair } from '../../helpers/H3Helper';
import { buildRouteDisplayData, computeHexBounds, computeEdgesFromHexTiles, computeEdgesFromRoutePoints } from '../../helpers/RouteDisplayHelper';
import type { MapFeatureInfo } from '../../helpers/RouteNameSuggestionHelper';
import { suggestRouteNamesForHexTiles } from '../../helpers/RouteNameSuggestionHelper';
import { queryTileFeaturesForHexCell } from '../../helpers/TileFeatureHelper';
import { ROUTE_NAME_LANDMARK_NAME_NULL_ALLOW } from '../../helpers/OpenMapTilesSchema';
import { computeActivityData, findEnclosedCellsFromHexTiles, RED_LINE_GRID_RESOLUTION, MIN_TILES_FOR_ENCLOSED_POLYGON, synthesizeManualActivityRoutePoints } from '../../helpers/ActivityMapRebuildHelper';
import { fetchRoadWaysForBounds, matchRouteToRoads } from '../../helpers/RoadMatchHelper';
import { pathLengthMeters } from '../../helpers/WalkRouter';
import type { AppDispatch, RootState } from '../../store/store';
import { startRun, markVisited, markEnclosed, addWalkedEdges } from '../../store/hexTileSlice';
import { useDebugMode } from '../../hooks/useDebugMode';
import useGeonexiaAlert from '../../hooks/useGeonexiaAlert';
import { getAppLanguage, useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import DetailHeroCard, { DetailHeroAction, DetailHeroActionRow, formatHeroDate, getSportHeroIcon, splitDistance, splitDuration, type DetailHeroStat } from '../../components/DetailHeroCard';
import EmptyState from '../../components/EmptyState';
import { GEONEXIA_BLUE, GEONEXIA_GREEN, LoadingDots } from '../../components/StartupLoader';

const DEFAULT_RUNNER_WEIGHT_KG = 75;
const KCAL_PER_KG_PER_KM = 0.9;
const AVERAGE_STRIDE_LENGTH_METERS = 0.77;
const FLUID_BASELINE_DURATION_SECONDS = 3600;
const FLUID_BASELINE_ML = 600;

const AUTO_ROTATE_SPEED_DEG_PER_S = 5;
const PRIMARY_COLOR = '#2563eb';

function todayString(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dateStringToStartOfDay(dateStr: string): number {
	const [year, month, day] = dateStr.split('-').map(Number);
	return new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
}

function formatDateDisplay(dateStr: string): string {
	const [year, month, day] = dateStr.split('-');
	return `${day}.${month}.${year}`;
}

type MapEditSubMode = 'add' | 'remove';

/** Aggregated feature entry keyed by layerId+name+class+subclass. */
type AggregatedFeatureEntry = {
	count: number;
	feature: MapFeatureInfo;
};

function featureAggregationKey(f: MapFeatureInfo): string {
	return `${f.layerId ?? ''}|${f.name ?? ''}|${f.class ?? ''}|${f.subclass ?? ''}`;
}

function buildAggregatedFeatures(featureMap: Record<string, MapFeatureInfo[]>): Record<string, AggregatedFeatureEntry> {
	const aggregated: Record<string, AggregatedFeatureEntry> = {};
	for (const features of Object.values(featureMap)) {
		for (const f of features) {
			const key = featureAggregationKey(f);
			const existing = aggregated[key];
			if (existing) {
				existing.count += 1;
			} else {
				aggregated[key] = { count: 1, feature: f };
			}
		}
	}
	return aggregated;
}

// Queries tile features for a list of hex cell ids, warning (and falling back
// to an empty feature list) for any cell whose query fails. `isCancelled` is
// polled between requests so an in-flight query loop can be abandoned early.
async function queryFeaturesForHexTiles(
	hexIds: string[],
	isCancelled: () => boolean,
	warnLabel: string,
): Promise<Record<string, MapFeatureInfo[]>> {
	const featureMap: Record<string, MapFeatureInfo[]> = {};
	for (const hexId of hexIds) {
		if (isCancelled()) return featureMap;
		try {
			const features = await queryTileFeaturesForHexCell( // NOSONAR S9382 - sequential on purpose: each iteration downloads vector tiles over HTTP from the public OpenFreeMap tile server, firing all hex cells in parallel would hammer it (isCancelled is also polled between requests)
				hexId,
				undefined,
				{ nameNullAllowList: ROUTE_NAME_LANDMARK_NAME_NULL_ALLOW },
			);
			featureMap[hexId] = features;
		} catch (err) {
			console.warn(`[RouteDetailScreen] Failed to query features for ${warnLabel}`, hexId, err);
			featureMap[hexId] = [];
		}
	}
	return featureMap;
}

// Computes the hex tiles enclosed by the route's loop: builds a closed ring
// from the ordered tile center points and fills it with polygonToCells, then
// excludes the route tiles themselves. See the call site for why this approach
// (rather than cellsToMultiPolygon + polygonToCells) is needed.
function computeEnclosedTilesForRoute(route: SavedRoute): string[] {
	const tiles: string[] = [];
	try {
		const firstTile = route.hexTiles[0];
		const lastTile = route.hexTiles.at(-1);
		if (firstTile && lastTile && route.hexTiles.length >= 3) {
			const res = getResolution(firstTile);

			// Check loop closure: first and last tiles must be adjacent (neighbors).
			if (areNeighborCells(firstTile, lastTile)) {
				// Build closed ring from ordered tile center points [lat, lng]
				const ring: CoordPair[] = route.hexTiles.map((cell) => cellToLatLng(cell) as CoordPair);
				ring.push(ring[0]); // close the ring

				// Fill the polygon interior with H3 cells, then exclude the route tiles
				const filledCells = polygonToCells([ring], res, false);
				const routeSet = new Set(route.hexTiles);
				for (const cell of filledCells) {
					if (!routeSet.has(cell)) {
						tiles.push(cell);
					}
				}
			}
		}
	} catch (err) {
		console.warn('[RouteDetailScreen] Failed to compute enclosed tiles:', err);
	}
	return tiles;
}

function formatDate(timestamp: number): string {
	return new Date(timestamp).toLocaleDateString(getAppLanguage(), {
		weekday: 'long',
		day: '2-digit',
		month: 'long',
		year: 'numeric',
	});
}

function getGroupPosition(idx: number, count: number): 'single' | 'top' | 'bottom' | 'middle' {
	if (count === 1) return 'single';
	if (idx === 0) return 'top';
	if (idx === count - 1) return 'bottom';
	return 'middle';
}

// ─── Manual Activity Modal Content ───────────────────────────────────────────

function ManualActivityContent({
	route,
	onSave,
	onClose,
	theme,
}: Readonly<{
	route: SavedRoute;
	onSave: (activity: SavedActivity) => void;
	onClose: () => void;
	theme: ReturnType<typeof useTheme>['theme'];
}>) {
	const [hours, setHours] = useState('');
	const [minutes, setMinutes] = useState('');
	const [seconds, setSeconds] = useState('');
	const [selectedDate, setSelectedDate] = useState(todayString());
	const { show: showCalendarModal, close: closeCalendarModal } = useMyScrollViewModal();

	const openCalendar = () => {
		showCalendarModal({
			title: 'Datum auswählen',
			children: (
				<CalendarDatePickerContent
					selectedDate={selectedDate}
					onSelect={(dateString) => {
						setSelectedDate(dateString);
						closeCalendarModal();
					}}
				/>
			),
		});
	};

	const handleSave = () => {
		const h = Number.parseInt(hours, 10) || 0;
		const m = Number.parseInt(minutes, 10) || 0;
		const s = Number.parseInt(seconds, 10) || 0;
		const totalSeconds = h * 3600 + m * 60 + s;
		if (totalSeconds <= 0) return;

		const startedAt = dateStringToStartOfDay(selectedDate);
		const hexTilesOrdered = route.hexTiles;
		const distanceKm = isH3Available() ? computeRouteLengthKm(hexTilesOrdered) : 0;
		const paceMinPerKm = distanceKm > 0 ? totalSeconds / 60 / distanceKm : 0;
		const kcal = Math.round(distanceKm * DEFAULT_RUNNER_WEIGHT_KG * KCAL_PER_KG_PER_KM);
		const steps = Math.round((distanceKm * 1000) / AVERAGE_STRIDE_LENGTH_METERS);
		const fluidNeedsMl = Math.round((totalSeconds / FLUID_BASELINE_DURATION_SECONDS) * FLUID_BASELINE_ML);

		// Synthesize route points from hex tile centers with evenly-distributed
		// timestamps so that rebuild / recalculate flows derive correct distance
		// and per-tile speed metrics. Each point is marked interpolated: true so
		// it is treated the same way as gap-filling points added to incomplete
		// recorded routes.
		const routePoints: RoutePoint[] = synthesizeManualActivityRoutePoints(
			hexTilesOrdered,
			startedAt,
			totalSeconds * 1000,
			distanceKm,
		);

		// Pre-compute enclosed tiles from the route hex tiles so they are stored
		// on the activity and used by the map rebuild / activity detail screen.
		let enclosedHexTiles: string[] = [];
		if (isH3Available() && hexTilesOrdered.length >= MIN_TILES_FOR_ENCLOSED_POLYGON) {
			try {
				enclosedHexTiles = findEnclosedCellsFromHexTiles(hexTilesOrdered, route.h3Resolution);
			} catch {
				// ignore – enclosed tiles remain empty if detection fails
			}
		}

		const activity: SavedActivity = {
			id: `${startedAt}-${generateRandomIdSuffix()}`,
			startedAt,
			endedAt: startedAt + totalSeconds * 1000,
			routePoints,
			stats: {
				distanceKm,
				durationSeconds: totalSeconds,
				paceMinPerKm,
				maxSpeedKmh: 0,
				minSpeedKmh: 0,
				avgSpeedKmh: distanceKm > 0 && totalSeconds > 0 ? (distanceKm / totalSeconds) * 3600 : 0,
				medianSpeedKmh: 0,
				kcal,
				steps,
				elevationGainM: 0,
				elevationLossM: 0,
				fluidNeedsMl,
			},
			routeId: route.id,
			h3Resolution: route.h3Resolution,
			hexTilesOrdered,
			visitedTileCount: hexTilesOrdered.length,
			enclosedTileCount: enclosedHexTiles.length,
			enclosedHexTiles,
			isManual: true,
		};
		activity.computed = computeActivityData(activity, enclosedHexTiles);
		onSave(activity);
	};

	const totalSeconds = (Number.parseInt(hours, 10) || 0) * 3600 + (Number.parseInt(minutes, 10) || 0) * 60 + (Number.parseInt(seconds, 10) || 0);

	return (
		<View style={{ paddingTop: 4, gap: 12 }}>
			<SettingsList
				leftIcon={<MaterialIcons name="calendar-today" size={20} color="#ffffff" />}
				iconBackgroundColor={PRIMARY_COLOR}
				title="Datum"
				value={formatDateDisplay(selectedDate)}
				groupPosition="single"
				onPress={openCalendar}
				rightIcon={<MaterialIcons name="chevron-right" size={20} color={theme.screen.icon} />}
			/>
			<Text style={{ fontSize: 14, lineHeight: 20, color: theme.screen.text }}>
				Dauer der Aktivität eingeben:
			</Text>
			<View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
				<ModalTextInput
					style={{ flex: 1, borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 16, color: theme.screen.text, borderColor: theme.screen.text + '33', backgroundColor: theme.screen.background, textAlign: 'center' }}
					placeholder="Std"
					placeholderTextColor={theme.screen.icon}
					value={hours}
					onChangeText={setHours}
					keyboardType="numeric"
					maxLength={2}
				/>
				<Text style={{ fontSize: 20, color: theme.screen.text, fontWeight: '700' }}>:</Text>
				<ModalTextInput
					style={{ flex: 1, borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 16, color: theme.screen.text, borderColor: theme.screen.text + '33', backgroundColor: theme.screen.background, textAlign: 'center' }}
					placeholder="Min"
					placeholderTextColor={theme.screen.icon}
					value={minutes}
					onChangeText={setMinutes}
					keyboardType="numeric"
					maxLength={2}
					autoFocus
				/>
				<Text style={{ fontSize: 20, color: theme.screen.text, fontWeight: '700' }}>:</Text>
				<ModalTextInput
					style={{ flex: 1, borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 16, color: theme.screen.text, borderColor: theme.screen.text + '33', backgroundColor: theme.screen.background, textAlign: 'center' }}
					placeholder="Sek"
					placeholderTextColor={theme.screen.icon}
					value={seconds}
					onChangeText={setSeconds}
					keyboardType="numeric"
					maxLength={2}
				/>
			</View>
			<TouchableOpacity
				style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 10, backgroundColor: '#2563eb', gap: 8, opacity: totalSeconds <= 0 ? 0.4 : 1 }}
				onPress={handleSave}
				disabled={totalSeconds <= 0}
				activeOpacity={0.8}
			>
				<MaterialIcons name="check" size={18} color="#ffffff" />
				<Text style={{ color: '#ffffff', fontSize: 15, fontWeight: '600' }}>Aktivität speichern</Text>
			</TouchableOpacity>
			<TouchableOpacity style={{ alignItems: 'center', paddingVertical: 10 }} onPress={onClose} activeOpacity={0.8}>
				<Text style={{ fontSize: 15, fontWeight: '500', color: theme.screen.text }}>Abbrechen</Text>
			</TouchableOpacity>
		</View>
	);
}

// ─── Reassign-activities modal content (shown when deleting a route that has activities) ────

function ReassignRouteContent({
	routes,
	onSelect,
	onCancel,
	theme,
}: Readonly<{
	routes: SavedRoute[];
	onSelect: (routeId: string) => void;
	onCancel: () => void;
	theme: ReturnType<typeof useTheme>['theme'];
}>) {
	return (
		<View style={{ paddingBottom: 24 }}>
			<SettingsListSelectOption
				options={routes.map((r) => ({ id: r.id, label: r.name }))}
				selectedOption={null}
				selectionColor={PRIMARY_COLOR}
				onSelect={(opt: SettingsListSelectOptionItem<string>) => onSelect(opt.id)}
			/>
			<TouchableOpacity
				style={{ alignItems: 'center', paddingVertical: 14, marginTop: 8 }}
				onPress={onCancel}
				activeOpacity={0.8}
			>
				<Text style={{ fontSize: 15, fontWeight: '500', color: theme.screen.text }}>Abbrechen</Text>
			</TouchableOpacity>
		</View>
	);
}

function RouteBackHeaderButton({ color, onPress }: Readonly<{ color: string; onPress: () => void }>) {
	return (
		<TouchableOpacity
			onPress={onPress}
			style={styles.headerBackButton}
			activeOpacity={0.7}
		>
			<MaterialIcons name="arrow-back" size={24} color={color} />
		</TouchableOpacity>
	);
}

function makeRouteHeaderLeft(color: string, onPress: () => void) {
	return () => <RouteBackHeaderButton color={color} onPress={onPress} />;
}

/**
 * Compute the derived, non-render values for the route detail screen: the
 * currently active tile list (edited vs. saved), its length/tile count, the
 * initial map center from the route bounds, and whether an anchor tile is
 * currently selected in "add" edit sub-mode.
 */
function computeRouteDetailDerivedState(
	route: SavedRoute,
	isEditing: boolean,
	editedHexTiles: string[],
	mapEditSubMode: MapEditSubMode,
	addAnchorTileIndex: number | null,
): {
	activeTiles: string[];
	distanceKm: number;
	tileCount: number;
	routeInitialCenter: { lat: number; lng: number } | undefined;
	addModeHasAnchor: boolean;
} {
	const activeTiles = isEditing ? editedHexTiles : route.hexTiles;
	// A planned route knows its real length along the paths.
	const distanceKm = !isEditing && route.plannedPath ? pathLengthMeters(route.plannedPath) / 1000 : computeRouteLengthKm(activeTiles);
	// A loop visits its start tile twice, count every tile once.
	const tileCount = new Set(activeTiles).size;

	// Compute initial map center from route bounds
	const bounds = computeHexBounds(route.hexTiles);
	const routeInitialCenter = bounds
		? { lat: (bounds.minLat + bounds.maxLat) / 2, lng: (bounds.minLng + bounds.maxLng) / 2 }
		: undefined;

	const addModeHasAnchor = isEditing && mapEditSubMode === 'add' && addAnchorTileIndex !== null;

	return { activeTiles, distanceKm, tileCount, routeInitialCenter, addModeHasAnchor };
}

/** Translation key of the sport label shown in the hero eyebrow. */
const SPORT_LABEL_KEYS: Record<string, GeonexiaTranslationKeys> = {
	run: GeonexiaTranslationKeys.detail_sport_run,
	walk: GeonexiaTranslationKeys.detail_sport_walk,
	bicycle: GeonexiaTranslationKeys.detail_sport_bicycle,
	motorcycle: GeonexiaTranslationKeys.detail_sport_motorcycle,
	swim: GeonexiaTranslationKeys.detail_sport_swim,
};

export default function RouteDetailScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const router = useRouter();
	const navigation = useNavigation();
	const mapRef = useRef<MyMapHandle>(null);
	const [mapKey, setMapKey] = useState(0);
	const isFirstFocusRef = useRef(true);
	const [route, setRoute] = useState<SavedRoute | null>(null);
	const [notFound, setNotFound] = useState(false);
	const [mapMounted, setMapMounted] = useState(false);
	const [isEditing, setIsEditing] = useState(false);
	const [editedHexTiles, setEditedHexTiles] = useState<string[]>([]);
	const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
	const [mapEditSubMode, setMapEditSubMode] = useState<MapEditSubMode>('add');
	const [addAnchorTileIndex, setAddAnchorTileIndex] = useState<number | null>(null);
	const [routeActivities, setRouteActivities] = useState<SavedActivity[]>([]);
	const hexTileRecords = useSelector((state: RootState) => state.hexTiles.records);
	const showRoadMatch = useSelector((state: RootState) => state.displaySettings.showRoadMatch);
	const smoothMapLines = useSelector((state: RootState) => state.displaySettings.smoothMapLines);
	const roadMatchJunctionMode = useSelector((state: RootState) => state.displaySettings.roadMatchJunctionMode);
	const dispatch = useDispatch<AppDispatch>();
	const isDebugMode = useDebugMode();
	const { showAlert } = useGeonexiaAlert();
	const { show: showActivitiesModal, close: closeActivitiesModal } = useMyScrollViewModal();
	const { show: showReassignModal, close: closeReassignModal } = useMyScrollViewModal();
	const { show: showHexTileModal } = useMyScrollViewModal();
	const { show: showAggregatedModal } = useMyScrollViewModal();
	const { show: showEnclosedAggregatedModal } = useMyScrollViewModal();

	// ── Hex tile feature data ────────────────────────────────────────────
	const [hexTileFeatureMap, setHexTileFeatureMap] = useState<Record<string, MapFeatureInfo[]>>({});
	const [aggregatedFeatures, setAggregatedFeatures] = useState<Record<string, AggregatedFeatureEntry>>({});
	const [featuresLoading, setFeaturesLoading] = useState(false);
	const featureQuerySentRef = useRef(false);

	// ── Enclosed area data ────────────────────────────────────────────────
	const [enclosedTiles, setEnclosedTiles] = useState<string[]>([]);
	const [enclosedTilesReady, setEnclosedTilesReady] = useState(false);
	const [aggregatedEnclosedFeatures, setAggregatedEnclosedFeatures] = useState<Record<string, AggregatedFeatureEntry>>({});
	const [enclosedFeaturesLoading, setEnclosedFeaturesLoading] = useState(false);
	const enclosedQuerySentRef = useRef(false);

	// ── Route name suggestions ────────────────────────────────────────────
	const [nameSuggestions, setNameSuggestions] = useState<SettingsListTextInputSuggestion[]>([]);
	const nameSuggestionsSentRef = useRef(false);
	// Stable ref so handleMapMessage can always read the latest edit state without
	// being recreated on every state change.
	const editStateRef = useRef({
		isEditing: false,
		mapEditSubMode: 'add' as MapEditSubMode,
		addAnchorTileIndex: null as number | null,
		editedHexTiles: [] as string[],
	});
	editStateRef.current = { isEditing, mapEditSubMode, addAnchorTileIndex, editedHexTiles };

	// Resets the query guards and derived state so enclosed tiles and tile
	// features are recalculated the next time the relevant useEffect hooks run.
	const resetTileQueryState = useCallback(() => {
		enclosedQuerySentRef.current = false;
		featureQuerySentRef.current = false;
		nameSuggestionsSentRef.current = false;
		setEnclosedTiles([]);
		setEnclosedTilesReady(false);
		setAggregatedEnclosedFeatures({});
		setHexTileFeatureMap({});
		setAggregatedFeatures({});
		setNameSuggestions([]);
	}, []);

	// Stop map-side auto-rotate on unmount
	useEffect(() => {
		return () => {
			if (mapRef.current) {
				mapRef.current.sendToMap({ autoRotate: false });
			}
		};
	}, []);

	// Remount the map whenever the screen is re-focused so auto-rotate re-runs.
	// Also reset enclosed tile and feature query guards so they re-run on re-focus.
	useFocusEffect(
		useCallback(() => {
			if (isFirstFocusRef.current) {
				isFirstFocusRef.current = false;
				return;
			}
			setMapMounted(false);
			setMapKey((k) => k + 1);
			resetTileQueryState();
			// The route may have been changed in the route planner meanwhile.
			if (id) {
				void loadRoute(id).then((r) => {
					if (r) setRoute(r);
				});
			}
		}, [resetTileQueryState, id])
	);

	// Show back arrow and route name in header
	useLayoutEffect(() => {
		navigation.setOptions({
			headerStyle: { backgroundColor: theme.header.background },
			headerTintColor: theme.header.text,
			title: route?.name ?? '',
			headerLeft: makeRouteHeaderLeft(theme.header.text, () => router.navigate('/routes')),
		});
	}, [navigation, router, theme.header.background, theme.header.text, route?.name]);

	// Load route by id
	useEffect(() => {
		if (!id) {
			setNotFound(true);
			return;
		}
		loadRoute(id)
			.then((r) => {
				if (!r) {
					setNotFound(true);
					return;
				}
				setRoute(r);
			})
			.catch(() => setNotFound(true));
	}, [id]);

	// Load activities for this route
	useEffect(() => {
		if (!id) return;
		loadActivities().then((all) => {
			const filtered = all.filter((a) => a.routeId === id);
			filtered.sort((a, b) => b.startedAt - a.startedAt);
			setRouteActivities(filtered);
		}).catch(() => setRouteActivities([]));
	}, [id]);

	// Migration: compute walkedEdgesRedLine from the first activity's routePoints
	// when the field is absent (older saves that pre-date this feature) or when
	// it was computed at an outdated red-line resolution (e.g. legacy h11 edges
	// from before the switch to RED_LINE_GRID_RESOLUTION = 12).
	useEffect(() => {
		if (!route || !isH3Available()) return;
		if (
			route.walkedEdgesRedLine !== undefined &&
			route.walkedEdgesRedLineResolution === RED_LINE_GRID_RESOLUTION
		) return;
		// Find the oldest activity with routePoints to use as the reference path.
		// routeActivities is sorted newest-first, so iterate backwards.
		let reference: SavedActivity | undefined;
		for (let i = routeActivities.length - 1; i >= 0; i--) {
			const a = routeActivities[i];
			if (a.routePoints && a.routePoints.length > 0) {
				reference = a;
				break;
			}
		}
		if (!reference) return;
		const redLineEdges = computeEdgesFromRoutePoints(reference.routePoints, RED_LINE_GRID_RESOLUTION);
		const updatedRoute: SavedRoute = { ...route, walkedEdgesRedLine: redLineEdges, walkedEdgesRedLineResolution: RED_LINE_GRID_RESOLUTION };
		try {
			void saveRoute(updatedRoute);
			setRoute(updatedRoute);
		} catch {
			// Non-critical: display will fall back to walkedEdges
		}
	}, [route, routeActivities]);

	const hasPlannedPath = !!route?.plannedPath;
	// Smooth or classic border and walk path lines (display setting). Sent before the line data.
	useEffect(() => {
		if (!mapMounted || !mapRef.current) return;
		// A planned line follows the streets exactly, smoothing would only cut its corners.
		mapRef.current.sendToMap({ hexSmoothLines: smoothMapLines && !hasPlannedPath });
	}, [mapMounted, smoothMapLines, hasPlannedPath]);

	// Once both route and map are ready, send hex tiles and fit bounds
	useEffect(() => {
		if (!mapMounted || !route || !mapRef.current) return;
		if (!isH3Available() || route.hexTiles.length === 0) return;

		// Build and send hexagon tile GeoJSON and walk path lines
		try {
			const { hexTileGeoJson, hexWalkPathGeoJson } = buildRouteDisplayData(route, hexTileRecords);
			mapRef.current.sendToMap({ hexRouteOutlineMode: true });
			mapRef.current.sendToMap({ hexTileGeoJson });
			// In Straßen/Wege mode the direct cell-to-cell walk path stays hidden;
			// the road-match effect below sends the road-matched route line instead.
			// A planned route draws its own line along the paths.
			const plannedLine = route.plannedPath && route.plannedPath.length >= 2
				? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: route.plannedPath }, properties: {} }] }
				: null;
			mapRef.current.sendToMap({
				hexWalkPathGeoJson: showRoadMatch
					? { type: 'FeatureCollection', features: [] }
					: plannedLine ?? hexWalkPathGeoJson,
			});
		} catch (err) {
			console.warn('[RouteDetailScreen] Failed to build route display GeoJSON:', err);
		}

		// Fit the camera to the full route extent
		const bounds = computeHexBounds(route.hexTiles);
		if (bounds) {
			const { minLat, maxLat, minLng, maxLng } = bounds;
			const latPad = Math.max((maxLat - minLat) * 0.25, 0.001);
			const lngPad = Math.max((maxLng - minLng) * 0.25, 0.001);
			mapRef.current.sendToMap({
				fitBounds: [[minLng - lngPad, minLat - latPad], [maxLng + lngPad, maxLat + latPad]],
				fitBoundsPadding: 20,
				pitch: 45,
				bearing: 0,
			});
		}

		// Start smooth auto-rotate after the fitBounds animation finishes
		const FIT_BOUNDS_ANIMATION_DELAY_MS = 1200;
		const delayTimer = setTimeout(() => {
			if (mapRef.current) {
				mapRef.current.sendToMap({
					autoRotate: true,
					autoRotateSpeed: AUTO_ROTATE_SPEED_DEG_PER_S,
				});
			}
		}, FIT_BOUNDS_ANIMATION_DELAY_MS);

		return () => {
			clearTimeout(delayTimer);
			if (mapRef.current) {
				mapRef.current.sendToMap({ autoRotate: false });
			}
		};
	}, [mapMounted, route, hexTileRecords, showRoadMatch]);

	// ── Straßen/Wege mode: render the route snapped onto the real road/path
	// network. The route geometry starts from the red-line (hx) cell centres:
	// each h10 tile is mapped to its center-child at RED_LINE_GRID_RESOLUTION
	// and gaps are filled along the red-line grid (synthesizeManualActivityRoutePoints),
	// then the resulting polyline is matched onto the fetched road network and
	// sent as the walk-path line in place of the direct cell-to-cell path.
	useEffect(() => {
		if (!showRoadMatch || !mapMounted || !route || !mapRef.current) return;
		if (!isH3Available() || route.hexTiles.length === 0) return;

		// Synthetic points along the red-line grid; only the coordinates are
		// used here, so duration/distance are dummy values.
		const redLinePoints = synthesizeManualActivityRoutePoints(route.hexTiles, 0, 1, 0);
		const redLineCoords: [number, number][] = redLinePoints.map((p) => [p.lng, p.lat]);
		if (redLineCoords.length < 2) return;

		const bounds = computeHexBounds(route.hexTiles);
		if (!bounds) return;

		let cancelled = false;
		const marginDeg = 0.01; // ~1km padding so nearby roads just outside the route's bbox are still found
		fetchRoadWaysForBounds({
			minLat: bounds.minLat - marginDeg,
			minLng: bounds.minLng - marginDeg,
			maxLat: bounds.maxLat + marginDeg,
			maxLng: bounds.maxLng + marginDeg,
		})
			.then((ways) => {
				if (cancelled || !mapRef.current) return;
				const matched = matchRouteToRoads(redLineCoords, ways, { junctionMode: roadMatchJunctionMode });
				if (matched.length < 2) return;
				mapRef.current.sendToMap({
					hexWalkPathGeoJson: {
						type: 'FeatureCollection',
						features: [{
							type: 'Feature',
							geometry: { type: 'LineString', coordinates: matched },
							properties: {},
						}],
					},
				});
			})
			.catch((err) => {
				console.warn('[RouteDetailScreen] Failed to match route to roads:', err);
			});

		return () => { cancelled = true; };
	}, [showRoadMatch, mapMounted, route, roadMatchJunctionMode]);

	// ── Fetch tile features for each hex tile using TileFeatureHelper ────
	useEffect(() => {
		if (!route || route.hexTiles.length === 0) return;
		if (!isH3Available()) return;
		if (featureQuerySentRef.current) return;
		featureQuerySentRef.current = true;

		let cancelled = false;

		void (async () => {
			setFeaturesLoading(true);

			// 1. Build hex tile → features dict
			const featureMap = await queryFeaturesForHexTiles(route.hexTiles, () => cancelled, 'hex tile');

			if (cancelled) return;
			setHexTileFeatureMap(featureMap);

			// 2. Build aggregated features dict (key = layerId|name|class|subclass)
			if (cancelled) return;
			setAggregatedFeatures(buildAggregatedFeatures(featureMap));
			setFeaturesLoading(false);
		})();

		return () => { cancelled = true; };
	}, [route, mapKey]);

	// ── Fetch tile features for the enclosed area ────────────────────────
	// Depends on `mapKey` so it re-runs whenever the screen is re-focused
	// (useFocusEffect increments mapKey on every non-first focus).
	useEffect(() => {
		if (!route || route.hexTiles.length === 0) return;
		if (!isH3Available()) return;
		if (enclosedQuerySentRef.current) return;
		enclosedQuerySentRef.current = true;

		let cancelled = false;

		void (async () => {
			let tiles: string[];

			// Use cached enclosed tiles if already stored on the route object to
			// avoid recomputing the polygon fill on every screen visit.
			if (route.enclosedTiles !== undefined) {
				tiles = route.enclosedTiles;
			} else {
				// 1. Compute enclosed tiles using the same algorithm as the activity end screen
				//    (see computeEnclosedTilesForRoute for why cellsToMultiPolygon + polygonToCells
				//    does not work here).
				tiles = computeEnclosedTilesForRoute(route);

				if (cancelled) return;

				// Persist computed tiles on the route object so they are available
				// immediately on subsequent screen visits without recomputation.
				const updatedRoute: SavedRoute = { ...route, enclosedTiles: tiles };
				try {
					await saveRoute(updatedRoute);
				} catch (err) {
					console.warn('[RouteDetailScreen] Failed to save enclosed tiles to route:', err);
				}
				// Update in-memory state regardless of whether the file write succeeded,
				// so the UI reflects the computed tiles on this visit.
				setRoute(updatedRoute);
			}

			if (cancelled) return;
			setEnclosedTiles(tiles);
			setEnclosedTilesReady(true);

			if (tiles.length === 0) {
				setEnclosedFeaturesLoading(false);
				return;
			}

			setEnclosedFeaturesLoading(true);

			// 2. Query features for each enclosed tile
			const featureMap = await queryFeaturesForHexTiles(tiles, () => cancelled, 'enclosed tile');

			if (cancelled) return;

			// 3. Aggregate enclosed tile features
			if (cancelled) return;
			setAggregatedEnclosedFeatures(buildAggregatedFeatures(featureMap));
			setEnclosedFeaturesLoading(false);
		})();

		return () => { cancelled = true; };
	}, [route, mapKey]);

	// ── Compute route name suggestions once enclosed tiles are ready ──────
	useEffect(() => {
		if (!route || route.hexTiles.length === 0) return;
		if (!enclosedTilesReady) return;
		if (nameSuggestionsSentRef.current) return;
		nameSuggestionsSentRef.current = true;

		let cancelled = false;

		void (async () => {
			try {
				const suggestions = await suggestRouteNamesForHexTiles(route.hexTiles, enclosedTiles);
				if (!cancelled) {
					setNameSuggestions(suggestions.slice(0, 20).map((name, idx) => ({ key: String(idx), value: name, label: name })));
				}
			} catch (err) {
				console.warn('[RouteDetailScreen] Failed to compute name suggestions:', err);
			}
		})();

		return () => { cancelled = true; };
	}, [route, enclosedTilesReady, enclosedTiles, mapKey]);

	// Send enclosed tiles GeoJSON to the map once computed; clear during editing
	useEffect(() => {
		if (!mapMounted || !mapRef.current) return;
		if (!isH3Available()) return;

		const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] };

		// Hide enclosed tiles while editing (route shape is in flux)
		if (isEditing || !enclosedTilesReady) {
			mapRef.current.sendToMap({ hexEnclosedGeoJson: EMPTY_FC });
			return;
		}

		const features = enclosedTiles.map((cell) => {
			try {
				const boundary = cellToBoundary(cell, true);
				return {
					type: 'Feature' as const,
					geometry: { type: 'Polygon' as const, coordinates: [boundary] },
					properties: { h3Index: cell },
				};
			} catch {
				return null;
			}
		}).filter((f): f is NonNullable<typeof f> => f !== null);

		mapRef.current.sendToMap({
			hexEnclosedGeoJson: { type: 'FeatureCollection', features },
		});
	}, [mapMounted, enclosedTilesReady, enclosedTiles, isEditing]);

	// Live map update during editing
	useEffect(() => {
		if (!isEditing || !mapMounted || !mapRef.current || !route) return;
		if (!isH3Available()) return;

		if (editedHexTiles.length === 0) {
			mapRef.current.sendToMap({ hexTileGeoJson: { type: 'FeatureCollection', features: [] } });
			mapRef.current.sendToMap({ hexWalkPathGeoJson: { type: 'FeatureCollection', features: [] } });
			return;
		}

		const tempRoute: SavedRoute = {
			...route,
			hexTiles: editedHexTiles,
			walkedEdges: computeEdgesFromHexTiles(editedHexTiles),
		};

		try {
			const { hexTileGeoJson, hexWalkPathGeoJson } = buildRouteDisplayData(tempRoute, hexTileRecords);
			mapRef.current.sendToMap({ hexTileGeoJson });
			mapRef.current.sendToMap({ hexWalkPathGeoJson });
		} catch {
			// Skip if build fails
		}
	}, [isEditing, editedHexTiles, mapMounted, hexTileRecords, route]);

	// ─── Route editing ─────────────────────────────────────────────────────

	const handleRemoveTile = useCallback((index: number) => {
		setEditedHexTiles((prev) => {
			const updated = [...prev];
			updated.splice(index, 1);
			return updated;
		});
		setAddAnchorTileIndex(null);
		setHasUnsavedChanges(true);
	}, []);

	const handleInsertTile = useCallback((index: number, h3Index: string) => {
		setEditedHexTiles((prev) => {
			const updated = [...prev];
			updated.splice(index, 0, h3Index);
			return updated;
		});
		setHasUnsavedChanges(true);
	}, []);

	const handleMapMessage = useCallback((data: object) => {
		const msg = data as { tag?: string; h3Index?: string };
		if (msg.tag === 'MapComponentMounted') {
			setMapMounted(true);
			return;
		}

		const state = editStateRef.current;
		if (!state.isEditing || !msg.h3Index) return;

		if (msg.tag === 'HexTileClicked') {
			const tileIdx = state.editedHexTiles.indexOf(msg.h3Index);
			if (tileIdx === -1) return;
			if (state.mapEditSubMode === 'remove') {
				handleRemoveTile(tileIdx);
			} else if (state.mapEditSubMode === 'add') {
				// Select (or re-select) anchor tile; tapping a different tile while
				// anchor is active simply switches the anchor.
				setAddAnchorTileIndex(tileIdx);
			}
		}

		if (msg.tag === 'HexNeighborClicked' && state.addAnchorTileIndex !== null) {
			handleInsertTile(state.addAnchorTileIndex + 1, msg.h3Index);
			setAddAnchorTileIndex(null);
		}
	}, [handleRemoveTile, handleInsertTile]);

	const handleStartEditing = useCallback(() => {
		if (!route) return;
		setEditedHexTiles([...route.hexTiles]);
		setHasUnsavedChanges(false);
		setMapEditSubMode('add');
		setAddAnchorTileIndex(null);
		setIsEditing(true);
		// Stop auto-rotate while editing so the map stays stable
		if (mapRef.current) {
			mapRef.current.sendToMap({ autoRotate: false });
		}
	}, [route]);

	const handleCancelEditing = useCallback(() => {
		const doCancel = () => {
			setIsEditing(false);
			setHasUnsavedChanges(false);
			setAddAnchorTileIndex(null);
			if (mapRef.current) {
				mapRef.current.sendToMap({ routeEditLabels: null });
				mapRef.current.sendToMap({ routeEditNeighbors: null });
			}
		};
		if (hasUnsavedChanges) {
			showAlert('Änderungen verwerfen?', 'Ungespeicherte Änderungen gehen verloren.', [
				{ text: 'Weiter bearbeiten', style: 'cancel' },
				{
					text: 'Verwerfen',
					style: 'destructive',
					onPress: doCancel,
				},
			]);
		} else {
			doCancel();
		}
	}, [hasUnsavedChanges]);

	const handleSaveEdits = useCallback(() => {
		if (!route || editedHexTiles.length === 0) return;
		const updatedRoute: SavedRoute = {
			...route,
			hexTiles: editedHexTiles,
			walkedEdges: computeEdgesFromHexTiles(editedHexTiles),
			// Clear cached enclosed tiles so they are recomputed for the new tile set.
			enclosedTiles: undefined,
			// Clear the red-line path so it is recomputed from activities after saving.
			walkedEdgesRedLine: undefined,
			walkedEdgesRedLineResolution: undefined,
			// The planned line and its checkpoints no longer match the tiles.
			plannedPath: undefined,
			plannedCheckpoints: undefined,
		};
		try {
			void saveRoute(updatedRoute);
			// Reset query guards and state so enclosed tiles and features are
			// recalculated for the updated hex tile set.
			resetTileQueryState();
			setRoute(updatedRoute);
			setIsEditing(false);
			setHasUnsavedChanges(false);
			setAddAnchorTileIndex(null);
			if (mapRef.current) {
				mapRef.current.sendToMap({ routeEditLabels: null });
				mapRef.current.sendToMap({ routeEditNeighbors: null });
			}
		} catch {
			showAlert('Fehler', 'Die Änderungen konnten nicht gespeichert werden.');
		}
	}, [route, editedHexTiles, resetTileQueryState]);

	// Send route-edit overlay (labels + neighbor highlight) to the map
	useEffect(() => {
		if (!isEditing || !mapMounted || !mapRef.current || !isH3Available()) return;

		// Build label GeoJSON: one Point feature per route tile
		const labelFeatures = editedHexTiles.map((cell, idx) => {
			let label: string;
			if (mapEditSubMode === 'remove') {
				label = '−';
			} else if (addAnchorTileIndex === null) {
				label = '+';
			} else {
				label = idx === addAnchorTileIndex ? '★' : '';
			}
			try {
				const [lat, lng] = cellToLatLng(cell);
				return {
					type: 'Feature' as const,
					geometry: { type: 'Point' as const, coordinates: [lng, lat] },
					properties: { h3Index: cell, label },
				};
			} catch (err) {
				console.warn('[RouteDetailScreen] Failed to get center for label cell', cell, err);
				return null;
			}
		}).filter(Boolean);

		mapRef.current.sendToMap({
			routeEditLabels: { type: 'FeatureCollection', features: labelFeatures },
		});

		// Build neighbor GeoJSON when an anchor tile is selected
		if (addAnchorTileIndex !== null && addAnchorTileIndex < editedHexTiles.length) {
			const anchorTile = editedHexTiles[addAnchorTileIndex];
			const tileSet = new Set(editedHexTiles);
			const neighbors = gridDisk(anchorTile, 1).filter((n) => n !== anchorTile && !tileSet.has(n));
			const neighborFeatures = neighbors.map((cell) => {
				try {
					const boundary = cellToBoundary(cell, true);
					return {
						type: 'Feature' as const,
						geometry: { type: 'Polygon' as const, coordinates: [boundary] },
						properties: { h3Index: cell },
					};
				} catch (err) {
					console.warn('[RouteDetailScreen] Failed to get boundary for neighbor cell', cell, err);
					return null;
				}
			}).filter(Boolean);
			mapRef.current.sendToMap({
				routeEditNeighbors: { type: 'FeatureCollection', features: neighborFeatures },
			});
		} else {
			mapRef.current.sendToMap({ routeEditNeighbors: null });
		}
	}, [isEditing, editedHexTiles, mapEditSubMode, addAnchorTileIndex, mapMounted]);

	// ── Add manual (duration-only) activity ──────────────────────────────
	const { show: showManualActivityModal, close: closeManualActivityModal } = useMyScrollViewModal();

	const handleAddManualActivity = useCallback(() => {
		if (!route) return;
		showManualActivityModal({
			title: '⏱️ Manuelle Aktivität',
			keyboardShouldPersistTaps: 'handled',
			children: (
				<ManualActivityContent
					route={route}
					onSave={(activity) => {
						void saveActivity(activity);
						// Also add activity ID to route.activityIds
						const updatedIds = [...new Set([...(route.activityIds ?? []), activity.id])];
						void saveRoute({ ...route, activityIds: updatedIds });
						setRoute({ ...route, activityIds: updatedIds });
						setRouteActivities((prev) => [activity, ...prev]);
						// Apply the route's hex tiles and edges to the in-memory map state
						if (isH3Available() && route.hexTiles.length > 0) {
							dispatch(startRun());
							dispatch(markVisited({ h3Indices: route.hexTiles, timestamp: activity.startedAt }));
							// Apply enclosed tiles so the map rebuild produces the correct terrain
							const enclosed = activity.computed?.enclosedHexTiles ?? activity.enclosedHexTiles ?? [];
							if (enclosed.length > 0) {
								dispatch(markEnclosed({ h3Indices: enclosed, timestamp: activity.startedAt }));
							}
							// Record hex-to-hex transitions so walk path spokes are drawn
							const edges = computeEdgesFromHexTiles(activity.hexTilesOrdered ?? route.hexTiles);
							if (edges.length > 0) {
								dispatch(addWalkedEdges(edges));
							}
						}
						closeManualActivityModal();
						router.push(`/activities/${activity.id}`);
					}}
					onClose={closeManualActivityModal}
					theme={theme}
				/>
			),
		});
	}, [route, showManualActivityModal, closeManualActivityModal, theme, router, dispatch]);

	// Delete the route together with every activity assigned to it.
	const handleDeleteWithActivities = useCallback(async () => {
		if (!route) return;
		for (const activity of routeActivities) {
			try {
				await deleteActivity(activity.id); // NOSONAR S9382 - sequential on purpose: saveActivity/deleteActivity read-modify-write the shared activities index key, parallel calls would lose index updates
			} catch (err) {
				console.warn('[RouteDetailScreen] Failed to delete activity', activity.id, err);
			}
		}
		await deleteRoute(route.id);
		router.replace('/routes');
	}, [route, routeActivities, router]);

	// Re-point every activity of this route to `targetRouteId`, then delete the route.
	const handleReassignActivitiesAndDelete = useCallback(async (targetRouteId: string) => {
		if (!route) return;
		try {
			const targetRoute = await loadRoute(targetRouteId);
			const targetActivityIds = new Set(targetRoute?.activityIds ?? []);
			for (const activity of routeActivities) {
				targetActivityIds.add(activity.id);
				try {
					await saveActivity({ ...activity, routeId: targetRouteId }); // NOSONAR S9382 - sequential on purpose: saveActivity/deleteActivity read-modify-write the shared activities index key, parallel calls would lose index updates
				} catch (err) {
					console.warn('[RouteDetailScreen] Failed to reassign activity', activity.id, err);
				}
			}
			if (targetRoute) {
				await saveRoute({ ...targetRoute, activityIds: [...targetActivityIds] });
			}
		} catch (err) {
			console.warn('[RouteDetailScreen] Failed to reassign activities to new route:', err);
		}
		await deleteRoute(route.id);
		router.replace('/routes');
	}, [route, routeActivities, router]);

	// Show the route picker used to re-assign this route's activities elsewhere.
	const handleOpenReassignPicker = useCallback(async () => {
		if (!route) return;
		let allRoutes: SavedRoute[] = [];
		try {
			allRoutes = await loadRoutes();
		} catch {
			allRoutes = [];
		}
		const otherRoutes = allRoutes.filter((r) => r.id !== route.id);
		if (otherRoutes.length === 0) {
			showAlert('Keine andere Route vorhanden', 'Es gibt keine weitere Route, der die Aktivitäten zugeordnet werden könnten.');
			return;
		}
		showReassignModal({
			title: 'Route für Aktivitäten wählen',
			children: (
				<ReassignRouteContent
					routes={otherRoutes}
					onSelect={(targetRouteId) => {
						closeReassignModal();
						handleReassignActivitiesAndDelete(targetRouteId);
					}}
					onCancel={closeReassignModal}
					theme={theme}
				/>
			),
		});
	}, [route, showReassignModal, closeReassignModal, showAlert, theme, handleReassignActivitiesAndDelete]);

	const handleDelete = useCallback(() => {
		if (!route) return;

		if (routeActivities.length === 0) {
			showAlert('Route löschen', 'Möchtest du diese Route wirklich löschen? Dieser Vorgang kann nicht rückgängig gemacht werden.', [
				{ text: 'Abbrechen', style: 'cancel' },
				{
					text: 'Löschen',
					style: 'destructive',
					onPress: () => {
						void deleteRoute(route.id);
						router.replace('/routes');
					},
				},
			]);
			return;
		}

		const count = routeActivities.length;
		const activitiesText = count === 1 ? 'existiert noch eine Aktivität' : `existieren noch ${count} Aktivitäten`;
		showAlert(
			'Route löschen',
			`Für diese Route ${activitiesText}. Was soll damit passieren?`,
			[
				{ text: 'Abbrechen', style: 'cancel' },
				{ text: 'Anderer Route zuordnen', onPress: handleOpenReassignPicker },
				{ text: 'Aktivitäten auch löschen', style: 'destructive', onPress: handleDeleteWithActivities },
			],
		);
	}, [route, routeActivities, router, showAlert, handleOpenReassignPicker, handleDeleteWithActivities]);

	if (notFound) {
		return (
			<View style={[styles.centeredContainer, { backgroundColor: theme.screen.background }]}>
				<EmptyState
					renderIcon={(color) => <MaterialIcons name="wrong-location" size={34} color={color} />}
					title={translate(GeonexiaTranslationKeys.route_not_found)}
				/>
				<TouchableOpacity style={styles.backButton} onPress={() => router.navigate('/routes')}>
					<Text style={styles.backButtonText}>{translate(GeonexiaTranslationKeys.back)}</Text>
				</TouchableOpacity>
			</View>
		);
	}

	if (!route) {
		return (
			<View style={[styles.centeredContainer, { backgroundColor: theme.screen.background }]}>
				<LoadingDots color={GEONEXIA_BLUE} />
			</View>
		);
	}

	const { routeInitialCenter, distanceKm, tileCount, addModeHasAnchor } = computeRouteDetailDerivedState(
		route,
		isEditing,
		editedHexTiles,
		mapEditSubMode,
		addAnchorTileIndex,
	);

	// ── Hero: route name, sport, creation date and big stat tiles ───────────
	const sportKey = route.sportType ? SPORT_LABEL_KEYS[route.sportType] : undefined;
	const sportLabel = sportKey ? translate(sportKey) : route.sportType;
	const heroStats: DetailHeroStat[] = [
		{ key: 'length', icon: 'map-marker-distance', color: GEONEXIA_BLUE, label: translate(GeonexiaTranslationKeys.detail_route_length), ...splitDistance(distanceKm) },
		{ key: 'tiles', icon: 'hexagon-multiple', color: GEONEXIA_GREEN, label: translate(GeonexiaTranslationKeys.tiles), value: String(tileCount) },
		{ key: 'enclosed', icon: 'vector-polygon', color: '#0d9488', label: translate(GeonexiaTranslationKeys.detail_enclosed_short), value: enclosedTilesReady ? String(enclosedTiles.length) : '…' },
		...(routeActivities.length > 0
			? (() => {
				const bestSeconds = Math.min(...routeActivities.map((a) => a.stats.durationSeconds));
				const totalKm = routeActivities.reduce((sum, a) => sum + a.stats.distanceKm, 0);
				return [
					{ key: 'activities', icon: 'run-fast' as const, color: '#7c3aed', label: translate(GeonexiaTranslationKeys.activities), value: String(routeActivities.length) },
					{ key: 'best', icon: 'trophy-outline' as const, color: '#f59e0b', label: translate(GeonexiaTranslationKeys.detail_best_time), ...splitDuration(bestSeconds) },
					{ key: 'total', icon: 'sigma' as const, color: '#ef4444', label: translate(GeonexiaTranslationKeys.detail_total_distance), ...splitDistance(totalKm) },
				];
			})()
			: []),
	];

	return (
		<ScrollView
			style={[styles.container, { backgroundColor: theme.screen.background }]}
			contentContainerStyle={styles.scrollContent}
			showsVerticalScrollIndicator={false}
		>
			{/* Map – 1:1 square at the top with edit overlay controls */}
			<View style={styles.mapContainer}>
				<MyMap
					key={mapKey}
					ref={mapRef}
					onMessage={handleMapMessage}
					injectScript={HEX_TILE_SCRIPT}
					centerAtUserLocationIfNoInitialPosition={false}
					initialCenter={routeInitialCenter}
					initialPitch={45}
				/>

				{/* Edit-mode toggle – top-right corner, always visible */}
				<TouchableOpacity
					style={[styles.mapOverlayButton, styles.mapEditToggle, isEditing && styles.mapOverlayButtonActive]}
					onPress={isEditing ? handleCancelEditing : handleStartEditing}
					activeOpacity={0.8}
				>
					<MaterialIcons name="edit" size={20} color={isEditing ? '#ffffff' : PRIMARY_COLOR} />
				</TouchableOpacity>

				{/* Sub-mode buttons (+/-) and anchor hint – only in edit mode */}
				{isEditing && (
					<>
						{/* Sub-mode switcher – top-left */}
						<View style={styles.mapSubModeRow}>
							<TouchableOpacity
								style={[styles.mapSubModeButton, mapEditSubMode === 'add' && styles.mapSubModeButtonActive]}
								onPress={() => { setMapEditSubMode('add'); setAddAnchorTileIndex(null); }}
								activeOpacity={0.8}
							>
								<MaterialIcons name="add" size={22} color={mapEditSubMode === 'add' ? '#ffffff' : PRIMARY_COLOR} />
							</TouchableOpacity>
							<TouchableOpacity
								style={[styles.mapSubModeButton, mapEditSubMode === 'remove' && styles.mapSubModeButtonRemove]}
								onPress={() => { setMapEditSubMode('remove'); setAddAnchorTileIndex(null); }}
								activeOpacity={0.8}
							>
								<MaterialIcons name="remove" size={22} color={mapEditSubMode === 'remove' ? '#ffffff' : '#ef4444'} />
							</TouchableOpacity>
						</View>

						{/* Anchor-selection hint banner */}
						{mapEditSubMode === 'add' && (
							<View style={styles.mapHintBanner}>
								<Text style={styles.mapHintText} numberOfLines={1}>
									{addModeHasAnchor
										? translate(GeonexiaTranslationKeys.edit_hint_tap_neighbor)
										: translate(GeonexiaTranslationKeys.edit_hint_select_anchor)}
								</Text>
								{addModeHasAnchor && (
									<TouchableOpacity onPress={() => setAddAnchorTileIndex(null)} activeOpacity={0.8} style={styles.mapHintClose}>
										<MaterialIcons name="close" size={14} color="#ffffff" />
									</TouchableOpacity>
								)}
							</View>
						)}

						{/* Save / Cancel – bottom of map */}
						<View style={styles.mapEditActions}>
							<TouchableOpacity
								style={styles.mapCancelButton}
								onPress={handleCancelEditing}
								activeOpacity={0.8}
							>
								<MaterialIcons name="close" size={16} color="#ffffff" />
								<Text style={styles.mapActionButtonText}>{translate(GeonexiaTranslationKeys.cancel)}</Text>
							</TouchableOpacity>
							<TouchableOpacity
								style={[styles.mapSaveButton, editedHexTiles.length === 0 && styles.mapSaveButtonDisabled]}
								onPress={handleSaveEdits}
								disabled={editedHexTiles.length === 0}
								activeOpacity={0.8}
							>
								<MaterialIcons name="save" size={16} color="#ffffff" />
								<Text style={styles.mapActionButtonText}>{translate(GeonexiaTranslationKeys.save)}</Text>
							</TouchableOpacity>
						</View>
					</>
				)}
			</View>

			{/* Hero card below the map, never covering the map attribution */}
			<DetailHeroCard
				icon={getSportHeroIcon(route.sportType)}
				eyebrow={sportLabel ? `${translate(GeonexiaTranslationKeys.detail_route)} · ${sportLabel}` : translate(GeonexiaTranslationKeys.detail_route)}
				title={route.name}
				subtitle={translate(GeonexiaTranslationKeys.detail_created_on, { date: formatHeroDate(route.createdAt) })}
				stats={heroStats}
				columns={3}
				footer={
					<DetailHeroActionRow>
						<DetailHeroAction
							testID="route-detail-add-activity"
							icon="plus"
							color={GEONEXIA_GREEN}
							label={translate(GeonexiaTranslationKeys.detail_add_activity)}
							onPress={handleAddManualActivity}
						/>
						<DetailHeroAction
							testID="route-detail-edit"
							variant="tinted"
							icon={isEditing ? 'close' : 'pencil-outline'}
							label={translate(isEditing ? GeonexiaTranslationKeys.cancel : GeonexiaTranslationKeys.detail_edit_route)}
							onPress={isEditing ? handleCancelEditing : () => router.navigate(`/routes/plan?id=${route.id}`)}
						/>
					</DetailHeroActionRow>
				}
			/>

			{/* Info list */}
			<View style={styles.statsContent}>
				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.route_info)} />
				<SettingsListTextInput
					leftIcon={<MaterialIcons name="edit" size={20} color="#ffffff" />}
					iconBackgroundColor={GEONEXIA_BLUE}
					title={translate(GeonexiaTranslationKeys.detail_name)}
					value={route.name}
					placeholder={translate(GeonexiaTranslationKeys.route_name)}
					modalTitle={translate(GeonexiaTranslationKeys.route_rename)}
					initialValue={route.name}
					groupPosition="top"
					showSeparator
					onSave={async (newName) => {
						const trimmed = newName.trim();
						if (!trimmed) return;
						const updated: SavedRoute = { ...route, name: trimmed };
						try {
							await saveRoute(updated);
						} catch {
							showAlert(translate(GeonexiaTranslationKeys.error_title), translate(GeonexiaTranslationKeys.route_name_save_error));
							return;
						}
						setRoute(updated);
					}}
					suggestions={nameSuggestions.length > 0 ? nameSuggestions : undefined}
				/>
				<SettingsList
					leftIcon={<MaterialIcons name="event" size={20} color="#ffffff" />}
					iconBackgroundColor={GEONEXIA_BLUE}
					title={translate(GeonexiaTranslationKeys.created_at)}
					value={formatDate(route.createdAt)}
					showSeparator={!!route.sportType}
					groupPosition={route.sportType ? 'middle' : 'bottom'}
				/>
				{route.sportType ? (
					<SettingsList
						leftIcon={<MaterialIcons name="directions-run" size={20} color="#ffffff" />}
						iconBackgroundColor={GEONEXIA_BLUE}
						title={translate(GeonexiaTranslationKeys.sport_type)}
						value={sportLabel ?? route.sportType}
						groupPosition="bottom"
					/>
				) : null}

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.activities)} />
				<SettingsList
					leftIcon={<MaterialIcons name="directions-run" size={20} color="#ffffff" />}
					iconBackgroundColor="#7c3aed"
					title={translate(GeonexiaTranslationKeys.detail_show_activities)}
					value={String(routeActivities.length)}
					rightIcon={<MaterialIcons name="chevron-right" size={20} color={theme.screen.icon} />}
					groupPosition="top"
					showSeparator
					onPress={() => {
						showActivitiesModal({
							title: translate(GeonexiaTranslationKeys.activities),
							children: (
								<View style={{ paddingBottom: 24 }}>
									{routeActivities.length === 0 ? (
										<Text style={{ color: theme.screen.icon, textAlign: 'center', marginTop: 16, fontSize: 14 }}>{translate(GeonexiaTranslationKeys.no_activities)}</Text>
									) : (
										routeActivities.map((act, idx) => (
											<SettingsListActivity
												key={act.id}
												activity={act}
												groupPosition={getGroupPosition(idx, routeActivities.length)}
												showSeparator={idx < routeActivities.length - 1}
												onPress={() => { closeActivitiesModal(); router.navigate(`/activities/${act.id}`); }}
											/>
										))
									)}
								</View>
							),
						});
					}}
				/>
				<SettingsList
					leftIcon={<MaterialIcons name="add" size={20} color="#ffffff" />}
					iconBackgroundColor={GEONEXIA_GREEN}
					title={translate(GeonexiaTranslationKeys.detail_add_manual_activity)}
					groupPosition="bottom"
					onPress={handleAddManualActivity}
				/>

				{/* ── Route Statistics ────────────────────────────────────── */}
				{routeActivities.length > 0 && (
					<>
						<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.detail_group_route_stats)} />
						<ActivityAggregateStatsSection activities={routeActivities} />
					</>
				)}
				{/* ── Hex Tile Feature Map (debug only) ───────────────────── */}
				{isDebugMode && featuresLoading && (
					<View style={styles.loadingFeatures}>
						<ActivityIndicator size="small" color={PRIMARY_COLOR} />
						<Text style={{ color: theme.screen.icon, fontSize: 13, marginLeft: 8 }}>Lade Karten-Features…</Text>
					</View>
				)}
				{isDebugMode && !featuresLoading && route.hexTiles.length > 0 && Object.keys(hexTileFeatureMap).length > 0 && (
					<>
						<SettingsListGroupTitle title="Hex Tiles" />
						{route.hexTiles.map((hexId, idx) => {
							const features = hexTileFeatureMap[hexId] ?? [];
							return (
								<SettingsList
									key={`hextile-${hexId}`}
									leftIcon={<MaterialIcons name="hexagon" size={20} color="#ffffff" />}
									iconBackgroundColor="#6b7280"
									title={hexId}
									value={String(features.length)}
									showSeparator={idx < route.hexTiles.length - 1}
									groupPosition={getGroupPosition(idx, route.hexTiles.length)}
									onPress={() => {
										showHexTileModal({
											title: `⬡ ${hexId}`,
											children: (
												<View style={{ paddingBottom: 24, paddingHorizontal: 12 }}>
													{features.length === 0 ? (
														<Text style={{ color: theme.screen.icon, textAlign: 'center', marginTop: 16, fontSize: 14 }}>Keine Features</Text>
													) : (
														<Text style={{ color: theme.screen.text, fontSize: 11, fontFamily: FontHelper.getMonospaceFontFamily() }} selectable>
															{JSON.stringify(features, null, 2)}
														</Text>
													)}
												</View>
											),
										});
									}}
								/>
							);
						})}
					</>
				)}

				{/* ── Aggregated Features (debug only) ────────────────────── */}
			{isDebugMode && !featuresLoading && Object.keys(aggregatedFeatures).length > 0 && (() => {
				const entries = Object.entries(aggregatedFeatures).sort((a, b) => b[1].count - a[1].count);
				return (
					<>
						<SettingsListGroupTitle title="Aggregierte Features" />
						{entries.map(([key, entry], idx) => (
							<SettingsListMapFeature
								key={`agg-${key}`}
								feature={entry.feature}
								count={entry.count}
								showSeparator={idx < entries.length - 1}
								groupPosition={getGroupPosition(idx, entries.length)}
								iconBackgroundColor="#7c3aed"
								onPress={() => {
									showAggregatedModal({
										title: `📊 ${key}`,
										children: (
											<View style={{ paddingBottom: 24, paddingHorizontal: 12 }}>
												<Text style={{ color: theme.screen.text, fontSize: 11, fontFamily: FontHelper.getMonospaceFontFamily() }} selectable>
													{JSON.stringify(entry.feature, null, 2)}
												</Text>
											</View>
										),
									});
								}}
							/>
						))}
					</>
				);
			})()}

			{/* ── Enclosed Area Aggregated Features ───────────────────── */}
			{isDebugMode && enclosedFeaturesLoading && (
				<View style={styles.loadingFeatures}>
					<ActivityIndicator size="small" color={PRIMARY_COLOR} />
					<Text style={{ color: theme.screen.icon, fontSize: 13, marginLeft: 8 }}>Lade Features der eingeschlossenen Fläche…</Text>
				</View>
			)}
			{isDebugMode && !enclosedFeaturesLoading && Object.keys(aggregatedEnclosedFeatures).length > 0 && (() => {
				const entries = Object.entries(aggregatedEnclosedFeatures).sort((a, b) => b[1].count - a[1].count);
				return (
					<>
						<SettingsListGroupTitle title="Aggregierte Features (eingeschlossene Fläche)" />
						{entries.map(([key, entry], idx) => (
							<SettingsListMapFeature
								key={`enc-agg-${key}`}
								feature={entry.feature}
								count={entry.count}
								showSeparator={idx < entries.length - 1}
								groupPosition={getGroupPosition(idx, entries.length)}
								iconBackgroundColor="#059669"
								onPress={() => {
									showEnclosedAggregatedModal({
										title: `📊 ${key}`,
										children: (
											<View style={{ paddingBottom: 24, paddingHorizontal: 12 }}>
												<Text style={{ color: theme.screen.text, fontSize: 11, fontFamily: FontHelper.getMonospaceFontFamily() }} selectable>
													{JSON.stringify(entry.feature, null, 2)}
												</Text>
											</View>
										),
									});
								}}
							/>
						))}
					</>
				);
			})()}

				<TouchableOpacity
					style={styles.deleteButton}
					onPress={handleDelete}
					activeOpacity={0.8}
				>
					<MaterialIcons name="delete-outline" size={18} color="#ef4444" />
					<Text style={styles.deleteButtonText}>{translate(GeonexiaTranslationKeys.route_delete)}</Text>
				</TouchableOpacity>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	scrollContent: {
		flexGrow: 1,
	},
	mapContainer: {
		width: '100%',
		aspectRatio: 1,
	},
	statsContent: {
		paddingHorizontal: 16,
		paddingTop: 4,
		paddingBottom: 40,
	},
	centeredContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 12,
		paddingHorizontal: 24,
	},
	notFoundText: {
		fontSize: 16,
		fontWeight: '600',
		textAlign: 'center',
	},
	loadingText: {
		fontSize: 15,
	},
	backButton: {
		marginTop: 8,
		backgroundColor: PRIMARY_COLOR,
		paddingVertical: 10,
		paddingHorizontal: 24,
		borderRadius: 8,
	},
	backButtonText: {
		color: '#ffffff',
		fontSize: 15,
		fontWeight: '600',
	},
	headerBackButton: {
		marginLeft: 8,
		padding: 4,
	},
	deleteButton: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 24,
		marginBottom: 8,
		paddingVertical: 13,
		borderRadius: 12,
		backgroundColor: 'rgba(239,68,68,0.10)',
		gap: 8,
	},
	deleteButtonText: {
		color: '#ef4444',
		fontSize: 15,
		fontWeight: '600',
	},
	loadingFeatures: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 16,
	},
	// ─── Map overlay controls ─────────────────────────────────────────────
	mapOverlayButton: {
		position: 'absolute',
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: 'rgba(255,255,255,0.92)',
		alignItems: 'center',
		justifyContent: 'center',
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.25,
		shadowRadius: 3,
		elevation: 4,
	},
	mapOverlayButtonActive: {
		backgroundColor: PRIMARY_COLOR,
	},
	mapEditToggle: {
		top: 10,
		right: 10,
	},
	mapSubModeRow: {
		position: 'absolute',
		top: 10,
		left: 10,
		flexDirection: 'column',
		gap: 6,
	},
	mapSubModeButton: {
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: 'rgba(255,255,255,0.92)',
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 2,
		borderColor: PRIMARY_COLOR,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.2,
		shadowRadius: 2,
		elevation: 3,
	},
	mapSubModeButtonActive: {
		backgroundColor: PRIMARY_COLOR,
		borderColor: PRIMARY_COLOR,
	},
	mapSubModeButtonRemove: {
		backgroundColor: '#ef4444',
		borderColor: '#ef4444',
	},
	mapHintBanner: {
		position: 'absolute',
		bottom: 52,
		left: 10,
		right: 10,
		backgroundColor: 'rgba(0,0,0,0.65)',
		borderRadius: 8,
		paddingVertical: 6,
		paddingHorizontal: 10,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	mapHintText: {
		flex: 1,
		color: '#ffffff',
		fontSize: 12,
		fontWeight: '500',
	},
	mapHintClose: {
		padding: 2,
	},
	mapEditActions: {
		position: 'absolute',
		bottom: 10,
		left: 10,
		right: 10,
		flexDirection: 'row',
		gap: 8,
	},
	mapCancelButton: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 5,
		paddingVertical: 10,
		borderRadius: 10,
		backgroundColor: 'rgba(100,100,100,0.85)',
	},
	mapSaveButton: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 5,
		paddingVertical: 10,
		borderRadius: 10,
		backgroundColor: PRIMARY_COLOR,
	},
	mapSaveButtonDisabled: {
		opacity: 0.5,
	},
	mapActionButtonText: {
		color: '#ffffff',
		fontSize: 14,
		fontWeight: '600',
	},
});
