import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons, Feather, MaterialIcons } from '@expo/vector-icons';
import {
	LicenseInformation,
	getLicensesFromExtra,
	SettingsList,
	SettingsListBoolean,
	SettingsListGroupTitle,
	SettingsListNumberInput,
	SettingsListSelectOption,
	SettingsListMyMapThemeSelection,
	SettingsListSqliteBackup,
	SettingsListCloudKvBackup,
	SettingsListDriveSync,
	buildCloudKvBackupTexts,
	buildDriveSyncTexts,
	SettingsListSqliteStorage,
	useMyScrollViewModal,
	useTheme,
} from 'repo-depkit-common-ui';
import { CommonTranslationKeys, interpolateTranslation } from 'repo-depkit-common';
import Constants from 'expo-constants';
import { useDispatch, useSelector } from 'react-redux';

import { deleteAllActivities, getEffectiveEnclosedHexTiles, loadActivities, saveActivity, SavedActivity } from '../../helpers/ActivityStorage';
import { loadRoutes } from '../../helpers/RouteStorage';
import { DevDataSpace } from '../../helpers/DevDataSpace';
import { ensureDevTestData } from '../../helpers/DemoDataHelper';
import { isAvailable as isH3Available } from '../../helpers/H3Helper';
import {
	computeActivityData,
	findEnclosedCellsFromHexTiles,
	buildFullRouteTileIds,
	H3_RESOLUTION_FALLBACK,
	rebuildMapFromActivities,
	applyRouteBenches,
	hasForestFeature,
	BILLBOARD_PINE_TREE_LARGE,
	BILLBOARD_PINE_TREE_SMALL,
	getSmallTreeAnchorForHexId,
} from '../../helpers/ActivityMapRebuildHelper';
import { loadHexTileFeatureCache, mergeHexTileFeatureCache, HexTileFeatureCache } from '../../helpers/HexTileFeatureStorage';
import { loadPersistedState, setDebugMode, setDevMode, loadWalkedEdgesState, loadWalkedEdgesRedLineState, setBillboardAtAnchor } from '../../store/hexTileSlice';
import { queryTileFeaturesForHexCell } from '../../helpers/TileFeatureHelper';
import { setThemeMode } from '../../store/themeSlice';
import type { ThemeMode } from '../../store/themeSlice';
import { setGpsIntervalSeconds } from '../../store/gpsIntervalSlice';
import SpeechSettingsContent from '../../components/SpeechSettingsModal';
import AdvancedSettingsContent from '../../components/AdvancedSettingsContent';
import { GEONEXIA_BLUE } from '../../components/StartupLoader';
import type { RouteSmoothingLevel } from '../../helpers/RouteSmootherHelper';
import { normalizeCardBackdropMode, type CardBackdropMode } from '../../helpers/PlaceImageHelper';
import { AppDispatch, RootState, store } from '../../store/store';
import { updateDisplaySettings } from '../../store/displaySettingsSlice';
import {
	BillboardAnchorPosition,
	saveDebugModeFlag,
	saveDevModeFlag,
	saveHexTileState,
	saveDevHexTileState,
	loadHexTileState,
	loadDevHexTileState,
	saveWalkedEdges,
	saveDevWalkedEdges,
	loadWalkedEdges,
	loadDevWalkedEdges,
	saveWalkedEdgesRedLine,
	saveDevWalkedEdgesRedLine,
	loadWalkedEdgesRedLine,
	loadDevWalkedEdgesRedLine,
} from '../../helpers/HexTileStorage';
import { getAppIconInsideExpoLocalSaved, getCompanyLogoLocalSaved, getVersionInternalForAppsettingsScreen } from '../../config';
import { loadTTSLog, clearTTSLog, type TTSLogEntry } from '../../helpers/TTSLogStorage';
import useGeonexiaAlert from '../../hooks/useGeonexiaAlert';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import { useRouter } from 'expo-router';
import { GEONEXIA_CLOUD_BACKUP_APP, geonexiaCloudBackupStorage, hasGeonexiaLocalData } from '../../helpers/CloudBackupStorage';
import { geonexiaDriveSync } from '../../helpers/DriveSync';
import { NumberFormatHelper } from '../../helpers/NumberFormatHelper';

type Translate = ReturnType<typeof useTranslation>['translate'];
type AppTheme = ReturnType<typeof useTheme>['theme'];

/** Keeps the iOS scroll indicator at the right edge, see the ScrollView below. */
const SCROLL_INDICATOR_INSETS = { right: 1 };

// One icon colour per group, so every section reads as a unit.
const APPEARANCE_COLOR = GEONEXIA_BLUE;
const RECORDING_COLOR = '#7c3aed';
const AUDIO_COLOR = '#0284c7';
const NOTIFICATION_COLOR = '#16a34a';
const MAP_COLOR = '#0891b2';
const DATA_COLOR = '#475569';
const DANGER_COLOR = '#dc2626';
const BACKUP_COLOR = '#0d9488';
const STORAGE_COLOR = '#6b7280';
const ABOUT_COLOR = GEONEXIA_BLUE;
const DEBUG_COLOR = '#0f766e';
const DEV_COLOR = '#f59e0b';
const CHEVRON_COLOR = '#9ca3af';
const WHITE = '#ffffff';

const OPACITY_STEP = 0.05;
const OPACITY_MIN = 0.0;
const OPACITY_MAX = 1.0;

const LINE_WIDTH_STEP = 0.25;
const LINE_WIDTH_MIN = 0.0;
const LINE_WIDTH_MAX = 3.0;

const GPS_PRESET_SECONDS = new Set([1, 5, 15]);

const GPS_PRESET_OPTIONS: { id: number; label: string; icon: React.ReactNode }[] = [
	{ id: 1, label: '1 s', icon: <MaterialCommunityIcons name="crosshairs-gps" size={22} color={WHITE} /> },
	{ id: 5, label: '5 s', icon: <MaterialCommunityIcons name="timer-outline" size={22} color={WHITE} /> },
	{ id: 15, label: '15 s', icon: <MaterialCommunityIcons name="battery-heart-outline" size={22} color={WHITE} /> },
];

const THEME_LABEL_KEYS: Record<ThemeMode, GeonexiaTranslationKeys> = {
	light: GeonexiaTranslationKeys.settings_theme_light,
	dark: GeonexiaTranslationKeys.settings_theme_dark,
	systematic: GeonexiaTranslationKeys.settings_theme_system,
};

const BACKDROP_LABEL_KEYS: Record<CardBackdropMode, GeonexiaTranslationKeys> = {
	photo: GeonexiaTranslationKeys.settings_card_backdrop_photo,
	map: GeonexiaTranslationKeys.settings_card_backdrop_map,
	drawn: GeonexiaTranslationKeys.settings_card_backdrop_drawn,
};

const ROUTE_SMOOTHING_LABEL_KEYS: Record<RouteSmoothingLevel, GeonexiaTranslationKeys> = {
	off: GeonexiaTranslationKeys.settings_smoothing_off,
	light: GeonexiaTranslationKeys.settings_smoothing_light,
	strong: GeonexiaTranslationKeys.settings_smoothing_strong,
};

function gpsIntervalLabel(seconds: number, translate: Translate): string {
	if (GPS_PRESET_SECONDS.has(seconds)) return `${seconds} s`;
	return `${translate(GeonexiaTranslationKeys.settings_gps_custom)} (${seconds} s)`;
}

function clampStep(value: number, delta: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, Math.round((value + delta) * 100) / 100));
}

function formatPercent(value: number): string {
	return `${Math.round(value * 100)} %`;
}

const chevron = <Ionicons name="chevron-forward" size={20} color={CHEVRON_COLOR} />;

// ─── Hero ─────────────────────────────────────────────────────────────────────

/** Brand card on top of the settings: app icon, name, tagline and version. */
function SettingsHero({ version, translate }: Readonly<{ version: string; translate: Translate }>) {
	const intro = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		Animated.spring(intro, { toValue: 1, friction: 9, tension: 60, useNativeDriver: true }).start();
	}, [intro]);

	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });

	return (
		<Animated.View style={[styles.hero, { opacity: intro, transform: [{ translateY }] }]}>
			<View pointerEvents="none" style={styles.heroDecoration}>
				<MaterialCommunityIcons name="hexagon-outline" size={150} color="rgba(255,255,255,0.10)" style={styles.heroHexLarge} />
				<MaterialCommunityIcons name="hexagon" size={64} color="rgba(255,255,255,0.08)" style={styles.heroHexSmall} />
				<MaterialCommunityIcons name="hexagon-outline" size={40} color="rgba(255,255,255,0.14)" style={styles.heroHexTiny} />
			</View>
			<View style={styles.heroIconFrame}>
				<Image source={getAppIconInsideExpoLocalSaved()} style={styles.heroIcon} resizeMode="cover" />
			</View>
			<View style={styles.heroTextColumn}>
				<Text style={styles.heroTitle} numberOfLines={1}>Geonexia</Text>
				<Text style={styles.heroTagline} numberOfLines={2}>
					{translate(GeonexiaTranslationKeys.app_tagline)}
				</Text>
				<View style={styles.heroVersionPill}>
					<MaterialCommunityIcons name="tag-outline" size={12} color={WHITE} />
					<Text style={styles.heroVersionText}>
						{interpolateTranslation(translate(GeonexiaTranslationKeys.settings_hero_version), { version })}
					</Text>
				</View>
			</View>
		</Animated.View>
	);
}

// ─── Stepper ──────────────────────────────────────────────────────────────────

/** Compact − value + pill, used for the map display values. */
function ValueStepper({
	value,
	canDecrease,
	canIncrease,
	onDecrease,
	onIncrease,
	color,
	theme,
	decreaseLabel,
	increaseLabel,
}: Readonly<{
	value: string;
	canDecrease: boolean;
	canIncrease: boolean;
	onDecrease: () => void;
	onIncrease: () => void;
	color: string;
	theme: AppTheme;
	decreaseLabel: string;
	increaseLabel: string;
}>) {
	return (
		<View style={[styles.stepper, { backgroundColor: theme.screen.background }]}>
			<TouchableOpacity
				style={[styles.stepBtn, !canDecrease && styles.stepBtnDisabled]}
				onPress={onDecrease}
				disabled={!canDecrease}
				activeOpacity={0.6}
				hitSlop={6}
				accessibilityRole="button"
				accessibilityLabel={decreaseLabel}
			>
				<Ionicons name="remove" size={18} color={color} />
			</TouchableOpacity>
			<Text style={[styles.stepValue, { color: theme.screen.text }]} numberOfLines={1}>{value}</Text>
			<TouchableOpacity
				style={[styles.stepBtn, !canIncrease && styles.stepBtnDisabled]}
				onPress={onIncrease}
				disabled={!canIncrease}
				activeOpacity={0.6}
				hitSlop={6}
				accessibilityRole="button"
				accessibilityLabel={increaseLabel}
			>
				<Ionicons name="add" size={18} color={color} />
			</TouchableOpacity>
		</View>
	);
}

// ─── GPS Interval Content ─────────────────────────────────────────────────────

function GpsIntervalContent({
	selectedSeconds,
	onSelect,
	translate,
}: Readonly<{
	selectedSeconds: number;
	onSelect: (seconds: number) => void;
	translate: Translate;
}>) {
	const isPreset = GPS_PRESET_SECONDS.has(selectedSeconds);

	return (
		<>
			<SettingsListSelectOption
				options={GPS_PRESET_OPTIONS}
				selectedOption={isPreset ? selectedSeconds : -1}
				onSelect={(opt) => onSelect(opt.id)}
				iconBgColor={RECORDING_COLOR}
			/>
			<SettingsListNumberInput
				leftIcon={<MaterialCommunityIcons name="pencil-outline" size={22} color={WHITE} />}
				iconBgColor={RECORDING_COLOR}
				label={translate(GeonexiaTranslationKeys.settings_gps_custom)}
				value={isPreset ? undefined : `${selectedSeconds} s`}
				groupPosition="single"
				modalTitle={translate(GeonexiaTranslationKeys.settings_gps_custom_modal_title)}
				placeholder={translate(GeonexiaTranslationKeys.settings_gps_custom_placeholder)}
				saveLabel={translate(CommonTranslationKeys.confirm)}
				initialValue={isPreset ? 1 : selectedSeconds}
				min={0.1}
				allowDecimal
				suffix="s"
				primaryColor={RECORDING_COLOR}
				onSave={onSelect}
			/>
		</>
	);
}

// ─── Reset Confirm Content ────────────────────────────────────────────────────

function ResetConfirmContent({
	onConfirm,
	onCancel,
	theme,
	translate,
}: Readonly<{
	onConfirm: () => void;
	onCancel: () => void;
	theme: AppTheme;
	translate: Translate;
}>) {
	return (
		<View style={styles.resetConfirmContainer}>
			<View style={styles.resetWarningBadge}>
				<MaterialIcons name="warning-amber" size={28} color={DANGER_COLOR} />
			</View>
			<Text style={[styles.resetConfirmText, { color: theme.screen.text }]}>
				{translate(GeonexiaTranslationKeys.settings_reset_message)}
			</Text>
			<TouchableOpacity
				style={[styles.resetConfirmButton, { backgroundColor: DANGER_COLOR }]}
				onPress={onConfirm}
				activeOpacity={0.8}
			>
				<MaterialIcons name="delete-forever" size={18} color={WHITE} />
				<Text style={styles.resetConfirmButtonText}>{translate(GeonexiaTranslationKeys.settings_reset_all)}</Text>
			</TouchableOpacity>
			<TouchableOpacity style={styles.resetCancelButton} onPress={onCancel} activeOpacity={0.8}>
				<Text style={[styles.resetCancelButtonText, { color: theme.screen.text }]}>{translate(CommonTranslationKeys.cancel)}</Text>
			</TouchableOpacity>
		</View>
	);
}

// ─── TTS Log Content ──────────────────────────────────────────────────────────

function TTSLogContent({
	theme,
	onClear,
	translate,
}: Readonly<{
	theme: AppTheme;
	onClear: () => void;
	translate: Translate;
}>) {
	const [entries, setEntries] = useState<TTSLogEntry[]>([]);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		void loadTTSLog().then((log) => {
			setEntries(log.slice().reverse()); // newest first
			setLoading(false);
		});
	}, []);

	const handleClear = useCallback(() => {
		void clearTTSLog();
		setEntries([]);
		onClear();
	}, [onClear]);

	if (loading) {
		return <Text style={{ color: theme.screen.text, padding: 16 }}>{translate(CommonTranslationKeys.loading)}</Text>;
	}

	return (
		<View style={styles.ttsLogContainer}>
			<TouchableOpacity
				style={[styles.resetConfirmButton, { backgroundColor: DANGER_COLOR }]}
				onPress={handleClear}
				activeOpacity={0.8}
			>
				<MaterialIcons name="delete-sweep" size={18} color={WHITE} />
				<Text style={styles.resetConfirmButtonText}>
					{interpolateTranslation(translate(GeonexiaTranslationKeys.settings_tts_log_clear), { count: entries.length })}
				</Text>
			</TouchableOpacity>

			{entries.length === 0 ? (
				<Text style={[styles.ttsLogEmpty, { color: theme.screen.text }]}>
					{translate(GeonexiaTranslationKeys.settings_tts_log_empty)}
				</Text>
			) : (
				entries.map((entry, idx) => {
					const date = new Date(entry.timestamp);
					const timeStr = `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
					return (
						<View
							key={`${entry.timestamp}-${idx}`}
							style={[
								styles.ttsLogEntry,
								{ borderColor: entry.success ? '#16a34a40' : '#dc262640' },
							]}
						>
							<View style={styles.ttsLogHeader}>
								<Text style={[styles.ttsLogSource, { color: entry.success ? '#16a34a' : DANGER_COLOR }]}>
									{entry.success ? '✓' : '✗'} {entry.source}
								</Text>
								<Text style={[styles.ttsLogTime, { color: theme.screen.text }]}>{timeStr}</Text>
							</View>
							<Text style={[styles.ttsLogText, { color: theme.screen.text }]} numberOfLines={3}>
								{entry.text}
							</Text>
							{entry.error ? (
								<Text style={[styles.ttsLogError, { color: DANGER_COLOR }]} numberOfLines={2}>
									{translate(CommonTranslationKeys.error)}: {entry.error}
								</Text>
							) : null}
						</View>
					);
				})
			)}
		</View>
	);
}

// Fire-and-forget: fetch features for enclosed tiles that are not yet in the
// feature cache, then apply forest trees.
async function applyForestBillboardsForUncachedTiles(records: Record<string, any>, hexTileFeatureCache: HexTileFeatureCache, dispatch: AppDispatch) {
	try {
		const tilesWithoutCache = Object.entries(records)
			.filter(([hexId, rec]) =>
				rec.enclosedCount > 0 &&
				!rec.walkedOn &&
				!hexTileFeatureCache[hexId],
			)
			.map(([hexId]) => hexId);
		if (tilesWithoutCache.length === 0) return;
		const newEntries: HexTileFeatureCache = {};
		for (const hexId of tilesWithoutCache) {
			try {
				const features = await queryTileFeaturesForHexCell(hexId); // NOSONAR S9382 - sequential on purpose: each iteration downloads vector tiles over HTTP from the public OpenFreeMap tile server, firing all hex cells in parallel would hammer it
				newEntries[hexId] = features;
				if (hasForestFeature(features)) {
					dispatch(setBillboardAtAnchor({
						h3Index: hexId,
						anchorColor: BillboardAnchorPosition.CENTER,
						billboard: BILLBOARD_PINE_TREE_LARGE,
					}));
					// Also place the small tree at a MIDDLE ring position,
					// matching the full checkAndApplyForest behaviour.
					dispatch(setBillboardAtAnchor({
						h3Index: hexId,
						anchorColor: getSmallTreeAnchorForHexId(hexId),
						billboard: BILLBOARD_PINE_TREE_SMALL,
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

/**
 * Enclosed hex tiles of an activity: the stored ones, or (when none are
 * stored) derived from the recorded route.
 */
function resolveEnclosedTiles(activity: SavedActivity): string[] {
	const stored: string[] = activity.computed?.enclosedHexTiles ?? getEffectiveEnclosedHexTiles(activity);
	if (stored.length > 0 || !activity.hexTilesOrdered?.length) return stored;
	const h3Res = activity.h3Resolution ?? H3_RESOLUTION_FALLBACK;
	return findEnclosedCellsFromHexTiles(
		buildFullRouteTileIds(activity.hexTilesOrdered, activity.routePoints, h3Res),
		h3Res,
	);
}

/**
 * Migrate a single saved activity so it has up-to-date `computed` enclosed-tile
 * data, deriving it from the recorded route when missing, and persist the
 * activity if anything changed. Mutates `activity` in place (matching the
 * existing migration behaviour) and saves it via `saveActivity`.
 */
async function migrateActivityEnclosedTiles(activity: SavedActivity): Promise<void> {
	const enclosedTiles = resolveEnclosedTiles(activity);
	const existing = activity.computed;
	const needsTiles = !!existing && (
		!Array.isArray(existing.enclosedHexTiles) ||
		(existing.enclosedHexTiles.length === 0 && enclosedTiles.length > 0)
	);
	if (existing && !needsTiles) return;
	activity.computed = existing
		? { ...existing, enclosedHexTiles: enclosedTiles }
		: computeActivityData(activity, enclosedTiles);
	activity.enclosedTileCount ??= enclosedTiles.length;
	try {
		await saveActivity(activity);
	} catch (err) {
		console.warn('[Rebuild] Failed to save migrated activity:', activity.id, err);
	}
}

// ─── Settings Screen ──────────────────────────────────────────────────────────

export default function SettingsScreen() {
	const router = useRouter();
	const [notifications, setNotifications] = useState(true);
	const [showDeveloper, setShowDeveloper] = useState(false);
	const { theme } = useTheme();
	const { translate, language } = useTranslation();
	const cloudBackupTexts = useMemo(() => buildCloudKvBackupTexts(translate), [translate]);
	const driveSyncTexts = useMemo(() => buildDriveSyncTexts(translate), [translate]);
	const dispatch = useDispatch<AppDispatch>();
	const selectedTheme = useSelector((state: RootState) => state.theme.selectedMode);
	const selectedGpsInterval = useSelector((state: RootState) => state.gpsInterval.intervalSeconds);
	const speechEnabled = useSelector((state: RootState) => state.speechSettings.enabled);
	const isDebugMode = useSelector((state: RootState) => state.hexTiles.isDebugMode);
	const isDevMode = useSelector((state: RootState) => state.hexTiles.isDevMode);
	const hexTextureOpacity = useSelector((state: RootState) => state.displaySettings.hexTextureOpacity);
	const hexTextureAdaptionOpacity = useSelector((state: RootState) => state.displaySettings.hexTextureAdaptionOpacity);
	const hexObjectOpacity = useSelector((state: RootState) => state.displaySettings.hexObjectOpacity);
	const selectedMapTheme = useSelector((state: RootState) => state.displaySettings.mapTheme);
	const cardBackdropMode = normalizeCardBackdropMode(useSelector((state: RootState) => state.displaySettings.cardBackdropMode));
	const hexLineOpacity = useSelector((state: RootState) => state.displaySettings.hexLineOpacity);
	const hexLineWidth = useSelector((state: RootState) => state.displaySettings.hexLineWidth);
	const routeSmoothingLevel = useSelector((state: RootState) => state.displaySettings.routeSmoothingLevel);
	const { show: showModal, close: closeModal } = useMyScrollViewModal();
	const { show: showResetModal, close: closeResetModal } = useMyScrollViewModal();
	const { show: showGpsModal, close: closeGpsModal } = useMyScrollViewModal();
	const { show: showSpeechModal } = useMyScrollViewModal();
	const { show: showTTSLogModal, close: closeTTSLogModal } = useMyScrollViewModal();
	const { show: showAdvancedModal } = useMyScrollViewModal();
	const { show: showLicensesModal } = useMyScrollViewModal();
	const { show: showBackdropModal, close: closeBackdropModal } = useMyScrollViewModal();
	const { showAlert } = useGeonexiaAlert();

	// Version straight from the JS bundle (config.ts), NOT from
	// Constants.expoConfig: the latter reflects the natively embedded manifest,
	// so OTA updates (which only bump the patch version) would never show up
	// and users could not verify they are running the latest update.
	const appVersion = getVersionInternalForAppsettingsScreen();
	const licenses = getLicensesFromExtra(Constants.expoConfig?.extra);

	const onLabel = translate(GeonexiaTranslationKeys.settings_on);
	const offLabel = translate(GeonexiaTranslationKeys.settings_off);
	const decreaseLabel = translate(GeonexiaTranslationKeys.settings_decrease);
	const increaseLabel = translate(GeonexiaTranslationKeys.settings_increase);

	const themeOptions = useMemo(
		() => [
			{ id: 'light' as ThemeMode, label: translate(THEME_LABEL_KEYS.light), icon: <MaterialCommunityIcons name="white-balance-sunny" size={22} color={WHITE} /> },
			{ id: 'dark' as ThemeMode, label: translate(THEME_LABEL_KEYS.dark), icon: <MaterialCommunityIcons name="moon-waning-crescent" size={22} color={WHITE} /> },
			{ id: 'systematic' as ThemeMode, label: translate(THEME_LABEL_KEYS.systematic), icon: <MaterialCommunityIcons name="theme-light-dark" size={22} color={WHITE} /> },
		],
		[translate],
	);

	const handleOpenThemeSelection = useCallback(() => {
		showModal({
			title: translate(GeonexiaTranslationKeys.settings_theme),
			children: (
				<SettingsListSelectOption
					options={themeOptions}
					selectedOption={selectedTheme}
					onSelect={(option) => {
						dispatch(setThemeMode(option.id));
						closeModal();
					}}
					iconBgColor={APPEARANCE_COLOR}
				/>
			),
		});
	}, [showModal, closeModal, dispatch, selectedTheme, themeOptions, translate]);

	const backdropOptions = useMemo(
		() => [
			{ id: 'photo' as CardBackdropMode, label: translate(GeonexiaTranslationKeys.settings_card_backdrop_photo), icon: <MaterialCommunityIcons name="image-filter-hdr" size={22} color={WHITE} /> },
			{ id: 'map' as CardBackdropMode, label: translate(GeonexiaTranslationKeys.settings_card_backdrop_map), icon: <MaterialCommunityIcons name="map-outline" size={22} color={WHITE} /> },
			{ id: 'drawn' as CardBackdropMode, label: translate(GeonexiaTranslationKeys.settings_card_backdrop_drawn), icon: <MaterialCommunityIcons name="hexagon-multiple-outline" size={22} color={WHITE} /> },
		],
		[translate],
	);

	const handleOpenBackdropSelection = useCallback(() => {
		showBackdropModal({
			title: translate(GeonexiaTranslationKeys.settings_card_backdrop),
			children: (
				<View>
					<SettingsListSelectOption
						options={backdropOptions}
						selectedOption={cardBackdropMode}
						onSelect={(option) => {
							dispatch(updateDisplaySettings({ cardBackdropMode: option.id }));
							closeBackdropModal();
						}}
						iconBgColor={MAP_COLOR}
					/>
					<Text style={[styles.backdropHint, { color: theme.screen.placeholder }]}>{translate(GeonexiaTranslationKeys.settings_card_backdrop_hint)}</Text>
				</View>
			),
		});
	}, [showBackdropModal, closeBackdropModal, dispatch, cardBackdropMode, backdropOptions, translate, theme.screen.placeholder]);

	const handleOpenGpsIntervalSelection = useCallback(() => {
		showGpsModal({
			title: translate(GeonexiaTranslationKeys.settings_gps_interval),
			children: (
				<GpsIntervalContent
					selectedSeconds={selectedGpsInterval}
					translate={translate}
					onSelect={(seconds) => {
						dispatch(setGpsIntervalSeconds(seconds));
						closeGpsModal();
					}}
				/>
			),
		});
	}, [showGpsModal, closeGpsModal, dispatch, selectedGpsInterval, translate]);

	const handleResetAllData = useCallback(() => {
		showResetModal({
			title: translate(GeonexiaTranslationKeys.settings_reset_all),
			children: (
				<ResetConfirmContent
					onConfirm={() => {
						// Disconnected first: the copy in the user's Google Drive stays untouched.
						void (async () => {
							await geonexiaDriveSync?.disconnect().catch((err) => console.warn('[Settings] Failed to end the sync:', err));
							await deleteAllActivities();
						})();
						dispatch(loadPersistedState({}));
						dispatch(loadWalkedEdgesState([]));
						dispatch(loadWalkedEdgesRedLineState([]));
						void saveWalkedEdges([]);
						void saveWalkedEdgesRedLine([]);
						closeResetModal();
					}}
					onCancel={closeResetModal}
					theme={theme}
					translate={translate}
				/>
			),
		});
	}, [showResetModal, closeResetModal, dispatch, theme, translate]);

	const handleToggleDebugMode = useCallback(() => {
		const next = !isDebugMode;
		dispatch(setDebugMode(next));
		void saveDebugModeFlag(next);
	}, [dispatch, isDebugMode]);

	const handleOpenSpeechSettings = useCallback(() => {
		showSpeechModal({
			title: translate(GeonexiaTranslationKeys.settings_speech),
			children: <SpeechSettingsContent />,
		});
	}, [showSpeechModal, translate]);

	const handleOpenTTSLog = useCallback(() => {
		showTTSLogModal({
			title: translate(GeonexiaTranslationKeys.settings_tts_log),
			children: <TTSLogContent theme={theme} onClear={closeTTSLogModal} translate={translate} />,
		});
	}, [showTTSLogModal, closeTTSLogModal, theme, translate]);

	const handleOpenLicenses = useCallback(() => {
		showLicensesModal({
			title: translate(GeonexiaTranslationKeys.settings_open_source),
			children: <LicenseInformation packages={licenses} linkColor={ABOUT_COLOR} />,
		});
	}, [showLicensesModal, translate]);

	const handleOpenAdvancedSettings = useCallback(() => {
		showAdvancedModal({
			title: translate(GeonexiaTranslationKeys.settings_advanced),
			children: <AdvancedSettingsContent />,
		});
	}, [showAdvancedModal, translate]);

	const handleToggleDevMode = useCallback(async () => {
		const { records: currentRecords, isDevMode: currentIsDevMode, walkedEdges: currentEdges, walkedEdgesRedLine: currentEdgesRedLine } = store.getState().hexTiles;
		if (currentIsDevMode) {
			void saveDevHexTileState(currentRecords);
			void saveDevWalkedEdges(currentEdges);
			void saveDevWalkedEdgesRedLine(currentEdgesRedLine);
			const [prodRecords, prodEdges, prodEdgesRedLine] = await Promise.all([loadHexTileState(), loadWalkedEdges(), loadWalkedEdgesRedLine()]);
			DevDataSpace.setActive(false);
			void saveDevModeFlag(false);
			dispatch(setDevMode({ isDevMode: false, records: prodRecords, walkedEdges: prodEdges, walkedEdgesRedLine: prodEdgesRedLine }));
		} else {
			void saveHexTileState(currentRecords);
			void saveWalkedEdges(currentEdges);
			void saveWalkedEdgesRedLine(currentEdgesRedLine);
			DevDataSpace.setActive(true);
			void saveDevModeFlag(true);
			// The dev mode has its own activities and routes. Fill them with test
			// data on first use and build the dev map from those activities.
			if (await ensureDevTestData()) {
				const devActivities = (await loadActivities()).sort((a, b) => a.startedAt - b.startedAt);
				const hexTileFeatureCache = await loadHexTileFeatureCache();
				const rebuilt = rebuildMapFromActivities(devActivities, hexTileFeatureCache, store.getState().playerInformation.homeHexTile);
				applyRouteBenches(rebuilt.records, devActivities, await loadRoutes());
				void saveDevHexTileState(rebuilt.records);
				void saveDevWalkedEdges(rebuilt.walkedEdges);
				void saveDevWalkedEdgesRedLine(rebuilt.walkedEdgesRedLine);
				dispatch(setDevMode({ isDevMode: true, records: rebuilt.records, walkedEdges: rebuilt.walkedEdges, walkedEdgesRedLine: rebuilt.walkedEdgesRedLine }));
				return;
			}
			const [devRecords, devEdges, devEdgesRedLine] = await Promise.all([loadDevHexTileState(), loadDevWalkedEdges(), loadDevWalkedEdgesRedLine()]);
			dispatch(setDevMode({ isDevMode: true, records: devRecords, walkedEdges: devEdges, walkedEdgesRedLine: devEdgesRedLine }));
		}
	}, [dispatch]);

	const stepOpacity = useCallback(
		(key: 'hexTextureOpacity' | 'hexTextureAdaptionOpacity' | 'hexObjectOpacity' | 'hexLineOpacity', current: number, direction: 1 | -1) => {
			dispatch(updateDisplaySettings({ [key]: clampStep(current, direction * OPACITY_STEP, OPACITY_MIN, OPACITY_MAX) }));
		},
		[dispatch],
	);

	const stepLineWidth = useCallback(
		(direction: 1 | -1) => {
			dispatch(updateDisplaySettings({ hexLineWidth: clampStep(hexLineWidth, direction * LINE_WIDTH_STEP, LINE_WIDTH_MIN, LINE_WIDTH_MAX) }));
		},
		[dispatch, hexLineWidth],
	);

	/** Loads all activities, or explains in an alert why that is not possible (null then). */
	const loadActivitiesForMaintenance = useCallback(async (): Promise<SavedActivity[] | null> => {
		if (!isH3Available()) {
			showAlert(translate(GeonexiaTranslationKeys.settings_not_available_title), translate(GeonexiaTranslationKeys.settings_h3_unavailable_message));
			return null;
		}
		const allActivities = await loadActivities();
		if (allActivities.length === 0) {
			showAlert(translate(GeonexiaTranslationKeys.settings_no_activities_title), translate(GeonexiaTranslationKeys.settings_no_activities_message));
			return null;
		}
		return allActivities;
	}, [showAlert, translate]);

	const handleRecalculateAllComputedValues = useCallback(() => {
		showAlert(
			translate(GeonexiaTranslationKeys.settings_recalculate_title),
			translate(GeonexiaTranslationKeys.settings_recalculate_message),
			[
				{ text: translate(CommonTranslationKeys.cancel), style: 'cancel' },
				{
					text: translate(GeonexiaTranslationKeys.settings_recalculate_confirm),
					onPress: async () => {
						const allActivities = await loadActivitiesForMaintenance();
						if (!allActivities) return;
						const progress = { updatedCount: 0 };
						for (const activity of allActivities) {
							const newComputed = computeActivityData(activity, resolveEnclosedTiles(activity));
							try {
								await saveActivity({ ...activity, computed: newComputed }); // NOSONAR S9382 - sequential on purpose: saveActivity/deleteActivity read-modify-write the shared activities index key, parallel calls would lose index updates
								progress.updatedCount += 1;
							} catch (err) {
								console.warn('[Recalculate] Failed to save activity:', activity.id, err);
							}
						}
						showAlert(
							translate(GeonexiaTranslationKeys.settings_done_title),
							interpolateTranslation(translate(GeonexiaTranslationKeys.settings_recalculate_done), { count: progress.updatedCount }),
						);
					},
				},
			],
		);
	}, [showAlert, translate, loadActivitiesForMaintenance]);

	const handleRebuildWorld = useCallback(() => {
		showAlert(
			translate(GeonexiaTranslationKeys.settings_rebuild_world),
			translate(GeonexiaTranslationKeys.settings_rebuild_message),
			[
				{ text: translate(CommonTranslationKeys.cancel), style: 'cancel' },
				{
					text: translate(GeonexiaTranslationKeys.settings_rebuild_confirm),
					style: 'destructive',
					onPress: async () => {
						const allActivities = await loadActivitiesForMaintenance();
						if (!allActivities) return;

						for (const activity of allActivities) {
							await migrateActivityEnclosedTiles(activity); // NOSONAR S9382 - sequential on purpose: saveActivity/deleteActivity read-modify-write the shared activities index key, parallel calls would lose index updates (migrateActivityEnclosedTiles calls saveActivity)
						}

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

						showAlert(
							translate(GeonexiaTranslationKeys.settings_rebuild_done_title),
							interpolateTranslation(translate(GeonexiaTranslationKeys.settings_rebuild_done_message), { count: allActivities.length }),
						);
					},
				},
			],
		);
	}, [dispatch, showAlert, translate, loadActivitiesForMaintenance]);

	const opacityRows: {
		key: 'hexTextureOpacity' | 'hexTextureAdaptionOpacity' | 'hexObjectOpacity' | 'hexLineOpacity';
		value: number;
		label: GeonexiaTranslationKeys;
		icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
	}[] = [
		{ key: 'hexTextureOpacity', value: hexTextureOpacity, label: GeonexiaTranslationKeys.settings_hex_texture, icon: 'image-filter-hdr' },
		{ key: 'hexTextureAdaptionOpacity', value: hexTextureAdaptionOpacity, label: GeonexiaTranslationKeys.settings_hex_texture_adaption, icon: 'image-multiple-outline' },
		{ key: 'hexObjectOpacity', value: hexObjectOpacity, label: GeonexiaTranslationKeys.settings_hex_objects, icon: 'cube-outline' },
		{ key: 'hexLineOpacity', value: hexLineOpacity, label: GeonexiaTranslationKeys.settings_hex_line_opacity, icon: 'hexagon-slice-1' },
	];

	return (
		<View style={[styles.container, { backgroundColor: theme.screen.background }]}>
			{/* scrollIndicatorInsets right 1: iOS otherwise draws the vertical scroll
			    indicator further and further left the longer the list gets, so it ran
			    through the middle of the settings (react-native issue 28085). */}
			<ScrollView contentContainerStyle={styles.listContent} scrollIndicatorInsets={SCROLL_INDICATOR_INSETS}>
				<SettingsHero version={appVersion} translate={translate} />

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_appearance)} />
				<SettingsList
					iconBgColor={APPEARANCE_COLOR}
					leftIcon={<MaterialCommunityIcons name="theme-light-dark" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_theme)}
					value={translate(THEME_LABEL_KEYS[selectedTheme])}
					rightIcon={chevron}
					handleFunction={handleOpenThemeSelection}
					titleNumberOfLines={1}
					groupPosition="single"
				/>

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_recording)} />
				<SettingsList
					iconBgColor={RECORDING_COLOR}
					leftIcon={<MaterialCommunityIcons name="crosshairs-gps" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_gps_interval)}
					value={gpsIntervalLabel(selectedGpsInterval, translate)}
					rightIcon={chevron}
					handleFunction={handleOpenGpsIntervalSelection}
					titleNumberOfLines={1}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={RECORDING_COLOR}
					leftIcon={<MaterialIcons name="tune" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_advanced)}
					value={translate(ROUTE_SMOOTHING_LABEL_KEYS[routeSmoothingLevel])}
					rightIcon={chevron}
					handleFunction={handleOpenAdvancedSettings}
					titleNumberOfLines={1}
					groupPosition="bottom"
				/>

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_audio)} />
				<SettingsList
					iconBgColor={AUDIO_COLOR}
					leftIcon={<MaterialCommunityIcons name="account-voice" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_speech)}
					value={speechEnabled ? onLabel : offLabel}
					rightIcon={chevron}
					handleFunction={handleOpenSpeechSettings}
					titleNumberOfLines={1}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={AUDIO_COLOR}
					leftIcon={<MaterialIcons name="record-voice-over" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.voice_lines_title)}
					rightIcon={chevron}
					handleFunction={() => router.push('/settings/voice-lines')}
					titleNumberOfLines={1}
					groupPosition="middle"
				/>
				<SettingsList
					iconBgColor={AUDIO_COLOR}
					leftIcon={<MaterialIcons name="article" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_tts_log)}
					rightIcon={chevron}
					handleFunction={handleOpenTTSLog}
					titleNumberOfLines={1}
					groupPosition="bottom"
				/>

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_notifications)} />
				<SettingsListBoolean
					iconBgColor={NOTIFICATION_COLOR}
					leftIcon={<Ionicons name="notifications-outline" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_push_notifications)}
					isEnabled={notifications}
					onToggle={() => setNotifications((prev) => !prev)}
					valueActive={onLabel}
					valueInactive={offLabel}
					groupPosition="single"
				/>

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_map)} />
				<SettingsListMyMapThemeSelection
					selectedMapStyleKey={selectedMapTheme}
					onMapStyleKeyChange={(key) => dispatch(updateDisplaySettings({ mapTheme: key }))}
					accentColor={MAP_COLOR}
					iconBgColor={MAP_COLOR}
					leftIcon={<MaterialCommunityIcons name="map-outline" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_map_style)}
					modalTitle={translate(GeonexiaTranslationKeys.settings_map_style)}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={MAP_COLOR}
					leftIcon={<MaterialCommunityIcons name="image-filter-hdr" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_card_backdrop)}
					value={translate(BACKDROP_LABEL_KEYS[cardBackdropMode])}
					rightIcon={chevron}
					handleFunction={handleOpenBackdropSelection}
					titleNumberOfLines={1}
					groupPosition="bottom"
				/>

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_hex_display)} />
				{opacityRows.map((row, index) => (
					<SettingsList
						key={row.key}
						iconBgColor={MAP_COLOR}
						leftIcon={<MaterialCommunityIcons name={row.icon} size={22} color={WHITE} />}
						label={translate(row.label)}
						titleNumberOfLines={1}
						rightElement={
							<ValueStepper
								value={formatPercent(row.value)}
								canDecrease={row.value > OPACITY_MIN}
								canIncrease={row.value < OPACITY_MAX}
								onDecrease={() => stepOpacity(row.key, row.value, -1)}
								onIncrease={() => stepOpacity(row.key, row.value, 1)}
								color={MAP_COLOR}
								theme={theme}
								decreaseLabel={decreaseLabel}
								increaseLabel={increaseLabel}
							/>
						}
						groupPosition={index === 0 ? 'top' : 'middle'}
					/>
				))}
				<SettingsList
					iconBgColor={MAP_COLOR}
					leftIcon={<MaterialCommunityIcons name="hexagon-slice-3" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_hex_line_width)}
					titleNumberOfLines={1}
					rightElement={
						<ValueStepper
							value={`${NumberFormatHelper.formatDecimal(hexLineWidth, 2)}×`}
							canDecrease={hexLineWidth > LINE_WIDTH_MIN}
							canIncrease={hexLineWidth < LINE_WIDTH_MAX}
							onDecrease={() => stepLineWidth(-1)}
							onIncrease={() => stepLineWidth(1)}
							color={MAP_COLOR}
							theme={theme}
							decreaseLabel={decreaseLabel}
							increaseLabel={increaseLabel}
						/>
					}
					groupPosition="bottom"
				/>
				<Text style={[styles.groupFootnote, { color: theme.screen.placeholder }]}>
					{translate(GeonexiaTranslationKeys.settings_hex_display_hint)}
				</Text>

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_backup)} />
				{geonexiaCloudBackupStorage ? (
					<SettingsListCloudKvBackup
						storage={geonexiaCloudBackupStorage}
						app={GEONEXIA_CLOUD_BACKUP_APP}
						hasLocalData={hasGeonexiaLocalData}
						texts={cloudBackupTexts}
						iconBgColor={BACKUP_COLOR}
						iconColor={WHITE}
						textColor={theme.screen.text}
						groupPosition="top"
					/>
				) : null}
				{geonexiaDriveSync ? (
					<SettingsListDriveSync
						sync={geonexiaDriveSync}
						texts={driveSyncTexts}
						accentColor={BACKUP_COLOR}
						iconBgColor={BACKUP_COLOR}
						iconColor={WHITE}
						textColor={theme.screen.text}
						formatDate={(date) => date.toLocaleString(language)}
						groupPosition={geonexiaCloudBackupStorage ? 'middle' : 'top'}
					/>
				) : null}
				<SettingsListSqliteBackup
					appName="geonexia"
					groupPositionExport={geonexiaCloudBackupStorage || geonexiaDriveSync ? 'middle' : 'top'}
					iconBgColor={BACKUP_COLOR}
					iconColor={WHITE}
					textColor={theme.screen.text}
				/>

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_data)} />
				<SettingsList
					iconBgColor={DATA_COLOR}
					leftIcon={<MaterialIcons name="calculate" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_recalculate)}
					rightIcon={chevron}
					handleFunction={handleRecalculateAllComputedValues}
					titleNumberOfLines={1}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={DATA_COLOR}
					leftIcon={<MaterialIcons name="refresh" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_rebuild_world)}
					rightIcon={chevron}
					handleFunction={handleRebuildWorld}
					titleNumberOfLines={1}
					groupPosition="middle"
				/>
				<SettingsList
					iconBgColor={DANGER_COLOR}
					leftIcon={<MaterialIcons name="delete-forever" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_reset_all)}
					titleColor={DANGER_COLOR}
					rightIcon={chevron}
					handleFunction={handleResetAllData}
					titleNumberOfLines={1}
					groupPosition="bottom"
				/>

				{/* Database internals only help when debugging, so they stay out of the way otherwise. */}
				{isDebugMode && (
					<>
						<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_storage)} />
						<SettingsListSqliteStorage
							iconBgColor={STORAGE_COLOR}
							iconColor={WHITE}
							textColor={theme.screen.text}
						/>
					</>
				)}

				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_about)} />
				<SettingsList
					iconBgColor={ABOUT_COLOR}
					leftIcon={<Feather name="info" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_app_version)}
					value={appVersion}
					titleNumberOfLines={1}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={ABOUT_COLOR}
					leftIcon={<Feather name="code" size={22} color={WHITE} />}
					label={translate(GeonexiaTranslationKeys.settings_open_source)}
					value={interpolateTranslation(translate(GeonexiaTranslationKeys.settings_licenses_count), { count: licenses.length })}
					rightIcon={chevron}
					handleFunction={handleOpenLicenses}
					titleNumberOfLines={1}
					groupPosition="bottom"
				/>

				{/* ── Company Logo (tap reveals the developer options) ── */}
				<TouchableOpacity
					style={styles.companyLogoContainer}
					onPress={() => setShowDeveloper((prev) => !prev)}
					activeOpacity={0.7}
				>
					<Image
						source={getCompanyLogoLocalSaved()}
						style={[styles.companyLogo, { tintColor: theme.screen.text }]}
						resizeMode="contain"
					/>
				</TouchableOpacity>

				{/* ── Developer (hidden by default, revealed by logo tap) ── */}
				{showDeveloper && (
					<>
						<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_group_developer)} />
						<SettingsListBoolean
							iconBgColor={DEBUG_COLOR}
							leftIcon={<MaterialIcons name="bug-report" size={22} color={WHITE} />}
							label={translate(GeonexiaTranslationKeys.settings_debug_mode)}
							isEnabled={isDebugMode}
							onToggle={handleToggleDebugMode}
							valueActive={onLabel}
							valueInactive={offLabel}
							groupPosition="top"
						/>
						<SettingsListBoolean
							iconBgColor={DEV_COLOR}
							leftIcon={<Ionicons name="flask-outline" size={22} color={WHITE} />}
							label={translate(GeonexiaTranslationKeys.settings_dev_mode)}
							isEnabled={isDevMode}
							onToggle={handleToggleDevMode}
							valueActive={translate(GeonexiaTranslationKeys.settings_dev_tiles_active)}
							valueInactive={translate(GeonexiaTranslationKeys.settings_production_tiles)}
							groupPosition="bottom"
						/>
					</>
				)}
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	backdropHint: {
		fontSize: 13,
		lineHeight: 18,
		paddingHorizontal: 16,
		paddingTop: 10,
		paddingBottom: 6,
	},
	container: {
		flex: 1,
	},
	listContent: {
		paddingTop: 16,
		paddingBottom: 32,
		paddingHorizontal: 16,
	},
	hero: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 16,
		padding: 18,
		borderRadius: 20,
		backgroundColor: GEONEXIA_BLUE,
		overflow: 'hidden',
		marginBottom: 4,
	},
	heroDecoration: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
	},
	heroHexLarge: {
		position: 'absolute',
		right: -40,
		top: -36,
	},
	heroHexSmall: {
		position: 'absolute',
		right: 70,
		bottom: -26,
	},
	heroHexTiny: {
		position: 'absolute',
		right: 18,
		bottom: 12,
	},
	heroIconFrame: {
		width: 68,
		height: 68,
		borderRadius: 18,
		padding: 3,
		backgroundColor: 'rgba(255,255,255,0.25)',
	},
	heroIcon: {
		width: '100%',
		height: '100%',
		borderRadius: 15,
	},
	heroTextColumn: {
		flex: 1,
		minWidth: 0,
		gap: 4,
	},
	heroTitle: {
		color: WHITE,
		fontSize: 22,
		fontWeight: '800',
		letterSpacing: 0.2,
	},
	heroTagline: {
		color: 'rgba(255,255,255,0.88)',
		fontSize: 14,
		lineHeight: 19,
	},
	heroVersionPill: {
		flexDirection: 'row',
		alignItems: 'center',
		alignSelf: 'flex-start',
		gap: 4,
		marginTop: 4,
		paddingHorizontal: 9,
		paddingVertical: 3,
		borderRadius: 999,
		backgroundColor: 'rgba(255,255,255,0.2)',
	},
	heroVersionText: {
		color: WHITE,
		fontSize: 12,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	groupFootnote: {
		fontSize: 12,
		lineHeight: 17,
		paddingHorizontal: 16,
		paddingTop: 6,
	},
	resetConfirmContainer: {
		paddingTop: 8,
		gap: 4,
	},
	resetWarningBadge: {
		alignSelf: 'center',
		width: 56,
		height: 56,
		borderRadius: 28,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: '#dc26261f',
		marginBottom: 8,
	},
	resetConfirmText: {
		fontSize: 15,
		lineHeight: 22,
		marginBottom: 12,
		textAlign: 'center',
	},
	resetConfirmButton: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 12,
		borderRadius: 12,
		gap: 8,
	},
	resetConfirmButtonText: {
		color: WHITE,
		fontSize: 15,
		fontWeight: '600',
	},
	resetCancelButton: {
		alignItems: 'center',
		paddingVertical: 12,
		borderRadius: 12,
	},
	resetCancelButtonText: {
		fontSize: 15,
		fontWeight: '500',
	},
	companyLogoContainer: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 24,
		marginTop: 8,
	},
	companyLogo: {
		width: 150,
		height: 60,
		opacity: 0.45,
	},
	stepper: {
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: 999,
		paddingHorizontal: 2,
	},
	stepBtn: {
		width: 32,
		height: 32,
		alignItems: 'center',
		justifyContent: 'center',
	},
	stepBtnDisabled: {
		opacity: 0.3,
	},
	stepValue: {
		minWidth: 50,
		textAlign: 'center',
		fontSize: 14,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	ttsLogContainer: {
		paddingTop: 8,
		gap: 8,
	},
	ttsLogEmpty: {
		fontSize: 14,
		textAlign: 'center',
		paddingVertical: 24,
		opacity: 0.5,
	},
	ttsLogEntry: {
		borderWidth: 1,
		borderRadius: 8,
		padding: 10,
		gap: 4,
	},
	ttsLogHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	ttsLogSource: {
		fontSize: 13,
		fontWeight: '600',
	},
	ttsLogTime: {
		fontSize: 11,
		opacity: 0.6,
	},
	ttsLogText: {
		fontSize: 13,
		lineHeight: 18,
	},
	ttsLogError: {
		fontSize: 12,
		fontStyle: 'italic',
	},
});
