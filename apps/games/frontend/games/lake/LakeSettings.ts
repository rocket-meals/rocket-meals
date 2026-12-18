/**
 * LakeSettings.ts – settings of the lake game, how they reach the scene, and their persistence in
 * the shared key value storage of repo-depkit-common-ui.
 *
 * The scene is "Sierra Water" (MIT / CC BY 4.0, @rehan, https://patch.gg/rehan/sierra-water), built
 * into one HTML file by `apps/games/scripts/build-sierra.mjs`. The app embeds it like the Patch page
 * does and speaks Sierra's own embedding protocol (`patch-block.js` in the Sierra source): `hello`,
 * then `set` for the controls `scene`, `light` and `wind`, `trigger` for `reset` and `visible` to
 * pause. The build adds a small bridge on the `games-host` channel: touches are reported to the app,
 * and the app fades Sierra's own controls together with its buttons. The app's addon
 * (`apps/games/scripts/sierra-addon/lake-addon.js`) adds the shore ride (`pilot`) and the map (`map`).
 */
import { getStorageItem, setStorageItem } from 'repo-depkit-common-ui';
import { GamesTranslationKeys } from '../../locales/keys';
import type { IoniconName } from '../registry';

/**
 * Sierra's activities (`scene` control), plus two of the app's addon: `river`, Sierra's whitewater run
 * for the kayak, and `endless`, the addon's own endless river with drops (Sierra pauses meanwhile).
 */
export type LakeActivity = 'cove' | 'cruise' | 'kayak' | 'river' | 'endless' | 'lake' | 'inlet' | 'drain' | 'race';
export type SierraScene = Exclude<LakeActivity, 'river' | 'endless'>;

/** The scene Sierra shows for an activity: the river run is the kayak scene, behind the endless river Sierra waits in it. */
export const toSierraScene = (activity: LakeActivity): SierraScene => (activity === 'river' || activity === 'endless' ? 'kayak' : activity);
/** Sierra's light (`light` control). */
export type LakeLight = 'morning' | 'noon' | 'dusk';
export type LakeWind = 'calm' | 'normal' | 'storm';
/**
 * Graphics quality, read by the scene when it loads (`#quality=` in its url, see build-sierra.mjs).
 * smooth: Sierra's own choice (on phones the light renderer with few pixels), sharp: the light
 * renderer with twice the pixels, max: the full renderer.
 */
export type LakeQuality = 'smooth' | 'sharp' | 'max';

export type LakeSettingsValue = {
	activity: LakeActivity;
	light: LakeLight;
	wind: LakeWind;
	quality: LakeQuality;
	/** Autopilot: the boat or kayak goes round the lake along the shore. */
	shoreRide: boolean;
};

export const DEFAULT_LAKE_SETTINGS: LakeSettingsValue = { activity: 'cruise', light: 'dusk', wind: 'normal', quality: 'sharp', shoreRide: false };

/** The activities the shore ride works in, the others have no boat on the lake. */
export const SHORE_RIDE_ACTIVITIES: readonly LakeActivity[] = ['cruise', 'kayak'];

/** Wind in percent, Sierra accepts 0 to 150. */
export const LAKE_WIND_PERCENT: Record<LakeWind, number> = { calm: 15, normal: 50, storm: 120 };

export type LakeOption<T extends string> = { value: T; labelKey: GamesTranslationKeys; icon: IoniconName };

export const LAKE_ACTIVITY_OPTIONS: readonly LakeOption<LakeActivity>[] = [
	{ value: 'cruise', labelKey: GamesTranslationKeys.lake_activity_cruise, icon: 'boat' },
	{ value: 'kayak', labelKey: GamesTranslationKeys.lake_activity_kayak, icon: 'boat-outline' },
	{ value: 'river', labelKey: GamesTranslationKeys.lake_activity_river, icon: 'trending-down-outline' },
	{ value: 'endless', labelKey: GamesTranslationKeys.lake_activity_endless, icon: 'infinite-outline' },
	{ value: 'cove', labelKey: GamesTranslationKeys.lake_activity_cove, icon: 'leaf-outline' },
	{ value: 'lake', labelKey: GamesTranslationKeys.lake_activity_lake, icon: 'water-outline' },
	{ value: 'inlet', labelKey: GamesTranslationKeys.lake_activity_inlet, icon: 'git-merge-outline' },
	{ value: 'drain', labelKey: GamesTranslationKeys.lake_activity_drain, icon: 'funnel-outline' },
	{ value: 'race', labelKey: GamesTranslationKeys.lake_activity_race, icon: 'flag-outline' },
];

export const LAKE_LIGHT_OPTIONS: readonly LakeOption<LakeLight>[] = [
	{ value: 'morning', labelKey: GamesTranslationKeys.lake_time_morning, icon: 'partly-sunny-outline' },
	{ value: 'noon', labelKey: GamesTranslationKeys.lake_time_noon, icon: 'sunny-outline' },
	{ value: 'dusk', labelKey: GamesTranslationKeys.lake_time_sunset, icon: 'cloudy-night-outline' },
];

export const LAKE_WIND_OPTIONS: readonly LakeOption<LakeWind>[] = [
	{ value: 'calm', labelKey: GamesTranslationKeys.lake_wind_calm, icon: 'remove-outline' },
	{ value: 'normal', labelKey: GamesTranslationKeys.lake_wind_normal, icon: 'reorder-two-outline' },
	{ value: 'storm', labelKey: GamesTranslationKeys.lake_wind_storm, icon: 'thunderstorm-outline' },
];

export const LAKE_QUALITY_OPTIONS: readonly LakeOption<LakeQuality>[] = [
	{ value: 'smooth', labelKey: GamesTranslationKeys.lake_quality_smooth, icon: 'speedometer-outline' },
	{ value: 'sharp', labelKey: GamesTranslationKeys.lake_quality_sharp, icon: 'eye-outline' },
	{ value: 'max', labelKey: GamesTranslationKeys.lake_quality_max, icon: 'diamond-outline' },
];

/** The fragment of the scene url that carries the graphics quality. */
export const sceneFragment = (quality: LakeQuality): string => `#quality=${quality}`;

/**
 * Turning the shore ride on outside the boat activities switches to the boat, so the switch
 * always shows an effect.
 */
export function withShoreRide(settings: LakeSettingsValue, shoreRide: boolean): LakeSettingsValue {
	const activity = shoreRide && !SHORE_RIDE_ACTIVITIES.includes(settings.activity) ? 'cruise' : settings.activity;
	return { ...settings, shoreRide, activity };
}

export const SIERRA_CHANNEL = 'patch-block';
export const GAMES_HOST_CHANNEL = 'games-host';

export type SceneMessage = { channel: string; type: string; [field: string]: unknown };

export const sierraHello = (): SceneMessage => ({ channel: SIERRA_CHANNEL, type: 'hello' });
export const sierraRestart = (): SceneMessage => ({ channel: SIERRA_CHANNEL, type: 'trigger', id: 'reset' });
export const sierraVisible = (visible: boolean): SceneMessage => ({ channel: SIERRA_CHANNEL, type: 'visible', visible });
export const hostUi = (visible: boolean): SceneMessage => ({ channel: GAMES_HOST_CHANNEL, type: 'ui', visible });
/** Top safe area inset in px, Sierra's sound button moves below the app's buttons. */
export const hostLayout = (top: number): SceneMessage => ({ channel: GAMES_HOST_CHANNEL, type: 'layout', top });
export const hostPilot = (enabled: boolean): SceneMessage => ({ channel: GAMES_HOST_CHANNEL, type: 'pilot', enabled });
export const hostRiver = (enabled: boolean): SceneMessage => ({ channel: GAMES_HOST_CHANNEL, type: 'river', enabled });
/** The app's screen is shown or not, pauses the endless river. */
export const hostFocus = (visible: boolean): SceneMessage => ({ channel: GAMES_HOST_CHANNEL, type: 'focus', visible });

/** Texts of the endless river's helm, translated by the app. */
export type EndlessTexts = { brake: string; faster: string; left: string; right: string };

/** Sierra draws only while the screen is shown and the endless river does not cover it. */
export const isSierraVisible = (focused: boolean, settings: LakeSettingsValue): boolean => focused && settings.activity !== 'endless';

/** Texts of the map, translated by the app. */
export type LakeMapTexts = { title: string; drivable: string; route: string; you: string; close: string };
export const hostMap = (visible: boolean, texts?: LakeMapTexts): SceneMessage => ({ channel: GAMES_HOST_CHANNEL, type: 'map', visible, texts });

/** The `set` messages for every setting, in the order Sierra should apply them. */
export function toSierraMessages(settings: LakeSettingsValue, texts?: EndlessTexts): SceneMessage[] {
	const endless = settings.activity === 'endless';
	return [
		{ channel: SIERRA_CHANNEL, type: 'set', id: 'scene', value: toSierraScene(settings.activity) },
		{ channel: SIERRA_CHANNEL, type: 'set', id: 'light', value: settings.light },
		{ channel: SIERRA_CHANNEL, type: 'set', id: 'wind', value: LAKE_WIND_PERCENT[settings.wind] },
		hostPilot(settings.shoreRide),
		hostRiver(settings.activity === 'river'),
		{ channel: GAMES_HOST_CHANNEL, type: 'endless', enabled: endless, light: settings.light, quality: settings.quality, ...(endless && texts ? { texts } : {}) },
		sierraVisible(!endless),
	];
}

/** Only the messages for settings that changed, so a light change does not restart the activity. */
export function toSierraChanges(previous: LakeSettingsValue, next: LakeSettingsValue, texts?: EndlessTexts): SceneMessage[] {
	const before = toSierraMessages(previous, texts).map((message) => JSON.stringify(message));
	return toSierraMessages(next, texts).filter((message, index) => JSON.stringify(message) !== before[index]);
}

function safeParse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/** A message from the scene, or null for anything else (other frames, browser extensions, ...). */
export function parseSceneMessage(data: unknown): SceneMessage | null {
	const value = typeof data === 'string' ? safeParse(data) : data;
	if (!value || typeof value !== 'object') return null;
	const message = value as Partial<SceneMessage>;
	if (message.channel !== SIERRA_CHANNEL && message.channel !== GAMES_HOST_CHANNEL) return null;
	return typeof message.type === 'string' ? (message as SceneMessage) : null;
}

function isOneOf<T extends string>(options: readonly LakeOption<T>[], value: unknown): value is T {
	return options.some((option) => option.value === value);
}

/** Accepts stored values of older versions: unknown fields fall back to the defaults. */
export function sanitizeLakeSettings(raw: unknown): LakeSettingsValue {
	const value = (raw ?? {}) as Partial<Record<keyof LakeSettingsValue, unknown>>;
	return {
		activity: isOneOf(LAKE_ACTIVITY_OPTIONS, value.activity) ? value.activity : DEFAULT_LAKE_SETTINGS.activity,
		light: isOneOf(LAKE_LIGHT_OPTIONS, value.light) ? value.light : DEFAULT_LAKE_SETTINGS.light,
		wind: isOneOf(LAKE_WIND_OPTIONS, value.wind) ? value.wind : DEFAULT_LAKE_SETTINGS.wind,
		quality: isOneOf(LAKE_QUALITY_OPTIONS, value.quality) ? value.quality : DEFAULT_LAKE_SETTINGS.quality,
		shoreRide: typeof value.shoreRide === 'boolean' ? value.shoreRide : DEFAULT_LAKE_SETTINGS.shoreRide,
	};
}

/** New key: the settings of the first version (own scene with vehicles and waves) do not fit Sierra. */
const SETTINGS_KEY = 'games-lake-sierra-settings.json';

export async function loadLakeSettings(): Promise<LakeSettingsValue> {
	try {
		const raw = await getStorageItem(SETTINGS_KEY);
		return raw === null ? DEFAULT_LAKE_SETTINGS : sanitizeLakeSettings(JSON.parse(raw));
	} catch (error) {
		console.warn('[LakeSettings] Failed to read settings', error);
		return DEFAULT_LAKE_SETTINGS;
	}
}

export async function saveLakeSettings(settings: LakeSettingsValue): Promise<void> {
	try {
		await setStorageItem(SETTINGS_KEY, JSON.stringify(settings));
	} catch (error) {
		console.warn('[LakeSettings] Failed to save settings', error);
	}
}
