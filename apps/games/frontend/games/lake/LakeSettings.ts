/**
 * LakeSettings.ts – settings of the lake game (time of day, vehicle, waves, speed) and their
 * persistence in the shared key value storage of repo-depkit-common-ui.
 */
import { getStorageItem, setStorageItem } from 'repo-depkit-common-ui';
import { GamesTranslationKeys } from '../../locales/keys';
import type { IoniconName } from '../registry';
import {
	DEFAULT_LAKE_SETTINGS,
	LAKE_MAX_SPEED_LEVEL,
	LAKE_TIME_OF_DAY_HOURS,
	LAKE_WAVE_STRENGTH,
	type LakeSettingsValue,
	type LakeTimeOfDay,
	type LakeVehicle,
	type LakeWaves,
} from './LakeConstants';

export * from './LakeConstants';

export type LakeOption<T extends string> = { value: T; labelKey: GamesTranslationKeys; icon: IoniconName };

export const LAKE_VEHICLE_OPTIONS: readonly LakeOption<LakeVehicle>[] = [
	{ value: 'swim', labelKey: GamesTranslationKeys.lake_vehicle_swim, icon: 'water-outline' },
	{ value: 'kayak', labelKey: GamesTranslationKeys.lake_vehicle_kayak, icon: 'boat-outline' },
	{ value: 'rowboat', labelKey: GamesTranslationKeys.lake_vehicle_rowboat, icon: 'boat' },
	{ value: 'motorboat', labelKey: GamesTranslationKeys.lake_vehicle_motorboat, icon: 'speedometer-outline' },
];

export const LAKE_TIME_OPTIONS: readonly LakeOption<LakeTimeOfDay>[] = [
	{ value: 'morning', labelKey: GamesTranslationKeys.lake_time_morning, icon: 'partly-sunny-outline' },
	{ value: 'noon', labelKey: GamesTranslationKeys.lake_time_noon, icon: 'sunny-outline' },
	{ value: 'sunset', labelKey: GamesTranslationKeys.lake_time_sunset, icon: 'cloudy-night-outline' },
	{ value: 'night', labelKey: GamesTranslationKeys.lake_time_night, icon: 'moon-outline' },
];

export const LAKE_WAVE_OPTIONS: readonly LakeOption<LakeWaves>[] = [
	{ value: 'calm', labelKey: GamesTranslationKeys.lake_waves_calm, icon: 'remove-outline' },
	{ value: 'normal', labelKey: GamesTranslationKeys.lake_waves_normal, icon: 'reorder-two-outline' },
	{ value: 'storm', labelKey: GamesTranslationKeys.lake_waves_storm, icon: 'thunderstorm-outline' },
];

/** The message the scene understands for a settings change. */
export function toSceneSettingsMessage(settings: LakeSettingsValue) {
	return {
		type: 'settings',
		vehicle: settings.vehicle,
		hour: LAKE_TIME_OF_DAY_HOURS[settings.timeOfDay],
		waves: LAKE_WAVE_STRENGTH[settings.waves],
		speedLevel: settings.speedLevel,
	};
}

export function clampSpeedLevel(level: number): number {
	return Math.max(0, Math.min(LAKE_MAX_SPEED_LEVEL, Math.round(level)));
}

function isOneOf<T extends string>(options: readonly LakeOption<T>[], value: unknown): value is T {
	return options.some((option) => option.value === value);
}

/** Accepts stored values of older versions: unknown fields fall back to the defaults. */
export function sanitizeLakeSettings(raw: unknown): LakeSettingsValue {
	const value = (raw ?? {}) as Partial<Record<keyof LakeSettingsValue, unknown>>;
	return {
		vehicle: isOneOf(LAKE_VEHICLE_OPTIONS, value.vehicle) ? value.vehicle : DEFAULT_LAKE_SETTINGS.vehicle,
		timeOfDay: isOneOf(LAKE_TIME_OPTIONS, value.timeOfDay) ? value.timeOfDay : DEFAULT_LAKE_SETTINGS.timeOfDay,
		waves: isOneOf(LAKE_WAVE_OPTIONS, value.waves) ? value.waves : DEFAULT_LAKE_SETTINGS.waves,
		speedLevel: typeof value.speedLevel === 'number' ? clampSpeedLevel(value.speedLevel) : DEFAULT_LAKE_SETTINGS.speedLevel,
	};
}

const SETTINGS_KEY = 'games-lake-settings.json';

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
