/**
 * Route planner: set a start point, confirm it, then tap checkpoints. Between
 * two points the line follows roads and footpaths (WalkRouter, on the device),
 * the hex tiles along the line are shown, and the length plus an estimated
 * time are updated with every point.
 *
 * Opened without parameters it plans a new route. With `?id=<routeId>` it
 * edits that route: a planned route gets its own checkpoints back, a recorded
 * one gets checkpoints derived from its hex tiles.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { MapStyleKey, MyMap, MyMapHandle, SettingsList, SettingsListBoolean, SettingsListGroupTitle, useTheme } from 'repo-depkit-common-ui';

import { HEX_TILE_SCRIPT } from '../../assets/hexTileScript';
import DetailHeroCard, { DetailHeroAction, DetailHeroActionRow, getSportHeroIcon, splitDistance, splitDuration, type DetailHeroStat } from '../../components/DetailHeroCard';
import { GEONEXIA_BLUE, GEONEXIA_GREEN, LoadingDots } from '../../components/StartupLoader';
import { buildRouteDisplayData } from '../../helpers/RouteDisplayHelper';
import { buildPlannedRouteGeometry, deriveCheckpoints, estimateDurationMinutes, hexTilesAlongPath, PLAN_DEFAULT_H3_RESOLUTION, PLAN_SPEED_KMH } from '../../helpers/RoutePlanHelper';
import { loadRoute, saveRoute, type SavedRoute } from '../../helpers/RouteStorage';
import { routeWalkingLeg, straightLeg, type LngLat, type WalkLeg } from '../../helpers/WalkRouter';
import { isAvailable as isH3Available } from '../../helpers/H3Helper';
import useGeonexiaAlert from '../../hooks/useGeonexiaAlert';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import type { SportType } from '../../store/sportTypeSlice';
import type { RootState } from '../../store/store';
import { MapLoadingOverlay } from '../../components/MapLoadingOverlay';

const START_COLOR = GEONEXIA_GREEN;
const CHECKPOINT_COLOR = GEONEXIA_BLUE;
const SELECTED_COLOR = '#f59e0b';
const EMPTY_FC = { type: 'FeatureCollection', features: [] };

const SPORT_LABEL_KEYS: Record<SportType, GeonexiaTranslationKeys> = {
	run: GeonexiaTranslationKeys.stats_sport_run,
	walk: GeonexiaTranslationKeys.stats_sport_walk,
	bicycle: GeonexiaTranslationKeys.stats_sport_bicycle,
	motorcycle: GeonexiaTranslationKeys.stats_sport_motorcycle,
	swim: GeonexiaTranslationKeys.stats_sport_swim,
};

type Selection = { index: number; action: 'move' | 'insert' };

type MapMessage = { tag?: string; lat?: number; lng?: number; index?: number };

function legKey(from: LngLat, to: LngLat, followPaths: boolean): string {
	return `${from.join(',')}|${to.join(',')}|${followPaths ? 'w' : 's'}`;
}

/** The legs glued to one line, the shared joint point only once. */
function joinLegs(legs: WalkLeg[]): LngLat[] {
	return legs.flatMap((leg, idx) => (idx === 0 ? leg.path : leg.path.slice(1)));
}

function pointLabel(index: number): string {
	return index === 0 ? 'S' : String(index);
}

function formatDefaultDate(timestamp: number): string {
	const d = new Date(timestamp);
	return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

function boundsOf(points: LngLat[]): [[number, number], [number, number]] | null {
	if (points.length === 0) return null;
	const lngs = points.map((p) => p[0]);
	const lats = points.map((p) => p[1]);
	const pad = 0.002;
	return [
		[Math.min(...lngs) - pad, Math.min(...lats) - pad],
		[Math.max(...lngs) + pad, Math.max(...lats) + pad],
	];
}

function groupPosition(idx: number, count: number): 'single' | 'top' | 'bottom' | 'middle' {
	if (count === 1) return 'single';
	if (idx === 0) return 'top';
	if (idx === count - 1) return 'bottom';
	return 'middle';
}

function PlanBackButton({ color, onPress }: Readonly<{ color: string; onPress: () => void }>) {
	return (
		<TouchableOpacity onPress={onPress} style={styles.headerBackButton} activeOpacity={0.7}>
			<MaterialIcons name="arrow-back" size={24} color={color} />
		</TouchableOpacity>
	);
}

/** Computes the legs between the checkpoints, reusing legs that did not change. */
function useRouteLegs(checkpoints: LngLat[], followPaths: boolean): { legs: WalkLeg[]; calculating: boolean } {
	const cacheRef = useRef(new Map<string, WalkLeg>());
	const generationRef = useRef(0);
	const [version, setVersion] = useState(0);

	const pairs = useMemo(() => checkpoints.slice(1).map((to, idx): [LngLat, LngLat] => [checkpoints[idx]!, to]), [checkpoints]);

	useEffect(() => {
		generationRef.current += 1;
		const generation = generationRef.current;
		const missing = pairs.filter(([from, to]) => !cacheRef.current.has(legKey(from, to, followPaths)));
		if (missing.length === 0) return;
		void Promise.all(
			missing.map(async ([from, to]) => {
				const leg = followPaths ? await routeWalkingLeg(from, to) : straightLeg(from, to);
				cacheRef.current.set(legKey(from, to, followPaths), leg);
			}),
		).then(() => {
			if (generation === generationRef.current) setVersion((v) => v + 1);
		});
	}, [pairs, followPaths]);

	return useMemo(() => {
		const known = pairs.map(([from, to]) => cacheRef.current.get(legKey(from, to, followPaths)));
		return {
			// Legs still being calculated show as a straight line meanwhile.
			legs: known.map((leg, idx) => leg ?? straightLeg(pairs[idx]![0], pairs[idx]![1])),
			calculating: known.some((leg) => leg === undefined),
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pairs, followPaths, version]);
}

/**
 * The drawer keeps screens mounted. Every visit starts a fresh plan, so the
 * content is mounted again on each focus.
 */
export default function RoutePlanScreen() {
	const { id } = useLocalSearchParams<{ id?: string }>();
	const [visit, setVisit] = useState(0);
	useFocusEffect(
		useCallback(() => {
			setVisit((v) => v + 1);
		}, []),
	);
	return <RoutePlanContent key={`${id ?? 'new'}-${visit}`} id={id} />;
}

function RoutePlanContent({ id }: Readonly<{ id?: string }>) {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const { showAlert } = useGeonexiaAlert();
	const router = useRouter();
	const navigation = useNavigation();
	const mapRef = useRef<MyMapHandle>(null);
	const selectedSportType = useSelector((state: RootState) => state.sportType.selectedType);
	const hexTileRecords = useSelector((state: RootState) => state.hexTiles.records);
	const mapTheme = useSelector((state: RootState) => state.displaySettings.mapTheme);

	const [existingRoute, setExistingRoute] = useState<SavedRoute | null>(null);
	const [loading, setLoading] = useState(!!id);
	const [checkpoints, setCheckpoints] = useState<LngLat[]>([]);
	const [history, setHistory] = useState<LngLat[][]>([]);
	const [startConfirmed, setStartConfirmed] = useState(false);
	const [selection, setSelection] = useState<Selection | null>(null);
	const [followPaths, setFollowPaths] = useState(true);
	const [mapMounted, setMapMounted] = useState(false);
	const [dirty, setDirty] = useState(false);

	const sportType: SportType = existingRoute?.sportType ?? selectedSportType;
	const resolution = existingRoute?.h3Resolution ?? PLAN_DEFAULT_H3_RESOLUTION;

	// ── Load the route to edit ──────────────────────────────────────────
	useEffect(() => {
		if (!id) return;
		void loadRoute(id).then((route) => {
			if (route) {
				setExistingRoute(route);
				setCheckpoints(deriveCheckpoints(route));
				setStartConfirmed(true);
			}
			setLoading(false);
		});
	}, [id]);

	// ── Legs, line, hex tiles, stats ────────────────────────────────────
	const { legs, calculating } = useRouteLegs(checkpoints, followPaths);
	const path = useMemo(() => joinLegs(legs), [legs]);
	const hexTiles = useMemo(() => (path.length >= 2 ? hexTilesAlongPath(path, resolution) : []), [path, resolution]);
	const distanceKm = legs.reduce((sum, leg) => sum + leg.distanceMeters, 0) / 1000;
	const durationMinutes = estimateDurationMinutes(distanceKm, sportType);
	const straightCount = followPaths && !calculating ? legs.filter((leg) => !leg.routed).length : 0;
	const lastPoint = checkpoints.at(-1);
	const isRoundTrip = checkpoints.length >= 3 && !!lastPoint && lastPoint[0] === checkpoints[0]![0] && lastPoint[1] === checkpoints[0]![1];
	const canSave = startConfirmed && checkpoints.length >= 2 && path.length >= 2 && !calculating;

	// Latest state for the callbacks below, which are created only once.
	const stateRef = useRef({ checkpoints, startConfirmed, selection, history });
	stateRef.current = { checkpoints, startConfirmed, selection, history };

	// ── Changing the points (with undo) ─────────────────────────────────
	const updateCheckpoints = useCallback((next: LngLat[]) => {
		setHistory([...stateRef.current.history, stateRef.current.checkpoints]);
		setCheckpoints(next);
		setDirty(true);
	}, []);

	const handleUndo = useCallback(() => {
		const previous = stateRef.current.history.at(-1);
		if (!previous) return;
		setCheckpoints(previous);
		setHistory(stateRef.current.history.slice(0, -1));
		setSelection(null);
	}, []);

	const handleMapTap = useCallback(
		(point: LngLat) => {
			const state = stateRef.current;
			if (!state.startConfirmed) {
				setCheckpoints([point]);
				setDirty(true);
				return;
			}
			if (state.selection?.action === 'move') {
				updateCheckpoints(state.checkpoints.map((p, i) => (i === state.selection!.index ? point : p)));
				return;
			}
			if (state.selection?.action === 'insert') {
				const at = state.selection.index + 1;
				updateCheckpoints([...state.checkpoints.slice(0, at), point, ...state.checkpoints.slice(at)]);
				// Keep inserting after the new point, so a section can be fixed with several taps.
				setSelection({ index: at, action: 'insert' });
				return;
			}
			updateCheckpoints([...state.checkpoints, point]);
		},
		[updateCheckpoints],
	);

	const handleMapMessage = useCallback(
		(data: object) => {
			const msg = data as MapMessage;
			if (msg.tag === 'MapComponentMounted') {
				setMapMounted(true);
				return;
			}
			if (msg.tag === 'RoutePlanMapTap' && typeof msg.lat === 'number' && typeof msg.lng === 'number') {
				handleMapTap([msg.lng, msg.lat]);
				return;
			}
			if (msg.tag === 'RoutePlanPointClicked' && typeof msg.index === 'number' && stateRef.current.startConfirmed) {
				const index = msg.index;
				setSelection((prev) => (prev?.index === index ? null : { index, action: 'move' }));
			}
		},
		[handleMapTap],
	);

	// ── Map drawing ─────────────────────────────────────────────────────
	useEffect(() => {
		if (!mapMounted || !mapRef.current) return;
		// One key per message: the map script handles only the first key it knows.
		mapRef.current.sendToMap({ routePlanMode: true });
		mapRef.current.sendToMap({ hexRouteOutlineMode: true });
		// The planned line follows the streets exactly, smoothing would cut its corners.
		mapRef.current.sendToMap({ hexSmoothLines: false });
		return () => {
			mapRef.current?.sendToMap({ routePlanMode: false });
		};
	}, [mapMounted]);

	useEffect(() => {
		if (!mapMounted || !mapRef.current) return;
		const features = checkpoints.map((p, index) => {
			const selected = selection?.index === index;
			const baseColor = index === 0 ? START_COLOR : CHECKPOINT_COLOR;
			return {
				type: 'Feature',
				geometry: { type: 'Point', coordinates: p },
				properties: { index, label: pointLabel(index), color: selected ? SELECTED_COLOR : baseColor, radius: selected ? 14 : 11 },
			};
		});
		// Later features are drawn on top: the start stays visible when a round trip ends there.
		const ordered = [...features.slice(1).reverse(), ...features.slice(0, 1)];
		mapRef.current.sendToMap({ routePlanPoints: { type: 'FeatureCollection', features: ordered } });
	}, [mapMounted, checkpoints, selection]);

	useEffect(() => {
		if (!mapMounted || !mapRef.current) return;
		if (!isH3Available() || hexTiles.length === 0 || path.length < 2) {
			mapRef.current.sendToMap({ hexTileGeoJson: EMPTY_FC });
			mapRef.current.sendToMap({ hexWalkPathGeoJson: EMPTY_FC });
			return;
		}
		const { hexTileGeoJson } = buildRouteDisplayData({ hexTiles, walkedEdges: [], walkedEdgesRedLine: [] }, hexTileRecords);
		mapRef.current.sendToMap({ hexTileGeoJson });
		mapRef.current.sendToMap({
			hexWalkPathGeoJson: {
				type: 'FeatureCollection',
				features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: path }, properties: {} }],
			},
		});
	}, [mapMounted, hexTiles, path, hexTileRecords]);

	// Show the whole route once when editing.
	const fittedRef = useRef(false);
	useEffect(() => {
		if (!mapMounted || !mapRef.current || fittedRef.current || !existingRoute) return;
		const bounds = boundsOf(existingRoute.plannedPath ?? checkpoints);
		if (!bounds) return;
		fittedRef.current = true;
		mapRef.current.sendToMap({ fitBounds: bounds, fitBoundsPadding: 24, pitch: 0, bearing: 0 });
	}, [mapMounted, existingRoute, checkpoints]);

	// ── Leaving and saving ──────────────────────────────────────────────
	const leave = useCallback(() => {
		if (existingRoute) router.navigate(`/routes/${existingRoute.id}`);
		else router.navigate('/routes');
	}, [existingRoute, router]);

	const handleBack = useCallback(() => {
		if (!dirty) {
			leave();
			return;
		}
		showAlert(translate(GeonexiaTranslationKeys.route_plan_discard_title), translate(GeonexiaTranslationKeys.route_plan_discard_message), [
			{ text: translate(GeonexiaTranslationKeys.keep_editing), style: 'cancel' },
			{ text: translate(GeonexiaTranslationKeys.discard), style: 'destructive', onPress: leave },
		]);
	}, [dirty, leave, showAlert, translate]);

	useLayoutEffect(() => {
		navigation.setOptions({
			headerStyle: { backgroundColor: theme.header.background },
			headerTintColor: theme.header.text,
			title: existingRoute ? existingRoute.name : translate(GeonexiaTranslationKeys.route_plan_title),
			headerLeft: () => <PlanBackButton color={theme.header.text} onPress={handleBack} />,
		});
	}, [navigation, theme.header.background, theme.header.text, existingRoute, translate, handleBack]);

	const handleSave = useCallback(async () => {
		if (!canSave) return;
		const geometry = buildPlannedRouteGeometry(path, checkpoints, resolution);
		const now = Date.now();
		const route: SavedRoute = existingRoute
			? { ...existingRoute, ...geometry }
			: {
					id: String(now),
					name: translate(GeonexiaTranslationKeys.route_plan_default_name, { date: formatDefaultDate(now) }),
					createdAt: now,
					h3Resolution: resolution,
					sportType,
					...geometry,
				};
		try {
			await saveRoute(route);
		} catch {
			showAlert(translate(GeonexiaTranslationKeys.error_title), translate(GeonexiaTranslationKeys.route_plan_save_error));
			return;
		}
		setDirty(false);
		router.navigate(`/routes/${route.id}`);
	}, [canSave, path, checkpoints, resolution, existingRoute, translate, sportType, showAlert, router]);

	// ── Render ──────────────────────────────────────────────────────────
	const hint = (() => {
		if (!startConfirmed) {
			return translate(checkpoints.length === 0 ? GeonexiaTranslationKeys.route_plan_hint_start : GeonexiaTranslationKeys.route_plan_hint_confirm);
		}
		if (selection?.action === 'move') return translate(GeonexiaTranslationKeys.route_plan_hint_move, { label: pointLabel(selection.index) });
		if (selection?.action === 'insert') return translate(GeonexiaTranslationKeys.route_plan_hint_insert, { label: pointLabel(selection.index) });
		return translate(GeonexiaTranslationKeys.route_plan_hint_checkpoint);
	})();

	const stats: DetailHeroStat[] = [
		{ key: 'length', icon: 'map-marker-distance', color: GEONEXIA_BLUE, label: translate(GeonexiaTranslationKeys.route_plan_length), ...splitDistance(distanceKm) },
		{ key: 'time', icon: 'timer-outline', color: '#7c3aed', label: translate(GeonexiaTranslationKeys.route_plan_duration), ...splitDuration(durationMinutes * 60) },
		{ key: 'tiles', icon: 'hexagon-multiple', color: GEONEXIA_GREEN, label: translate(GeonexiaTranslationKeys.tiles), value: String(new Set(hexTiles).size) },
	];

	const pointTitle = (index: number) =>
		index === 0 ? translate(GeonexiaTranslationKeys.route_plan_start) : translate(GeonexiaTranslationKeys.route_plan_checkpoint, { number: index });

	const removePoint = (index: number) => {
		updateCheckpoints(checkpoints.filter((_, i) => i !== index));
		setSelection(null);
	};

	const footer = startConfirmed ? (
		<DetailHeroActionRow>
			<DetailHeroAction testID="route-plan-undo" variant="tinted" icon="undo" label={translate(GeonexiaTranslationKeys.route_plan_undo)} onPress={handleUndo} />
			<DetailHeroAction testID="route-plan-save" icon="content-save-outline" color={canSave ? GEONEXIA_GREEN : '#9ca3af'} label={translate(GeonexiaTranslationKeys.save)} onPress={() => void handleSave()} />
		</DetailHeroActionRow>
	) : (
		checkpoints.length === 1 && (
			<DetailHeroActionRow>
				<DetailHeroAction
					testID="route-plan-confirm-start"
					icon="check"
					color={START_COLOR}
					label={translate(GeonexiaTranslationKeys.route_plan_confirm_start)}
					onPress={() => {
						setStartConfirmed(true);
						setHistory([]);
					}}
				/>
			</DetailHeroActionRow>
		)
	);

	if (loading) {
		return (
			<View style={[styles.centered, { backgroundColor: theme.screen.background }]}>
				<LoadingDots color={GEONEXIA_BLUE} />
			</View>
		);
	}

	const initialCenter = checkpoints[0] ? { lng: checkpoints[0][0], lat: checkpoints[0][1] } : undefined;

	return (
		<View style={[styles.screen, { backgroundColor: theme.screen.background }]}>
			<View style={styles.mapContainer}>
				<MyMap
					ref={mapRef}
					onMessage={handleMapMessage}
					injectScript={HEX_TILE_SCRIPT}
					initialCenter={initialCenter}
					initialZoom={16}
					initialPitch={0}
					loadingOverlay={<MapLoadingOverlay />}
					mapStyleKey={mapTheme as MapStyleKey}
				/>
				<View style={styles.hintBanner} pointerEvents="box-none">
					<Text style={styles.hintText}>{hint}</Text>
					{selection && (
						<TouchableOpacity onPress={() => setSelection(null)} style={styles.hintClose} accessibilityRole="button" accessibilityLabel={translate(GeonexiaTranslationKeys.cancel)}>
							<MaterialIcons name="close" size={16} color="#ffffff" />
						</TouchableOpacity>
					)}
				</View>
				{startConfirmed && checkpoints.length >= 2 && !isRoundTrip && (
					<TouchableOpacity
						testID="route-plan-back-to-start"
						style={styles.backToStartPill}
						onPress={() => updateCheckpoints([...checkpoints, checkpoints[0]!])}
						accessibilityRole="button"
						accessibilityLabel={translate(GeonexiaTranslationKeys.route_plan_back_to_start)}
						activeOpacity={0.85}
					>
						<MaterialIcons name="settings-backup-restore" size={18} color="#ffffff" />
						<Text style={styles.backToStartText}>{translate(GeonexiaTranslationKeys.route_plan_back_to_start)}</Text>
					</TouchableOpacity>
				)}
				{calculating && (
					<View style={styles.calculatingChip}>
						<LoadingDots color="#ffffff" />
						<Text style={styles.calculatingText}>{translate(GeonexiaTranslationKeys.route_plan_calculating)}</Text>
					</View>
				)}
			</View>

			<ScrollView style={styles.panel} contentContainerStyle={styles.panelContent}>
				<DetailHeroCard
					icon={getSportHeroIcon(sportType)}
					eyebrow={translate(GeonexiaTranslationKeys.route_plan_speed_basis, { sport: translate(SPORT_LABEL_KEYS[sportType]), speed: PLAN_SPEED_KMH[sportType] })}
					title={existingRoute?.name ?? translate(GeonexiaTranslationKeys.route_plan_title)}
					subtitle={startConfirmed && checkpoints.length < 2 ? translate(GeonexiaTranslationKeys.route_plan_need_checkpoint) : undefined}
					stats={stats}
					columns={3}
					footer={footer || undefined}
				/>

				<View style={styles.list}>
					<SettingsListBoolean
						leftIcon={<MaterialIcons name="alt-route" size={20} color="#ffffff" />}
						iconBgColor={GEONEXIA_BLUE}
						label={translate(GeonexiaTranslationKeys.route_plan_follow_paths)}
						valueActive={translate(GeonexiaTranslationKeys.active)}
						valueInactive={translate(GeonexiaTranslationKeys.inactive)}
						isEnabled={followPaths}
						onToggle={() => {
							setFollowPaths((v) => !v);
							setDirty(true);
						}}
						groupPosition="single"
					/>
					<Text style={[styles.note, { color: theme.screen.icon }]}>
						{followPaths ? translate(GeonexiaTranslationKeys.route_plan_follow_paths_description) : ''}
						{straightCount > 0 ? ` ${translate(GeonexiaTranslationKeys.route_plan_straight_note, { count: straightCount })}` : ''}
					</Text>

					{startConfirmed && checkpoints.length > 0 && (
						<>
							<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.route_plan_points)} />
							{checkpoints.map((_, index) => {
								const isSelected = selection?.index === index;
								return (
									<View key={`point-${index}`}>
										<SettingsList
											leftIcon={<Text style={styles.pointBadgeText}>{pointLabel(index)}</Text>}
											iconBackgroundColor={isSelected ? SELECTED_COLOR : index === 0 ? START_COLOR : CHECKPOINT_COLOR}
											title={pointTitle(index)}
											rightIcon={<MaterialIcons name={isSelected ? 'expand-less' : 'expand-more'} size={20} color={theme.screen.icon} />}
											groupPosition={groupPosition(index, checkpoints.length)}
											showSeparator={index < checkpoints.length - 1}
											onPress={() => setSelection(isSelected ? null : { index, action: 'move' })}
										/>
										{isSelected && (
											<View style={styles.pointActions}>
												<PointActionChip
													icon="open-with"
													label={translate(GeonexiaTranslationKeys.route_plan_move)}
													active={selection.action === 'move'}
													onPress={() => setSelection({ index, action: 'move' })}
												/>
												<PointActionChip
													icon="add-location-alt"
													label={translate(GeonexiaTranslationKeys.route_plan_insert_after)}
													active={selection.action === 'insert'}
													onPress={() => setSelection({ index, action: 'insert' })}
												/>
												<PointActionChip icon="delete-outline" label={translate(GeonexiaTranslationKeys.route_plan_remove_point)} danger onPress={() => removePoint(index)} />
											</View>
										)}
									</View>
								);
							})}
						</>
					)}
					<Text style={[styles.note, { color: theme.screen.icon }]}>{translate(GeonexiaTranslationKeys.route_plan_data_note)}</Text>
				</View>
			</ScrollView>
		</View>
	);
}

function PointActionChip({
	icon,
	label,
	onPress,
	active = false,
	danger = false,
}: Readonly<{ icon: React.ComponentProps<typeof MaterialIcons>['name']; label: string; onPress: () => void; active?: boolean; danger?: boolean }>) {
	const { theme } = useTheme();
	const color = danger ? '#ef4444' : SELECTED_COLOR;
	return (
		<TouchableOpacity
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={label}
			activeOpacity={0.8}
			style={[styles.chip, { borderColor: color, backgroundColor: active ? color : 'transparent' }]}
		>
			<MaterialIcons name={icon} size={16} color={active ? '#ffffff' : color} />
			<Text style={[styles.chipText, { color: active ? '#ffffff' : theme.screen.text }]}>{label}</Text>
		</TouchableOpacity>
	);
}

const styles = StyleSheet.create({
	screen: {
		flex: 1,
	},
	centered: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	headerBackButton: {
		marginLeft: 8,
		padding: 4,
	},
	mapContainer: {
		height: '55%',
	},
	panel: {
		flex: 1,
	},
	panelContent: {
		paddingBottom: 32,
	},
	hintBanner: {
		position: 'absolute',
		top: 10,
		left: 10,
		right: 10,
		backgroundColor: 'rgba(0,0,0,0.7)',
		borderRadius: 10,
		paddingVertical: 8,
		paddingHorizontal: 12,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	hintText: {
		flex: 1,
		color: '#ffffff',
		fontSize: 13,
		fontWeight: '600',
	},
	hintClose: {
		padding: 2,
	},
	backToStartPill: {
		position: 'absolute',
		right: 10,
		bottom: 30,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		backgroundColor: START_COLOR,
		borderRadius: 999,
		paddingVertical: 8,
		paddingHorizontal: 14,
		shadowColor: '#000000',
		shadowOpacity: 0.25,
		shadowRadius: 4,
		shadowOffset: { width: 0, height: 2 },
		elevation: 3,
	},
	backToStartText: {
		color: '#ffffff',
		fontSize: 13,
		fontWeight: '700',
	},
	calculatingChip: {
		position: 'absolute',
		top: 74,
		alignSelf: 'center',
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		backgroundColor: 'rgba(37,99,235,0.92)',
		borderRadius: 999,
		paddingVertical: 6,
		paddingHorizontal: 14,
	},
	calculatingText: {
		color: '#ffffff',
		fontSize: 12,
		fontWeight: '600',
	},
	list: {
		paddingHorizontal: 16,
	},
	note: {
		fontSize: 12,
		lineHeight: 17,
		marginTop: 8,
		marginHorizontal: 4,
	},
	pointBadgeText: {
		color: '#ffffff',
		fontWeight: '700',
		fontSize: 13,
	},
	pointActions: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		paddingVertical: 10,
		paddingHorizontal: 4,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderWidth: 1.5,
		borderRadius: 999,
		paddingVertical: 6,
		paddingHorizontal: 12,
	},
	chipText: {
		fontSize: 13,
		fontWeight: '600',
	},
});
