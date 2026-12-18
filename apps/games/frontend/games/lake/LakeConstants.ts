/**
 * LakeConstants.ts – values the lake scene and the screen share. Free of React Native imports,
 * so the scene HTML and the tests can use them directly.
 */
export type LakeVehicle = 'swim' | 'kayak' | 'rowboat' | 'motorboat';
export type LakeTimeOfDay = 'morning' | 'noon' | 'sunset' | 'night';
export type LakeWaves = 'calm' | 'normal' | 'storm';

export type LakeSettingsValue = {
	vehicle: LakeVehicle;
	timeOfDay: LakeTimeOfDay;
	waves: LakeWaves;
	/** Index into {@link LAKE_VEHICLE_SPEEDS}, 0 means standing still. */
	speedLevel: number;
};

export const DEFAULT_LAKE_SETTINGS: LakeSettingsValue = { vehicle: 'kayak', timeOfDay: 'sunset', waves: 'normal', speedLevel: 1 };

/** Speed in metres per second for every speed level of a vehicle. */
export const LAKE_VEHICLE_SPEEDS: Record<LakeVehicle, readonly number[]> = {
	swim: [0, 0.6, 1.1, 1.8],
	kayak: [0, 1.5, 2.8, 4],
	rowboat: [0, 1.2, 2.2, 3.2],
	motorboat: [0, 4, 9, 16],
};

export const LAKE_MAX_SPEED_LEVEL = 3;

/** Radians per dragged pixel: horizontal steers the heading, vertical tilts the camera. */
export const LAKE_LOOK_SENSITIVITY = { steer: 0.006, tilt: 0.004 } as const;

/** Lowest and highest camera tilt in radians, swimming looks from the eyes, boats from behind. */
export const LAKE_PITCH_LIMITS = { swim: [-0.55, 0.7], boat: [0.02, 0.9] } as const;

export const LAKE_TIME_OF_DAY_HOURS: Record<LakeTimeOfDay, number> = {
	morning: 7.3,
	noon: 13,
	sunset: 17.7,
	night: 23,
};

export const LAKE_WAVE_STRENGTH: Record<LakeWaves, number> = {
	calm: 0.35,
	normal: 1,
	storm: 2.2,
};

