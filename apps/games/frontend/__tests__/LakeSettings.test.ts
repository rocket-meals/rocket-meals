import { DEFAULT_LAKE_SETTINGS, LAKE_MAX_SPEED_LEVEL, LAKE_VEHICLE_SPEEDS } from '../games/lake/LakeConstants';
import { LAKE_SCENE_HTML } from '../games/lake/LakeSceneHtml';
import { clampSpeedLevel, sanitizeLakeSettings, toSceneSettingsMessage } from '../games/lake/LakeSettings';

// The storage of repo-depkit-common-ui needs native modules, the tests only cover the pure logic.
jest.mock('repo-depkit-common-ui', () => ({ getStorageItem: jest.fn(), setStorageItem: jest.fn() }));

describe('LakeSettings', () => {
	it('falls back to the defaults for unknown stored values', () => {
		expect(sanitizeLakeSettings(null)).toEqual(DEFAULT_LAKE_SETTINGS);
		expect(sanitizeLakeSettings({ vehicle: 'submarine', timeOfDay: 'noon', waves: 7, speedLevel: 99 })).toEqual({
			...DEFAULT_LAKE_SETTINGS,
			timeOfDay: 'noon',
			speedLevel: LAKE_MAX_SPEED_LEVEL,
		});
	});

	it('clamps the speed level', () => {
		expect(clampSpeedLevel(-2)).toBe(0);
		expect(clampSpeedLevel(1.4)).toBe(1);
		expect(clampSpeedLevel(10)).toBe(LAKE_MAX_SPEED_LEVEL);
	});

	it('has a speed for every level of every vehicle, starting with standing still', () => {
		Object.values(LAKE_VEHICLE_SPEEDS).forEach((speeds) => {
			expect(speeds).toHaveLength(LAKE_MAX_SPEED_LEVEL + 1);
			expect(speeds[0]).toBe(0);
		});
	});

	it('translates the settings into a scene message', () => {
		expect(toSceneSettingsMessage({ vehicle: 'swim', timeOfDay: 'night', waves: 'storm', speedLevel: 2 })).toEqual({
			type: 'settings',
			vehicle: 'swim',
			hour: 23,
			waves: 2.2,
			speedLevel: 2,
		});
	});

	it('builds a self contained scene page', () => {
		expect(LAKE_SCENE_HTML).toContain('window.lakeReceive');
		expect(LAKE_SCENE_HTML).not.toMatch(/https?:\/\//);
	});
});
