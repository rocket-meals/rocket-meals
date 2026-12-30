import activity from './activityWithInterpolatedGpsPoints.json';

const mockKv = new Map<string, string>();

jest.mock('../helpers/DevDataSpace', () => ({ DevDataSpace: { key: async (name: string) => `geonexia-${name}` } }));
jest.mock('repo-depkit-common-ui', () => ({
	getStorageItem: async (key: string) => mockKv.get(key) ?? null,
	setStorageItem: async (key: string, value: string) => void mockKv.set(key, value),
	setStorageItems: async (entries: [string, string][]) => entries.forEach(([key, value]) => mockKv.set(key, value)),
	removeStorageItem: async (key: string) => void mockKv.delete(key),
	getStorageKeysByPrefix: async (prefix: string) => [...mockKv.keys()].filter((key) => key.startsWith(prefix)),
	MapStyleKey: { DEFAULT: 'default' },
	createDriveSync: jest.fn(() => null),
	KvSyncMarkStore: class {
		notify = () => undefined;
	},
}));

import { GoogleOAuthHelper } from 'repo-depkit-common';
import { createDriveSync } from 'repo-depkit-common-ui';
import { drawPendingActivitiesOnMap, GEONEXIA_SYNC_LISTS } from '../helpers/DriveSync';
import { setRecordingActive } from '../helpers/RecordingActivityTracker';
import { PendingMapActivities } from '../helpers/SyncedItemStorage';
import { loadPersistedState } from '../store/hexTileSlice';
import { store } from '../store/store';

const [activities] = GEONEXIA_SYNC_LISTS;
const incoming = { ...activity, id: 'from-other-device' };
const tileCount = () => Object.keys(store.getState().hexTiles.records).length;

describe('Geonexia sync', () => {
	it('is set up on iOS with a valid client id and waits for the map', () => {
		const [options] = jest.mocked(createDriveSync).mock.calls[0]!;
		expect(GoogleOAuthHelper.isClientId(options.clientId)).toBe(true);
		expect(options.lists.map((list) => list.name)).toEqual(['activities', 'routes']);
		expect(options.canSync()).toBe(false);
	});

	it('draws an activity from another device on the map, but never during a recording', async () => {
		expect(activities!.isValid(incoming.id, incoming)).toBe(true);
		expect(await activities!.write(incoming.id, incoming, null)).toBe(true);
		await drawPendingActivitiesOnMap();
		expect(tileCount()).toBe(0); // the map is not loaded yet

		store.dispatch(loadPersistedState({ mine: { h3Index: 'mine', lastVisitedAt: 1, lastEnclosedAt: null, visitCount: 1, enclosedCount: 0, avenueCount: 0, level: 2, walkedOn: true } }));
		setRecordingActive(true);
		await drawPendingActivitiesOnMap();
		expect(tileCount()).toBe(1);
		expect(await PendingMapActivities.load()).toEqual([incoming.id]);

		setRecordingActive(false);
		await drawPendingActivitiesOnMap();
		expect(tileCount()).toBeGreaterThan(5);
		expect(store.getState().hexTiles.records.mine?.visitCount).toBe(1);
		expect(store.getState().hexTiles.walkedEdges.length).toBeGreaterThan(0);
		expect(await PendingMapActivities.load()).toEqual([]);
	});
});
