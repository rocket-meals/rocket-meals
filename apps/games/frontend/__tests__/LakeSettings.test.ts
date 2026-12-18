import {
	DEFAULT_LAKE_SETTINGS,
	LAKE_ACTIVITY_OPTIONS,
	isSierraVisible,
	parseSceneMessage,
	sanitizeLakeSettings,
	sceneFragment,
	toSierraScene,
	withShoreRide,
	toSierraChanges,
	toSierraMessages,
} from '../games/lake/LakeSettings';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The storage of repo-depkit-common-ui needs native modules, the tests only cover the pure logic.
jest.mock('repo-depkit-common-ui', () => ({ getStorageItem: jest.fn(), setStorageItem: jest.fn() }));

describe('LakeSettings', () => {
	it('falls back to the defaults for unknown stored values', () => {
		expect(sanitizeLakeSettings(null)).toEqual(DEFAULT_LAKE_SETTINGS);
		expect(sanitizeLakeSettings({ activity: 'submarine', light: 'noon', wind: 7 })).toEqual({ ...DEFAULT_LAKE_SETTINGS, light: 'noon' });
	});

	it('sends every setting through Sierra\'s own controls', () => {
		expect(toSierraMessages({ activity: 'kayak', light: 'morning', wind: 'storm', quality: 'max', shoreRide: true })).toEqual([
			{ channel: 'patch-block', type: 'set', id: 'scene', value: 'kayak' },
			{ channel: 'patch-block', type: 'set', id: 'light', value: 'morning' },
			{ channel: 'patch-block', type: 'set', id: 'wind', value: 120 },
			{ channel: 'games-host', type: 'pilot', enabled: true },
			{ channel: 'games-host', type: 'river', enabled: false },
			{ channel: 'games-host', type: 'endless', enabled: false, light: 'morning', quality: 'max' },
			{ channel: 'patch-block', type: 'visible', visible: true },
		]);
	});

	it('pauses Sierra behind the endless river and hands the river its texts', () => {
		const texts = { brake: 'Bremsen', faster: 'Paddeln', left: 'Links', right: 'Rechts' };
		expect(toSierraChanges({ ...DEFAULT_LAKE_SETTINGS, activity: 'kayak' }, { ...DEFAULT_LAKE_SETTINGS, activity: 'endless' }, texts)).toEqual([
			{ channel: 'games-host', type: 'endless', enabled: true, light: 'dusk', quality: 'sharp', texts },
			{ channel: 'patch-block', type: 'visible', visible: false },
		]);
		expect(toSierraChanges({ ...DEFAULT_LAKE_SETTINGS, activity: 'endless' }, { ...DEFAULT_LAKE_SETTINGS, activity: 'endless', light: 'noon' }, texts)).toEqual([
			{ channel: 'patch-block', type: 'set', id: 'light', value: 'noon' },
			{ channel: 'games-host', type: 'endless', enabled: true, light: 'noon', quality: 'sharp', texts },
		]);
		expect(isSierraVisible(true, { ...DEFAULT_LAKE_SETTINGS, activity: 'endless' })).toBe(false);
		expect(isSierraVisible(true, DEFAULT_LAKE_SETTINGS)).toBe(true);
		expect(isSierraVisible(false, DEFAULT_LAKE_SETTINGS)).toBe(false);
	});

	it('runs the river in Sierra\'s kayak scene', () => {
		expect(toSierraChanges({ ...DEFAULT_LAKE_SETTINGS, activity: 'kayak' }, { ...DEFAULT_LAKE_SETTINGS, activity: 'river' })).toEqual([{ channel: 'games-host', type: 'river', enabled: true }]);
		expect(toSierraChanges(DEFAULT_LAKE_SETTINGS, { ...DEFAULT_LAKE_SETTINGS, activity: 'river' })).toEqual([
			{ channel: 'patch-block', type: 'set', id: 'scene', value: 'kayak' },
			{ channel: 'games-host', type: 'river', enabled: true },
		]);
		expect(withShoreRide({ ...DEFAULT_LAKE_SETTINGS, activity: 'river' }, true).activity).toBe('cruise');
	});

	it('only sends what changed, so a new light keeps the running activity', () => {
		const changes = toSierraChanges(DEFAULT_LAKE_SETTINGS, { ...DEFAULT_LAKE_SETTINGS, light: 'noon' });
		expect(changes).toEqual([
			{ channel: 'patch-block', type: 'set', id: 'light', value: 'noon' },
			{ channel: 'games-host', type: 'endless', enabled: false, light: 'noon', quality: 'sharp' },
		]);
	});

	it('switches the shore ride on and off without restarting the activity', () => {
		expect(toSierraChanges(DEFAULT_LAKE_SETTINGS, { ...DEFAULT_LAKE_SETTINGS, shoreRide: true })).toEqual([{ channel: 'games-host', type: 'pilot', enabled: true }]);
	});

	it('turns to the boat when the shore ride starts in an activity without one', () => {
		expect(withShoreRide({ ...DEFAULT_LAKE_SETTINGS, activity: 'drain' }, true)).toEqual({ ...DEFAULT_LAKE_SETTINGS, activity: 'cruise', shoreRide: true });
		expect(withShoreRide({ ...DEFAULT_LAKE_SETTINGS, activity: 'kayak' }, true).activity).toBe('kayak');
		expect(withShoreRide({ ...DEFAULT_LAKE_SETTINGS, activity: 'drain', shoreRide: true }, false).activity).toBe('drain');
	});

	it('keeps stored graphics and shore ride, and passes the graphics to the scene url', () => {
		expect(sanitizeLakeSettings({ quality: 'max', shoreRide: true })).toEqual({ ...DEFAULT_LAKE_SETTINGS, quality: 'max', shoreRide: true });
		expect(sanitizeLakeSettings({ quality: 'ultra', shoreRide: 'yes' })).toEqual(DEFAULT_LAKE_SETTINGS);
		expect(sceneFragment('sharp')).toBe('#quality=sharp');
	});

	it('reads the graphics quality the scene build expects', () => {
		const build = readFileSync(join(__dirname, '../../scripts/build-sierra.mjs'), 'utf8');
		expect(build).toContain('quality=(smooth|sharp|max)');
	});

	it('accepts only messages of the scene', () => {
		expect(parseSceneMessage('{"channel":"patch-block","type":"ready"}')).toEqual({ channel: 'patch-block', type: 'ready' });
		expect(parseSceneMessage({ channel: 'games-host', type: 'interaction' })).toEqual({ channel: 'games-host', type: 'interaction' });
		expect(parseSceneMessage({ channel: 'other', type: 'ready' })).toBeNull();
		expect(parseSceneMessage('not json')).toBeNull();
	});

	it('only offers activities Sierra knows (patch.json of the Sierra source)', () => {
		const patch = JSON.parse(readFileSync(join(__dirname, '../../sierra-water/patch.json'), 'utf8')) as {
			recipe: { block: { controls: { id: string; options?: { value: string }[] }[] } };
		};
		const scene = patch.recipe.block.controls.find((control) => control.id === 'scene');
		const known = scene?.options?.map((option) => option.value) ?? [];
		LAKE_ACTIVITY_OPTIONS.forEach((option) => expect(known).toContain(toSierraScene(option.value)));
	});
});
