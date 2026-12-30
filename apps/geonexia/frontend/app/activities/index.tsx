import React, { useCallback, useLayoutEffect, useState } from 'react';
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TouchableOpacity,
	View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { SettingsList, useMyScrollViewModal, useTheme, FontHelper } from 'repo-depkit-common-ui';

import ModalTextInput from '../../components/ModalTextInput';
import ActivityCard from '../../components/ActivityCard';
import RouteMapSnapshotRenderer from '../../components/RouteMapSnapshotRenderer';
import { formatCardDistance } from '../../components/PreviewCard';
import CalendarDatePickerContent from '../../components/CalendarDatePicker';
import { useDispatch } from 'react-redux';

import { getEffectiveEnclosedHexTiles, loadActivities, saveActivity, SavedActivity, RoutePoint } from '../../helpers/ActivityStorage';
import { generateRandomIdSuffix } from '../../helpers/IdHelper';
import { loadRoutes, saveRoute, SavedRoute } from '../../helpers/RouteStorage';
import { isAvailable as isH3Available, latLngToCell, computeRouteLengthKm } from '../../helpers/H3Helper';
import { rebuildMapFromActivities, computeActivityData, findEnclosedCellsFromHexTiles, buildFullRouteTileIds, H3_RESOLUTION_FALLBACK, RED_LINE_GRID_RESOLUTION, MIN_TILES_FOR_ENCLOSED_POLYGON, hasForestFeature, BILLBOARD_PINE_TREE_LARGE, applyRouteBenches, synthesizeManualActivityRoutePoints } from '../../helpers/ActivityMapRebuildHelper';
import { loadHexTileFeatureCache, mergeHexTileFeatureCache, HexTileFeatureCache } from '../../helpers/HexTileFeatureStorage';
import { computeEdgesFromHexTiles, computeEdgesFromRoutePoints } from '../../helpers/RouteDisplayHelper';
import { startRun, markVisited, markEnclosed, addWalkedEdges, addWalkedEdgesRedLine, loadPersistedState, loadWalkedEdgesState, loadWalkedEdgesRedLineState, setBillboardAtAnchor } from '../../store/hexTileSlice';
import { BillboardAnchorPosition } from '../../helpers/HexTileStorage';
import { queryTileFeaturesForHexCell } from '../../helpers/TileFeatureHelper';
import { AppDispatch, store } from '../../store/store';
import useGeonexiaAlert from '../../hooks/useGeonexiaAlert';
import EmptyState from '../../components/EmptyState';
import { useTranslation } from '../../hooks/useTranslation';
import { useSyncRevision } from '../../helpers/SyncRevision';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import { findMatchingRoutes } from '../../helpers/RouteMatchingHelper';
import { buildJsonExportFilename, pickJsonFromFile, saveJsonToFile } from '../../helpers/JsonFileTransferHelper';

const PRIMARY_COLOR = '#2563eb';
const MENU_DATA_COLOR = '#0d9488';
const MENU_REBUILD_COLOR = '#475569';

// ─── Stats helpers for manual activities ─────────────────────────────────────

/** Assumed runner body weight used for calorie estimation. */
const DEFAULT_RUNNER_WEIGHT_KG = 75;
/** Energy expenditure per kg per km of running (MET-based approximation). */
const KCAL_PER_KG_PER_KM = 0.9;
/** Average stride length in metres for pace-based step count. */
const AVERAGE_STRIDE_LENGTH_METERS = 0.77;
/** Reference duration (seconds) for fluid-needs baseline. */
const FLUID_BASELINE_DURATION_SECONDS = 3600;
/** Fluid intake recommended for the reference duration (ml). */
const FLUID_BASELINE_ML = 600;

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

// ─── Import Content (shown inside bottom sheet modal) ─────────────────────────

const H3_IMPORT_RESOLUTION = 10;

function ImportContent({
	onImport,
	onImportFile,
	onCancel,
	theme,
}: Readonly<{
	onImport: (code: string) => void;
	onImportFile: () => void;
	onCancel: () => void;
	theme: ReturnType<typeof useTheme>['theme'];
}>) {
	const { translate } = useTranslation();
	const [code, setCode] = useState('');
	return (
		<View style={styles.importContainer}>
			<Text style={[styles.importDescription, { color: theme.screen.text }]}>
				{translate(GeonexiaTranslationKeys.import_file_description)}
			</Text>
			<TouchableOpacity
				style={[styles.importConfirmButton, { backgroundColor: PRIMARY_COLOR }]}
				onPress={onImportFile}
				activeOpacity={0.8}
			>
				<MaterialIcons name="folder-open" size={18} color="#ffffff" />
				<Text style={styles.importConfirmButtonText}>{translate(GeonexiaTranslationKeys.import_from_file)}</Text>
			</TouchableOpacity>
			<Text style={[styles.importDescription, { color: theme.screen.text }]}>
				{translate(GeonexiaTranslationKeys.import_code_description)}
			</Text>
			<ModalTextInput
				style={[styles.importInput, { color: theme.screen.text, borderColor: theme.screen.text + '33', backgroundColor: theme.screen.background }]}
				placeholder={translate(GeonexiaTranslationKeys.import_code_placeholder)}
				placeholderTextColor={theme.screen.icon}
				value={code}
				onChangeText={setCode}
				multiline
				numberOfLines={5}
				autoCapitalize="none"
				autoCorrect={false}
			/>
			<TouchableOpacity
				style={[styles.importConfirmButton, { backgroundColor: PRIMARY_COLOR, opacity: code.trim().length === 0 ? 0.4 : 1 }]}
				onPress={() => onImport(code.trim())}
				disabled={code.trim().length === 0}
				activeOpacity={0.8}
			>
				<MaterialIcons name="file-download" size={18} color="#ffffff" />
				<Text style={styles.importConfirmButtonText}>{translate(GeonexiaTranslationKeys.import_confirm)}</Text>
			</TouchableOpacity>
			<TouchableOpacity style={styles.importCancelButton} onPress={onCancel} activeOpacity={0.8}>
				<Text style={[styles.importCancelButtonText, { color: theme.screen.text }]}>{translate(GeonexiaTranslationKeys.cancel)}</Text>
			</TouchableOpacity>
		</View>
	);
}

// ─── Manual Activity: Duration Input ──────────────────────────────────────────

function ManualActivityDurationContent({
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
	const { translate } = useTranslation();
	const [hours, setHours] = useState('');
	const [minutes, setMinutes] = useState('');
	const [seconds, setSeconds] = useState('');
	const [selectedDate, setSelectedDate] = useState(todayString());
	const { show: showCalendarModal, close: closeCalendarModal } = useMyScrollViewModal();

	const openCalendar = () => {
		showCalendarModal({
			title: translate(GeonexiaTranslationKeys.manual_select_date),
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
		let distanceKm = 0;
		if (isH3Available()) {
			distanceKm = computeRouteLengthKm(hexTilesOrdered);
		} else {
			console.warn('[ManualActivity] H3 not available – distance defaults to 0');
		}
		const paceMinPerKm = distanceKm > 0 ? totalSeconds / 60 / distanceKm : 0;
		const kcal = Math.round(distanceKm * DEFAULT_RUNNER_WEIGHT_KG * KCAL_PER_KG_PER_KM);
		const steps = Math.round((distanceKm * 1000) / AVERAGE_STRIDE_LENGTH_METERS);
		const fluidNeedsMl = Math.round((totalSeconds / FLUID_BASELINE_DURATION_SECONDS) * FLUID_BASELINE_ML);

		// Synthesize route points from hex tile centers with evenly-distributed
		// timestamps so that rebuild / recalculate flows derive correct distance
		// and per-tile speed metrics. Points are marked interpolated: true.
		const routePoints: RoutePoint[] = synthesizeManualActivityRoutePoints(
			hexTilesOrdered,
			startedAt,
			totalSeconds * 1000,
			distanceKm,
		);

		// Pre-compute enclosed tiles so they are stored on the activity and used
		// by the map rebuild / activity detail screen.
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
		<View style={styles.manualContainer}>
			<SettingsList
				leftIcon={<MaterialIcons name="calendar-today" size={20} color="#ffffff" />}
				iconBackgroundColor={PRIMARY_COLOR}
				title={translate(GeonexiaTranslationKeys.date)}
				value={formatDateDisplay(selectedDate)}
				groupPosition="single"
				onPress={openCalendar}
				rightIcon={<MaterialIcons name="chevron-right" size={20} color={theme.screen.icon} />}
			/>
			<Text style={[styles.manualDescription, { color: theme.screen.text }]}>
				{translate(GeonexiaTranslationKeys.manual_duration_label)}
			</Text>
			<View style={styles.manualTimeRow}>
				<ModalTextInput
					style={[styles.manualTimeInput, { color: theme.screen.text, borderColor: theme.screen.text + '33', backgroundColor: theme.screen.background }]}
					placeholder={translate(GeonexiaTranslationKeys.manual_hours_short)}
					placeholderTextColor={theme.screen.icon}
					value={hours}
					onChangeText={setHours}
					keyboardType="numeric"
					maxLength={2}
				/>
				<Text style={[styles.manualTimeSeparator, { color: theme.screen.text }]}>:</Text>
				<ModalTextInput
					style={[styles.manualTimeInput, { color: theme.screen.text, borderColor: theme.screen.text + '33', backgroundColor: theme.screen.background }]}
					placeholder={translate(GeonexiaTranslationKeys.manual_minutes_short)}
					placeholderTextColor={theme.screen.icon}
					value={minutes}
					onChangeText={setMinutes}
					keyboardType="numeric"
					maxLength={2}
					autoFocus
				/>
				<Text style={[styles.manualTimeSeparator, { color: theme.screen.text }]}>:</Text>
				<ModalTextInput
					style={[styles.manualTimeInput, { color: theme.screen.text, borderColor: theme.screen.text + '33', backgroundColor: theme.screen.background }]}
					placeholder={translate(GeonexiaTranslationKeys.manual_seconds_short)}
					placeholderTextColor={theme.screen.icon}
					value={seconds}
					onChangeText={setSeconds}
					keyboardType="numeric"
					maxLength={2}
				/>
			</View>
			<TouchableOpacity
				style={[styles.manualSaveButton, { opacity: totalSeconds <= 0 ? 0.4 : 1 }]}
				onPress={handleSave}
				disabled={totalSeconds <= 0}
				activeOpacity={0.8}
			>
				<MaterialIcons name="check" size={18} color="#ffffff" />
				<Text style={styles.manualSaveButtonText}>{translate(GeonexiaTranslationKeys.manual_save_activity)}</Text>
			</TouchableOpacity>
			<TouchableOpacity style={styles.manualCancelButton} onPress={onClose} activeOpacity={0.8}>
				<Text style={[styles.manualCancelButtonText, { color: theme.screen.text }]}>{translate(GeonexiaTranslationKeys.cancel)}</Text>
			</TouchableOpacity>
		</View>
	);
}

// ─── Manual Activity: Route Selection ────────────────────────────────────────

function RouteSelectionContent({
	routes,
	onSelect,
	onClose,
	theme,
}: Readonly<{
	routes: SavedRoute[];
	onSelect: (route: SavedRoute) => void;
	onClose: () => void;
	theme: ReturnType<typeof useTheme>['theme'];
}>) {
	const { translate } = useTranslation();
	if (routes.length === 0) {
		return (
			<View style={styles.manualContainer}>
				<Text style={[styles.manualDescription, { color: theme.screen.icon, textAlign: 'center', marginTop: 16 }]}>
					{translate(GeonexiaTranslationKeys.manual_no_routes_message)}
				</Text>
				<TouchableOpacity style={styles.manualCancelButton} onPress={onClose} activeOpacity={0.8}>
					<Text style={[styles.manualCancelButtonText, { color: theme.screen.text }]}>{translate(GeonexiaTranslationKeys.close)}</Text>
				</TouchableOpacity>
			</View>
		);
	}

	return (
		<View style={styles.manualContainer}>
			<Text style={[styles.manualDescription, { color: theme.screen.text }]}>
				{translate(GeonexiaTranslationKeys.manual_select_route)}
			</Text>
			<View>
				{routes.map((route, idx) => {
					const count = routes.length;
					let groupPosition: 'single' | 'top' | 'bottom' | 'middle';
					if (count === 1) groupPosition = 'single';
					else if (idx === 0) groupPosition = 'top';
					else if (idx === count - 1) groupPosition = 'bottom';
					else groupPosition = 'middle';
					return (
						<SettingsList
							key={route.id}
							leftIcon={<MaterialIcons name="route" size={20} color="#ffffff" />}
							iconBackgroundColor={PRIMARY_COLOR}
							title={route.name}
							groupPosition={groupPosition}
							showSeparator={idx < count - 1}
							onPress={() => onSelect(route)}
							rightIcon={<MaterialIcons name="chevron-right" size={20} color={theme.screen.icon} />}
						/>
					);
				})}
			</View>
			<TouchableOpacity style={styles.manualCancelButton} onPress={onClose} activeOpacity={0.8}>
				<Text style={[styles.manualCancelButtonText, { color: theme.screen.text }]}>{translate(GeonexiaTranslationKeys.cancel)}</Text>
			</TouchableOpacity>
		</View>
	);
}

// Fire-and-forget: fetch map features for enclosed-only tiles that have no
// cached feature data yet, so the pine tree billboard can be applied even
// when the feature cache was empty or incomplete.
async function applyForestBillboardsForUncachedTiles(records: Record<string, any>, hexTileFeatureCache: HexTileFeatureCache, dispatch: AppDispatch) {
	try {
		const enclosedWithoutCache = Object.entries(records)
			.filter(([hexId, rec]) => rec.enclosedCount > 0 && !rec.walkedOn && !hexTileFeatureCache[hexId])
			.map(([hexId]) => hexId);

		if (enclosedWithoutCache.length === 0) return;

		const newEntries: HexTileFeatureCache = {};
		for (const hexId of enclosedWithoutCache) {
			try {
				const features = await queryTileFeaturesForHexCell(hexId); // NOSONAR S9382 - sequential on purpose: each iteration downloads vector tiles over HTTP from the public OpenFreeMap tile server, firing all hex cells in parallel would hammer it
				newEntries[hexId] = features;
				if (hasForestFeature(features)) {
					dispatch(setBillboardAtAnchor({
						h3Index: hexId,
						anchorColor: BillboardAnchorPosition.CENTER,
						billboard: BILLBOARD_PINE_TREE_LARGE,
					}));
				}
			} catch {
				// ignore per-cell errors
			}
		}
		await mergeHexTileFeatureCache(newEntries);
	} catch (err) {
		console.warn('[Rebuild] Feature cache update failed:', err);
	}
}

/** Lists the less frequent actions of the activities screen with readable labels. */
function ActivitiesMenuContent({
	onImport,
	onExport,
	onRebuild,
}: Readonly<{ onImport: () => void; onExport: () => void; onRebuild: () => void }>) {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const chevron = <MaterialIcons name="chevron-right" size={22} color={theme.screen.icon} />;
	return (
		<View style={styles.menuContainer}>
			<SettingsList
				iconBgColor={MENU_DATA_COLOR}
				leftIcon={<MaterialIcons name="file-download" size={22} color="#ffffff" />}
				label={translate(GeonexiaTranslationKeys.activities_import)}
				value={translate(GeonexiaTranslationKeys.activities_import_hint)}
				stackedValue
				rightIcon={chevron}
				handleFunction={onImport}
				groupPosition="top"
			/>
			<SettingsList
				iconBgColor={MENU_DATA_COLOR}
				leftIcon={<MaterialIcons name="file-upload" size={22} color="#ffffff" />}
				label={translate(GeonexiaTranslationKeys.activities_export)}
				value={translate(GeonexiaTranslationKeys.activities_export_hint)}
				stackedValue
				rightIcon={chevron}
				handleFunction={onExport}
				groupPosition="middle"
			/>
			<SettingsList
				iconBgColor={MENU_REBUILD_COLOR}
				leftIcon={<MaterialIcons name="refresh" size={22} color="#ffffff" />}
				label={translate(GeonexiaTranslationKeys.settings_rebuild_world)}
				value={translate(GeonexiaTranslationKeys.activities_rebuild_hint)}
				stackedValue
				rightIcon={chevron}
				handleFunction={onRebuild}
				groupPosition="bottom"
			/>
		</View>
	);
}

function ActivitiesHeaderRight({ onOpenMenu }: Readonly<{ onOpenMenu: () => void }>) {
	const { translate } = useTranslation();
	return (
		<TouchableOpacity
			onPress={onOpenMenu}
			style={styles.headerMenuButton}
			activeOpacity={0.7}
			accessibilityRole="button"
			accessibilityLabel={translate(GeonexiaTranslationKeys.activities_more_options)}
		>
			<MaterialIcons name="more-vert" size={26} color={PRIMARY_COLOR} />
		</TouchableOpacity>
	);
}

function makeActivitiesHeaderRight(onOpenMenu: () => void) {
	return () => <ActivitiesHeaderRight onOpenMenu={onOpenMenu} />;
}

// ─── Import helpers ────────────────────────────────────────────────────────

/**
 * Normalizes the parsed import payload into a raw activities array plus any
 * exported routes. Supports three formats:
 *  1. New: { activities: [...], routes: [...] }
 *  2. Old: [...] (array of activities)
 *  3. Old: single activity object
 */
function extractImportedActivitiesAndRoutes(parsed: unknown): { rawActivities: unknown[]; exportedRoutes: SavedRoute[] } {
	if (
		typeof parsed === 'object' &&
		parsed !== null &&
		!Array.isArray(parsed) &&
		Array.isArray((parsed as Record<string, unknown>).activities)
	) {
		const wrapper = parsed as Record<string, unknown>;
		const rawActivities = wrapper.activities as unknown[];
		const exportedRoutes = Array.isArray(wrapper.routes) ? (wrapper.routes as SavedRoute[]) : [];
		return { rawActivities, exportedRoutes };
	}
	return { rawActivities: Array.isArray(parsed) ? parsed : [parsed], exportedRoutes: [] };
}

/** Validates that every raw imported entry looks like a SavedActivity. Returns null if any entry is invalid. */
function validateImportedActivities(rawActivities: unknown[]): SavedActivity[] | null {
	const validActivities: SavedActivity[] = [];
	for (const item of rawActivities) {
		const activity = item as SavedActivity;
		if (
			typeof activity.id !== 'string' ||
			typeof activity.startedAt !== 'number' ||
			!Array.isArray(activity.routePoints)
		) {
			return null;
		}
		validActivities.push(activity);
	}
	return validActivities;
}

/**
 * Resolves (or creates) the route an imported activity should link to, mutating
 * `existingRoutes` in place when a route is matched or newly created. Returns the
 * resolved routeId together with the (possibly incremented) routeIdOffset used to
 * keep generated route ids unique within a single import batch.
 */
function resolveRouteForImportedActivity(
	activity: SavedActivity,
	existingRoutes: SavedRoute[],
	exportedRouteMap: Map<string, SavedRoute>,
	routeIdOffset: number,
): { routeId: string | null | undefined; routeIdOffset: number } {
	const hexTiles = activity.hexTilesOrdered ?? [];
	const h3Res = activity.h3Resolution ?? H3_RESOLUTION_FALLBACK;
	let routeId: string | null | undefined = activity.routeId;

	if (hexTiles.length > 0 && isH3Available()) {
		const match = findMatchingRoutes(hexTiles, existingRoutes, h3Res)[0];
		if (match) {
			// Link to the existing matching route.
			routeId = match.route.id;
			const updatedRoute: SavedRoute = {
				...match.route,
				activityIds: [...new Set([...(match.route.activityIds ?? []), activity.id])],
			};
			void saveRoute(updatedRoute);
			const idx = existingRoutes.findIndex((r) => r.id === match.route.id);
			if (idx >= 0) existingRoutes[idx] = updatedRoute;
		} else {
			// No matching route on this device — create one from the imported tiles.
			// Prefer the exported route's name when available.
			const exportedRoute = activity.routeId ? exportedRouteMap.get(activity.routeId) : undefined;
			const d = new Date(activity.startedAt);
			const name = exportedRoute?.name ?? `Route ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
			const routePoints =
				activity.routePoints.length > 0
					? activity.routePoints
					: synthesizeManualActivityRoutePoints(
						hexTiles,
						activity.startedAt,
						(activity.endedAt - activity.startedAt),
						activity.stats.distanceKm,
					);
			const newRoute: SavedRoute = {
				id: String(Date.now() + routeIdOffset++),
				name,
				hexTiles,
				h3Resolution: h3Res,
				createdAt: activity.startedAt,
				sportType: activity.sportType,
				walkedEdges: computeEdgesFromRoutePoints(routePoints, h3Res),
				walkedEdgesRedLine: computeEdgesFromRoutePoints(routePoints, RED_LINE_GRID_RESOLUTION),
				walkedEdgesRedLineResolution: RED_LINE_GRID_RESOLUTION,
				activityIds: [activity.id],
			};
			void saveRoute(newRoute);
			existingRoutes.push(newRoute);
			routeId = newRoute.id;
		}
	}

	return { routeId, routeIdOffset };
}

// ─── Activities Screen ────────────────────────────────────────────────────────

export default function ActivitiesScreen() {
	const { theme } = useTheme();
	const { translate, language } = useTranslation();
	const syncRevision = useSyncRevision();
	const router = useRouter();
	const navigation = useNavigation();
	const dispatch = useDispatch<AppDispatch>();
	const { show: showImportModal, close: closeImportModal } = useMyScrollViewModal();
	const { show: showManualModal, close: closeManualModal } = useMyScrollViewModal();
	const { show: showMenuModal, close: closeMenuModal } = useMyScrollViewModal();
	const { showAlert } = useGeonexiaAlert();
	const [activities, setActivities] = useState<SavedActivity[]>([]);
	const [routes, setRoutes] = useState<SavedRoute[]>([]);
	const [loading, setLoading] = useState(true);

	const loadData = useCallback(() => {
		setLoading(true);
		void Promise.all([loadActivities(), loadRoutes()])
			.then(([acts, rts]) => {
				setActivities(acts);
				setRoutes(rts);
			})
			.finally(() => setLoading(false));
	}, [syncRevision]);

	// Reload when screen comes into focus (e.g. after returning from detail or record)
	useFocusEffect(loadData);

	const applyImportedHexTiles = useCallback((activity: SavedActivity) => {
		if (!isH3Available()) return;
		dispatch(startRun());
		const h3Set = new Set<string>();
		for (const point of activity.routePoints) {
			try {
				const cell = latLngToCell(point.lat, point.lng, H3_IMPORT_RESOLUTION);
				if (cell && !h3Set.has(cell)) {
					h3Set.add(cell);
					dispatch(markVisited({ h3Indices: [cell], timestamp: point.timestamp }));
				}
			} catch {
				// Skip invalid points
			}
		}
	}, [dispatch]);

	const handleImport = useCallback(async (code: string) => {
		let parsed: unknown;
		try {
			parsed = JSON.parse(code);
		} catch {
			showAlert(translate(GeonexiaTranslationKeys.import_failed_title), translate(GeonexiaTranslationKeys.import_invalid_code));
			return;
		}

		const { rawActivities, exportedRoutes } = extractImportedActivitiesAndRoutes(parsed);

		const validActivities = validateImportedActivities(rawActivities);
		if (!validActivities) {
			showAlert(translate(GeonexiaTranslationKeys.import_failed_title), translate(GeonexiaTranslationKeys.import_invalid_entries));
			return;
		}

		// Build a lookup map for exported route names so new routes inherit the
		// original name instead of a generated date-based fallback.
		const exportedRouteMap = new Map(exportedRoutes.map((r) => [r.id, r]));

		// Load existing routes once so we can check for matches without
		// re-reading from disk for every activity.
		const existingRoutes = await loadRoutes();
		let routeIdOffset = 0;

		for (const activity of validActivities) {
			const resolved = resolveRouteForImportedActivity(activity, existingRoutes, exportedRouteMap, routeIdOffset);
			const { routeId } = resolved;
			routeIdOffset = resolved.routeIdOffset;

			const activityToSave: SavedActivity =
				routeId !== activity.routeId ? { ...activity, routeId } : activity;
			void saveActivity(activityToSave);
			applyImportedHexTiles(activityToSave);
		}
		closeImportModal();
		loadData();
		const count = validActivities.length;
		showAlert(translate(GeonexiaTranslationKeys.import_done_title), translate(GeonexiaTranslationKeys.import_done_message, { count }));
	}, [applyImportedHexTiles, closeImportModal, loadData]);

	const handleExportAll = useCallback(async () => {
		const allActivities = await loadActivities();
		if (allActivities.length === 0) {
			showAlert(translate(GeonexiaTranslationKeys.export_nothing_title), translate(GeonexiaTranslationKeys.export_nothing_message));
			return;
		}
		// Collect the routes referenced by the exported activities so the
		// receiver knows route names and can re-use them on import.
		const allRoutes = await loadRoutes();
		const referencedRouteIds = new Set(
			allActivities.map((a) => a.routeId).filter((id): id is string => typeof id === 'string'),
		);
		const exportedRoutes = allRoutes.filter((r) => referencedRouteIds.has(r.id));

		// Ensure every activity carries its id (guard against legacy saves).
		const exportedActivities = allActivities.map((a, idx) => ({
			...a,
			id: a.id ?? `${a.startedAt}-export-${idx}`,
		}));

		const json = JSON.stringify({ activities: exportedActivities, routes: exportedRoutes }, null, 2);
		try {
			const result = await saveJsonToFile(json, buildJsonExportFilename('geonexia-activities'));
			if (result === 'cancelled') return;
			const count = allActivities.length;
			showAlert(translate(GeonexiaTranslationKeys.detail_exported_title), translate(GeonexiaTranslationKeys.export_done_message, { count }));
		} catch {
			showAlert(translate(GeonexiaTranslationKeys.detail_export_failed_title), translate(GeonexiaTranslationKeys.detail_export_failed_message));
		}
	}, []);

	const handleRebuildMap = useCallback(() => {
		showAlert(
			translate(GeonexiaTranslationKeys.settings_rebuild_world),
			translate(GeonexiaTranslationKeys.settings_rebuild_message),
			[
				{ text: translate(GeonexiaTranslationKeys.cancel), style: 'cancel' },
				{
					text: translate(GeonexiaTranslationKeys.settings_rebuild_confirm),
					style: 'destructive',
					onPress: async () => {
						if (!isH3Available()) {
							showAlert(translate(GeonexiaTranslationKeys.settings_not_available_title), translate(GeonexiaTranslationKeys.settings_h3_unavailable_message));
							return;
						}
						const allActivities = await loadActivities();
						if (allActivities.length === 0) {
							showAlert(translate(GeonexiaTranslationKeys.no_activities), translate(GeonexiaTranslationKeys.rebuild_no_activities_message));
							return;
						}

						// Recompute enclosed tiles for every activity that has enough walked tiles.
						// This corrects stale stored values (e.g. open-route activities that were
						// previously recorded with a closed loop) and fills in missing data for
						// activities saved before the computed field was introduced.
						// The canonical home for enclosed-tile data is computed.enclosedHexTiles.
						// The top-level fields enclosedHexTiles / hexTilesEnclosed are legacy and
						// must never be written; they are only kept for reading old activity files.
						for (const activity of allActivities) {
							let updated = false;

							// Always recompute from the route when enough walked tiles are available.
							// Include interpolated GPS point tiles so routes closed via route
							// interpolation also form a proper closed loop for the polygon check.
							// Fall back to stored values only for legacy activities without hexTilesOrdered.
							let enclosedTiles: string[];
							if (activity.hexTilesOrdered?.length) {
								const h3Res = activity.h3Resolution ?? H3_RESOLUTION_FALLBACK;
								enclosedTiles = findEnclosedCellsFromHexTiles(
									buildFullRouteTileIds(activity.hexTilesOrdered, activity.routePoints, h3Res),
									h3Res,
								);
							} else {
								enclosedTiles =
									activity.computed?.enclosedHexTiles ??
									getEffectiveEnclosedHexTiles(activity);
							}

							if (!activity.computed) {
								activity.computed = computeActivityData(activity, enclosedTiles);
								activity.enclosedTileCount ??= enclosedTiles.length;
								updated = true;
							} else if (
								!Array.isArray(activity.computed.enclosedHexTiles) ||
								activity.computed.enclosedHexTiles.length !== enclosedTiles.length ||
								activity.computed.enclosedHexTiles.some((id, i) => id !== enclosedTiles[i])
							) {
								activity.computed = { ...activity.computed, enclosedHexTiles: enclosedTiles };
								activity.enclosedTileCount = enclosedTiles.length;
								updated = true;
							}

							if (updated) {
								try { await saveActivity(activity); } catch (err) { console.warn('[Rebuild] Failed to save migrated activity:', activity.id, err); } // NOSONAR S9382 - sequential on purpose: saveActivity/deleteActivity read-modify-write the shared activities index key, parallel calls would lose index updates
							}
						}

						// Rebuild from activity data (hexTilesVisited + enclosedHexTiles),
						// applying dirt/grass terrain automatically after counting visits.
						// All existing tile state (including manual customizations) is discarded.
						const sorted = [...allActivities].sort((a, b) => a.startedAt - b.startedAt);
						const hexTileFeatureCache = await loadHexTileFeatureCache();
						const homeHexTile = store.getState().playerInformation.homeHexTile;
						const { records, walkedEdges, walkedEdgesRedLine } = rebuildMapFromActivities(sorted, hexTileFeatureCache, homeHexTile);
						const routes = await loadRoutes();
						applyRouteBenches(records, sorted, routes);
						dispatch(loadPersistedState(records));
						dispatch(loadWalkedEdgesState(walkedEdges));
						dispatch(loadWalkedEdgesRedLineState(walkedEdgesRedLine));

						void applyForestBillboardsForUncachedTiles(records, hexTileFeatureCache, dispatch);

						const count = allActivities.length;
						showAlert(translate(GeonexiaTranslationKeys.settings_rebuild_done_title), translate(GeonexiaTranslationKeys.settings_rebuild_done_message, { count }));
					},
				},
			],
		);
	}, [dispatch]);

	const handleImportFromFile = useCallback(async () => {
		let content: string | null;
		try {
			content = await pickJsonFromFile();
		} catch {
			showAlert(translate(GeonexiaTranslationKeys.import_failed_title), translate(GeonexiaTranslationKeys.import_file_unreadable));
			return;
		}
		if (content == null) return;
		await handleImport(content.trim());
	}, [handleImport]);

	const openImportModal = useCallback(() => {
		showImportModal({
			title: translate(GeonexiaTranslationKeys.import_title),
			children: (
				<ImportContent
					onImport={handleImport}
					onImportFile={handleImportFromFile}
					onCancel={closeImportModal}
					theme={theme}
				/>
			),
			keyboardShouldPersistTaps: 'handled',
		});
	}, [showImportModal, handleImport, handleImportFromFile, closeImportModal, theme]);

	// Persists a manually-entered activity, links it to its route, applies its
	// hex tiles/edges to the in-memory map state, then closes the modal and navigates to it.
	const handleManualActivitySave = useCallback((activity: SavedActivity, selectedRoute: SavedRoute) => {
		void saveActivity(activity);
		// Add activity ID to route.activityIds
		const updatedIds = [...new Set([...(selectedRoute.activityIds ?? []), activity.id])];
		const updatedRoute = { ...selectedRoute, activityIds: updatedIds };
		void saveRoute(updatedRoute);
		setRoutes((prev) => prev.map((r) => r.id === updatedRoute.id ? updatedRoute : r));
		setActivities((prev) => [activity, ...prev]);
		// Apply the route's hex tiles and edges to the in-memory map state
		if (isH3Available() && selectedRoute.hexTiles.length > 0) {
			dispatch(startRun());
			dispatch(markVisited({ h3Indices: selectedRoute.hexTiles, timestamp: activity.startedAt }));
			// Apply enclosed tiles so the map rebuild produces the correct terrain
			const enclosed = activity.computed?.enclosedHexTiles ?? activity.enclosedHexTiles ?? [];
			if (enclosed.length > 0) {
				dispatch(markEnclosed({ h3Indices: enclosed, timestamp: activity.startedAt }));
			}
			// Record hex-to-hex transitions so walk path spokes are drawn
			const hexTilesOrdered = activity.hexTilesOrdered ?? selectedRoute.hexTiles;
			const edges = computeEdgesFromHexTiles(hexTilesOrdered);
			if (edges.length > 0) {
				dispatch(addWalkedEdges(edges));
			}
			// Record red-line edges using the activity's already-computed
			// red-line route points (synthesized in handleSave).
			const edgesRedLine = computeEdgesFromRoutePoints(activity.routePoints, RED_LINE_GRID_RESOLUTION);
			if (edgesRedLine.length > 0) {
				dispatch(addWalkedEdgesRedLine(edgesRedLine));
			}
		}
		closeManualModal();
		router.push(`/activities/${activity.id}`);
	}, [dispatch, router, closeManualModal]);

	const openManualActivityModal = useCallback(() => {
		if (routes.length === 0) {
			showAlert(translate(GeonexiaTranslationKeys.manual_no_routes_title), translate(GeonexiaTranslationKeys.manual_no_routes_message));
			return;
		}
		showManualModal({
			title: translate(GeonexiaTranslationKeys.manual_activity_title),
			children: (
				<RouteSelectionContent
					routes={routes}
					onSelect={(selectedRoute) => {
						closeManualModal();
						// Show duration input in a fresh modal
						showManualModal({
							title: translate(GeonexiaTranslationKeys.manual_enter_duration_title),
							keyboardShouldPersistTaps: 'handled',
							children: (
								<ManualActivityDurationContent
									route={selectedRoute}
									onSave={(activity) => handleManualActivitySave(activity, selectedRoute)}
									onClose={closeManualModal}
									theme={theme}
								/>
							),
						});
					}}
					onClose={closeManualModal}
					theme={theme}
				/>
			),
		});
	}, [routes, showManualModal, closeManualModal, showAlert, theme, router, dispatch]);

	// One menu button in the header bundles import, export and rebuild with readable labels.
	const openActivitiesMenu = useCallback(() => {
		const runAfterClose = (action: () => void) => () => {
			closeMenuModal();
			action();
		};
		showMenuModal({
			title: translate(GeonexiaTranslationKeys.activities_menu_title),
			children: (
				<ActivitiesMenuContent
					onImport={runAfterClose(openImportModal)}
					onExport={runAfterClose(() => void handleExportAll())}
					onRebuild={runAfterClose(handleRebuildMap)}
				/>
			),
		});
	}, [showMenuModal, closeMenuModal, translate, openImportModal, handleExportAll, handleRebuildMap]);

	useLayoutEffect(() => {
		navigation.setOptions({
			headerRight: makeActivitiesHeaderRight(openActivitiesMenu),
		});
	}, [navigation, openActivitiesMenu]);

	const handleActivityPress = useCallback((id: string) => {
		router.push(`/activities/${id}`);
	}, [router]);

	const manualButton = (
		<ManualActivityButton
			onPress={openManualActivityModal}
			title={translate(GeonexiaTranslationKeys.cards_add_manual_activity)}
			hint={translate(GeonexiaTranslationKeys.cards_add_manual_activity_hint)}
		/>
	);

	if (!loading && activities.length === 0) {
		return (
			<ScrollView style={[styles.container, { backgroundColor: theme.screen.background }]} contentContainerStyle={styles.listContent}>
				{manualButton}
				<EmptyState
					style={styles.emptyState}
					renderIcon={(color) => <Ionicons name="fitness-outline" size={38} color={color} />}
					title={translate(GeonexiaTranslationKeys.empty_activities_title)}
					description={translate(GeonexiaTranslationKeys.empty_activities_description)}
				/>
			</ScrollView>
		);
	}

	const routeMap = new Map<string, SavedRoute>(routes.map((r) => [r.id, r]));
	const monthGroups = groupActivitiesByMonth(activities, language);

	return (
		<View style={styles.screen}>
			<RouteMapSnapshotRenderer />
			<ScrollView style={[styles.container, { backgroundColor: theme.screen.background }]} contentContainerStyle={styles.listContent}>
				{manualButton}
				{monthGroups.map((group, groupIdx) => {
					const totalKm = group.activities.reduce((sum, a) => sum + (a.stats.distanceKm || 0), 0);
					const countLabel =
						group.activities.length === 1
							? translate(GeonexiaTranslationKeys.cards_activity_count_one)
							: translate(GeonexiaTranslationKeys.cards_activity_count_other, { count: group.activities.length });
					const indexOffset = monthGroups.slice(0, groupIdx).reduce((sum, g) => sum + g.activities.length, 0);
					return (
						<View key={group.key} style={styles.monthGroup}>
							<View style={styles.monthHeader}>
								<Text style={[styles.monthTitle, { color: theme.screen.text }]}>{group.title}</Text>
								<Text style={[styles.monthSummary, { color: theme.screen.placeholder }]}>
									{`${countLabel} · ${formatCardDistance(totalKm, language)}`}
								</Text>
							</View>
							{group.activities.map((item, idx) => (
								<ActivityCard
									key={item.id}
									activity={item}
									routeName={item.routeId ? routeMap.get(item.routeId)?.name : undefined}
									index={indexOffset + idx}
									onPress={() => handleActivityPress(item.id)}
								/>
							))}
						</View>
					);
				})}
			</ScrollView>
		</View>
	);
}

// ─── List helpers ─────────────────────────────────────────────────────────────

type MonthGroup = { key: string; title: string; activities: SavedActivity[] };

/** Newest first, grouped by calendar month ("Dezember 2026"). */
function groupActivitiesByMonth(activities: SavedActivity[], language: string): MonthGroup[] {
	const sorted = [...activities].sort((a, b) => b.startedAt - a.startedAt);
	return sorted.reduce<MonthGroup[]>((groups, activity) => {
		const date = new Date(activity.startedAt);
		const key = `${date.getFullYear()}-${date.getMonth()}`;
		const current = groups[groups.length - 1];
		if (current?.key === key) {
			current.activities.push(activity);
			return groups;
		}
		groups.push({ key, title: formatMonthTitle(date, language), activities: [activity] });
		return groups;
	}, []);
}

function formatMonthTitle(date: Date, language: string): string {
	try {
		return date.toLocaleDateString(language, { month: 'long', year: 'numeric' });
	} catch {
		return `${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
	}
}

/** Primary entry point for adding an activity without GPS. */
function ManualActivityButton({ onPress, title, hint }: Readonly<{ onPress: () => void; title: string; hint: string }>) {
	const { theme, isDark } = useTheme();
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={title}
			accessibilityHint={hint}
			style={({ pressed }) => [
				styles.manualButton,
				{
					backgroundColor: isDark ? 'rgba(37,99,235,0.18)' : 'rgba(37,99,235,0.08)',
					borderColor: isDark ? 'rgba(96,165,250,0.35)' : 'rgba(37,99,235,0.22)',
					transform: [{ scale: pressed ? 0.98 : 1 }],
				},
			]}
		>
			<View style={styles.manualButtonIcon}>
				<MaterialIcons name="add" size={22} color="#ffffff" />
			</View>
			<View style={styles.manualButtonTexts}>
				<Text style={[styles.manualButtonTitle, { color: isDark ? '#bfdbfe' : PRIMARY_COLOR }]} numberOfLines={1}>
					{title}
				</Text>
				<Text style={[styles.manualButtonHint, { color: theme.screen.placeholder }]} numberOfLines={2}>
					{hint}
				</Text>
			</View>
			<MaterialIcons name="chevron-right" size={22} color={isDark ? '#bfdbfe' : PRIMARY_COLOR} />
		</Pressable>
	);
}

const styles = StyleSheet.create({
	screen: {
		flex: 1,
	},
	container: {
		flex: 1,
	},
	listContent: {
		paddingHorizontal: 16,
		paddingTop: 14,
		paddingBottom: 32,
		gap: 10,
	},
	monthGroup: {
		gap: 14,
		marginTop: 8,
	},
	monthHeader: {
		flexDirection: 'row',
		alignItems: 'baseline',
		justifyContent: 'space-between',
		paddingHorizontal: 4,
		paddingTop: 10,
	},
	monthTitle: {
		fontSize: 20,
		fontWeight: '800',
		letterSpacing: -0.3,
	},
	monthSummary: {
		fontSize: 13,
		fontWeight: '600',
	},
	manualButton: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingVertical: 12,
		paddingHorizontal: 12,
		borderRadius: 16,
		borderWidth: 1,
	},
	manualButtonIcon: {
		width: 40,
		height: 40,
		borderRadius: 12,
		backgroundColor: PRIMARY_COLOR,
		alignItems: 'center',
		justifyContent: 'center',
	},
	manualButtonTexts: {
		flex: 1,
		gap: 2,
	},
	manualButtonTitle: {
		fontSize: 16,
		fontWeight: '700',
	},
	manualButtonHint: {
		fontSize: 13,
	},
	emptyContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 12,
		paddingHorizontal: 32,
	},
	emptyState: {
		paddingTop: 48,
	},
	headerMenuButton: {
		marginRight: 8,
		padding: 6,
	},
	menuContainer: {
		paddingHorizontal: 16,
		paddingBottom: 24,
	},
	importContainer: {
		paddingTop: 4,
		gap: 12,
	},
	importDescription: {
		fontSize: 14,
		lineHeight: 20,
	},
	importInput: {
		borderWidth: 1,
		borderRadius: 8,
		padding: 10,
		fontSize: 12,
		fontFamily: FontHelper.getMonospaceFontFamily(),
		minHeight: 100,
		textAlignVertical: 'top',
	},
	importConfirmButton: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 12,
		borderRadius: 10,
		gap: 8,
	},
	importConfirmButtonText: {
		color: '#ffffff',
		fontSize: 15,
		fontWeight: '600',
	},
	importCancelButton: {
		alignItems: 'center',
		paddingVertical: 10,
		borderRadius: 10,
	},
	importCancelButtonText: {
		fontSize: 15,
		fontWeight: '500',
	},
	manualContainer: {
		paddingTop: 4,
		gap: 12,
	},
	manualDescription: {
		fontSize: 14,
		lineHeight: 20,
	},
	manualTimeRow: {
		flexDirection: 'row',
		gap: 8,
		alignItems: 'center',
	},
	manualTimeInput: {
		flex: 1,
		borderWidth: 1,
		borderRadius: 8,
		padding: 10,
		fontSize: 16,
		textAlign: 'center',
	},
	manualTimeSeparator: {
		fontSize: 20,
		fontWeight: '700',
	},
	manualSaveButton: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 12,
		borderRadius: 10,
		backgroundColor: '#2563eb',
		gap: 8,
	},
	manualSaveButtonText: {
		color: '#ffffff',
		fontSize: 15,
		fontWeight: '600',
	},
	manualCancelButton: {
		alignItems: 'center',
		paddingVertical: 10,
		borderRadius: 10,
	},
	manualCancelButtonText: {
		fontSize: 15,
		fontWeight: '500',
	},
});
