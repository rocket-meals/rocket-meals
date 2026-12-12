jest.mock('../helpers/HexTileStorage', () => ({ loadDevModeFlag: jest.fn(async () => true) }));

import { DevDataSpace } from '../helpers/DevDataSpace';

describe('DevDataSpace', () => {
	it('reads the stored dev mode flag on first use', async () => {
		expect(await DevDataSpace.key('activity-1.json')).toBe('geonexia-dev-activity-1.json');
	});

	it('keeps the real keys unchanged outside of the dev mode', async () => {
		DevDataSpace.setActive(false);
		expect(await DevDataSpace.key('activities-index.json')).toBe('geonexia-activities-index.json');
		expect(await DevDataSpace.key('route-abc.json')).toBe('geonexia-route-abc.json');
	});

	it('switches to the dev keys when the dev mode is turned on', async () => {
		DevDataSpace.setActive(true);
		expect(await DevDataSpace.key('routes-index.json')).toBe('geonexia-dev-routes-index.json');
	});
});
