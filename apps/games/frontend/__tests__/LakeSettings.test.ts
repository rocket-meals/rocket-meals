import {
	DEFAULT_LAKE_SETTINGS,
	LAKE_ACTIVITY_OPTIONS,
	parseSceneMessage,
	sanitizeLakeSettings,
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
		expect(toSierraMessages({ activity: 'kayak', light: 'morning', wind: 'storm' })).toEqual([
			{ channel: 'patch-block', type: 'set', id: 'scene', value: 'kayak' },
			{ channel: 'patch-block', type: 'set', id: 'light', value: 'morning' },
			{ channel: 'patch-block', type: 'set', id: 'wind', value: 120 },
		]);
	});

	it('only sends what changed, so a new light keeps the running activity', () => {
		const changes = toSierraChanges(DEFAULT_LAKE_SETTINGS, { ...DEFAULT_LAKE_SETTINGS, light: 'noon' });
		expect(changes).toEqual([{ channel: 'patch-block', type: 'set', id: 'light', value: 'noon' }]);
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
		LAKE_ACTIVITY_OPTIONS.forEach((option) => expect(known).toContain(option.value));
	});
});
