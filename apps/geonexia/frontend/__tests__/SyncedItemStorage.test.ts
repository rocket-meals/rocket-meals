import type { SyncRecord } from 'repo-depkit-common';

const mockKv = new Map<string, string>();
const mockFlags = { failReads: false, devMode: false };

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../config', () => ({ GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID: '123-abc.apps.googleusercontent.com' }));
jest.mock('../helpers/DevDataSpace', () => ({ DevDataSpace: { key: async (name: string) => (mockFlags.devMode ? 'geonexia-dev-' : 'geonexia-') + name } }));
jest.mock('repo-depkit-common-ui', () => ({
	getStorageItem: async (key: string) => {
		if (mockFlags.failReads) throw new Error('locked');
		return mockKv.get(key) ?? null;
	},
	setStorageItem: async (key: string, value: string) => void mockKv.set(key, value),
	setStorageItems: async (entries: [string, string][]) => entries.forEach(([key, value]) => mockKv.set(key, value)),
	removeStorageItem: async (key: string) => void mockKv.delete(key),
	getStorageKeysByPrefix: async (prefix: string) => [...mockKv.keys()].filter((key) => key.startsWith(prefix)),
	KvSyncMarkStore: class {
		entryFor = ({ list, id, kind }: { list: string; id: string; kind: string }) => [`mark:${list}:${id}`, kind];
		notify = () => undefined;
	},
}));

import { PendingMapActivities, SyncedItemStorage } from '../helpers/SyncedItemStorage';

type Item = { id: string; n: number };
const storage = new SyncedItemStorage<Item>('routes', 'route');
const list = storage.toSyncList({ rules: {}, isValid: (value: SyncRecord) => typeof value.n === 'number', onNewItem: async (id) => [await PendingMapActivities.entryWith(id)] });
const index = () => JSON.parse(mockKv.get('geonexia-routes-index.json') ?? 'null') as string[] | null;

beforeEach(() => {
	mockKv.clear();
	Object.assign(mockFlags, { failReads: false, devMode: false });
});

describe('SyncedItemStorage', () => {
	it('keeps every item when many are saved at the same time', async () => {
		await Promise.all([1, 2, 3, 4].map((n) => storage.save({ id: `i${n}`, n })));
		expect(index()).toEqual(['i1', 'i2', 'i3', 'i4']);
		expect(mockKv.get('mark:routes:i1')).toBe('changed');
	});

	it('does not lose the index when it cannot be read or is damaged', async () => {
		await storage.save({ id: 'a', n: 1 });
		mockFlags.failReads = true;
		await expect(storage.save({ id: 'b', n: 1 })).rejects.toThrow('locked');
		mockFlags.failReads = false;
		expect(index()).toEqual(['a']);
		mockKv.set('geonexia-routes-index.json', '["a');
		await storage.save({ id: 'b', n: 1 });
		expect(index()).toEqual(['a', 'b']);
	});

	it('tells the other devices only about what the user deleted', async () => {
		for (const id of ['a', 'b', 'c']) await storage.save({ id, n: 1 });
		await storage.delete('a');
		expect(mockKv.get('mark:routes:a')).toBe('deleted');
		await storage.deleteAll({ onAllDevices: false });
		expect(index()).toEqual([]);
		expect(mockKv.get('mark:routes:b')).toBe('changed');
	});

	it('keeps the dev mode out of the sync', async () => {
		mockFlags.devMode = true;
		await storage.save({ id: 'a', n: 1 });
		expect([...mockKv.keys()].some((key) => key.startsWith('mark:'))).toBe(false);
		expect(await list.listIds()).toEqual([]);
	});

	it('lets the sync write only over the version it has read', async () => {
		await storage.save({ id: 'a', n: 1 });
		const read = await list.read('a');
		await storage.save({ id: 'a', n: 2 });
		expect(await list.write('a', { id: 'a', n: 9 }, read?.token)).toBe(false);
		expect(await list.remove('a', read?.token)).toBe(false);
		expect(await list.write('a', { id: 'a', n: 9 }, null)).toBe(false);
		expect(await list.write('a', { id: 'a', n: 9 }, (await list.read('a'))?.token)).toBe(true);
		expect((await list.read('a'))?.value).toEqual({ id: 'a', n: 9 });
		expect(await list.remove('a', (await list.read('a'))?.token)).toBe(true);
		expect(await list.listIds()).toEqual([]);
	});

	it('remembers new items for the map until they are drawn', async () => {
		await list.write('x', { id: 'x', n: 1 }, null);
		await list.write('y', { id: 'y', n: 1 }, null);
		expect(await PendingMapActivities.load()).toEqual(['x', 'y']);
		await PendingMapActivities.done(['x']);
		expect(await PendingMapActivities.load()).toEqual(['y']);
	});

	it('treats a listed item without data as missing and damaged data as damaged', async () => {
		mockKv.set('geonexia-routes-index.json', '["gone","bad"]');
		mockKv.set('geonexia-route-bad.json', '{"id":');
		expect(await list.listIds()).toEqual(['bad']);
		expect(await list.read('bad')).toEqual({ value: null, token: '{"id":' });
		expect(await list.write('gone', { id: 'gone', n: 1 }, null)).toBe(true);
	});
});
