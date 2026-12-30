import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import { SyncError } from 'repo-depkit-common';
import type { SyncLocalList, SyncRemoteFile } from 'repo-depkit-common';
import { DriveSyncController } from '../helpers/DriveSyncController';
import type { DriveSyncStatus } from '../helpers/DriveSyncController';
import { createDriveSync, getDriveSyncButtonText, getDriveSyncIconName, getDriveSyncStatusText } from '../helpers/DriveSyncHelper';
import type { DriveSyncTexts } from '../helpers/DriveSyncHelper';
import { GoogleDriveLogin } from '../helpers/GoogleDriveLogin';
import { KvSyncConnectionStore, KvSyncMarkStore, KvSyncStateStore } from '../helpers/KvSyncStorage';
import { clearStorage, getStorageEntriesByPrefix, getStorageItem, getStorageKeysByPrefix, replaceStorageItemIfUnchanged, setStorageItem, setStorageItems } from '../helpers/SqliteKeyValueStorage';

// The real SQL against a real SQLite, only with node's driver instead of expo's.
jest.mock('expo-sqlite', () => ({
	openDatabaseAsync: async () => {
		const { DatabaseSync: Database } = jest.requireActual<{ DatabaseSync: typeof DatabaseSync }>('node:sqlite');
		const db = new Database(':memory:');
		return {
			execAsync: async (sql: string) => db.exec(sql),
			getAllAsync: async (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params),
			getFirstAsync: async (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) ?? null,
			runAsync: async (sql: string, ...params: SQLInputValue[]) => ({ changes: Number(db.prepare(sql).run(...params).changes) }),
		};
	},
}));

const CLIENT_ID = '123-abc.apps.googleusercontent.com';

beforeEach(() => clearStorage());

describe('kv storage for the sync', () => {
	it('stores several entries and finds them by prefix, with wildcards taken literally', async () => {
		await setStorageItems([
			['a_1', 'x'],
			['a_2', ''],
			['ab3', 'z'],
		]);
		await setStorageItems([]);
		expect(await getStorageEntriesByPrefix('a_')).toEqual({ a_1: 'x', a_2: '' });
		expect(await getStorageKeysByPrefix('a')).toEqual(expect.arrayContaining(['a_1', 'a_2', 'ab3']));
	});

	it('changes an entry only when it still has the expected value', async () => {
		expect(await replaceStorageItemIfUnchanged('k', 'old', 'new')).toBe(false);
		expect(await replaceStorageItemIfUnchanged('k', null, 'one')).toBe(true);
		expect(await replaceStorageItemIfUnchanged('k', null, 'two')).toBe(false);
		expect(await replaceStorageItemIfUnchanged('k', 'one', 'two')).toBe(true);
		expect(await replaceStorageItemIfUnchanged('k', 'one', null)).toBe(false);
		expect(await getStorageItem('k')).toBe('two');
		expect(await replaceStorageItemIfUnchanged('k', 'two', null)).toBe(true);
		expect(await getStorageItem('k')).toBeNull();
	});
});

describe('KvSyncMarkStore', () => {
	it('keeps a mark that was renewed after the sync read it', async () => {
		const marks = new KvSyncMarkStore('app');
		await marks.markAll([{ list: 'things', id: 'a:1', kind: 'changed', at: 5 }]);
		const read = await marks.load();
		expect(read).toMatchObject([{ list: 'things', id: 'a:1', kind: 'changed', at: 5 }]);
		await marks.markAll([{ list: 'things', id: 'a:1', kind: 'changed', at: 5 }]);
		await marks.clear(read);
		expect(await marks.load()).toHaveLength(1);
		await marks.clear(await marks.load());
		expect(await marks.load()).toEqual([]);
	});

	it('never reads a damaged mark as a deletion', async () => {
		await setStorageItem('app-sync-mark:things:x', '{"kind":"dele');
		expect(await new KvSyncMarkStore('app').load()).toMatchObject([{ id: 'x', kind: 'changed', at: 0 }]);
	});
});

describe('KvSyncStateStore', () => {
	it('does not overwrite a state somebody else wrote', async () => {
		const store = new KvSyncStateStore('app');
		const first = await store.load();
		expect(await store.save('1', first.token)).toBe(true);
		expect(await store.save('2', first.token)).toBe(false);
		expect((await store.load()).text).toBe('1');
	});
});

describe('GoogleDriveLogin', () => {
	function setup(answers: Record<string, unknown>[], type = 'success') {
		const secrets = new Map<string, string>();
		const calls: string[] = [];
		const counter = { value: 0 };
		const login = new GoogleDriveLogin({
			clientId: CLIENT_ID,
			browser: {
				openAuthSessionAsync: async (url, redirect) => ({ type, url: `${redirect}?code=c&state=${new URL(url).searchParams.get('state')}` }),
			},
			secureStore: {
				getItem: async key => secrets.get(key) ?? null,
				setItem: async (key, value) => void secrets.set(key, value),
				deleteItem: async key => void secrets.delete(key),
			},
			createUuid: () => `00000000-0000-4000-8000-${String((counter.value += 1)).padStart(12, '0')}`,
			fetcher: async (_url, init) => {
				calls.push(init?.body ?? '');
				const answer = answers.shift() ?? { error: 'invalid_grant' };
				return { ok: !answer.error, status: answer.error ? 400 : 200, text: async () => JSON.stringify(answer) };
			},
		});
		return { login, secrets, calls };
	}

	it('keeps only the refresh token, renews the access token once for parallel requests and forgets on sign out', async () => {
		const { login, secrets, calls } = setup([
			{ access_token: 'a1', expires_in: 3600, refresh_token: 'r', scope: 'https://www.googleapis.com/auth/drive.appdata' },
			{ access_token: 'a2', expires_in: 3600 },
		]);
		await login.signIn();
		expect([...secrets.values()]).toEqual(['r']);
		expect(await login.getAccessToken()).toBe('a1');
		login.invalidate('a1');
		expect(await Promise.all([login.getAccessToken(), login.getAccessToken()])).toEqual(['a2', 'a2']);
		expect(calls).toHaveLength(2);
		await login.signOut();
		expect(secrets.size).toBe(0);
		await expect(login.getAccessToken()).rejects.toMatchObject({ code: 'login' });
	});

	it('reports a closed window and an ended permission', async () => {
		await expect(setup([], 'cancel').login.signIn()).rejects.toMatchObject({ code: 'closed' });
		const { login, secrets } = setup([]);
		secrets.set('google-drive-sync-refresh-token', 'old');
		await expect(login.getAccessToken()).rejects.toMatchObject({ code: 'login' });
	});
});

describe('DriveSyncController', () => {
	function setup() {
		const files: (SyncRemoteFile & { text: string })[] = [];
		const items = new Map([['x', '{"id":"x"}']]);
		const flags = { canSync: true, signInError: null as SyncError | null, listError: null as SyncError | null, signedOut: 0 };
		const list: SyncLocalList = {
			name: 'things',
			listIds: async () => [...items.keys()],
			read: async id => ({ value: JSON.parse(items.get(id) ?? 'null'), token: items.get(id) }),
			write: async () => true,
			remove: async () => true,
			isValid: () => true,
		};
		const marks = new KvSyncMarkStore('app');
		const controller = new DriveSyncController({
			app: 'app',
			lists: [list],
			marks,
			state: new KvSyncStateStore('app'),
			connection: new KvSyncConnectionStore('app'),
			login: {
				signIn: async () => {
					if (flags.signInError) throw flags.signInError;
				},
				signOut: async () => void (flags.signedOut += 1),
			},
			remote: {
				list: async () => {
					if (flags.listError) throw flags.listError;
					return files.map(({ text: _text, ...file }) => file);
				},
				read: async id => files.find(file => file.id === id)?.text ?? '',
				create: async (name, text) => {
					const file = { id: name, name, createdTime: '2026-01-01', modifiedTime: '2026-01-01' };
					files.push({ ...file, text });
					return file;
				},
				update: async (id, text) => void Object.assign(files.find(file => file.id === id) ?? {}, { text }),
				remove: async () => undefined,
			},
			createStoreId: () => 'store',
			canSync: () => flags.canSync,
			changeDelayMs: 5,
		});
		return { controller, files, flags, items, marks };
	}

	it('does nothing before the user connects, then syncs and remembers it', async () => {
		const { controller, files } = setup();
		await controller.sync();
		expect(files).toHaveLength(0);
		await controller.connect();
		expect(files.map(file => file.name)).toContain('app-sync.json');
		expect(controller.getStatus()).toMatchObject({ isConnected: true, isRunning: false, error: null });
		expect((await new KvSyncConnectionStore('app').load()).isConnected).toBe(true);
	});

	it('syncs soon after a change', async () => {
		const { controller, files, items, marks } = setup();
		await controller.connect();
		items.set('y', '{"id":"y"}');
		await marks.markAll([{ list: 'things', id: 'y', kind: 'changed', at: 1 }]);
		await new Promise(resolve => setTimeout(resolve, 2));
		expect(controller.getStatus().hasPendingChanges).toBe(true);
		await new Promise(resolve => setTimeout(resolve, 80));
		expect(controller.getStatus().hasPendingChanges).toBe(false);
		expect(files.some(file => file.text === '{"id":"y"}')).toBe(true);
		expect(await marks.load()).toEqual([]);
	});

	it('waits while the app is busy', async () => {
		const { controller, files, flags } = setup();
		flags.canSync = false;
		await controller.connect();
		expect(files).toHaveLength(0);
		expect(controller.getStatus()).toMatchObject({ isConnected: true, isRunning: false, error: null });
	});

	it('shows an error, but not when the user closed the window', async () => {
		const { controller, flags } = setup();
		flags.signInError = new SyncError('closed');
		await controller.connect();
		expect(controller.getStatus()).toMatchObject({ isConnected: false, error: null });
		flags.signInError = null;
		flags.listError = new SyncError('offline');
		const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		await controller.connect();
		warn.mockRestore();
		expect(controller.getStatus()).toMatchObject({ isConnected: true, isRunning: false, error: 'offline' });
	});

	it('stops at once when the user disconnects and keeps the files', async () => {
		const { controller, files, flags } = setup();
		await controller.connect();
		const count = files.length;
		const running = controller.sync();
		await controller.disconnect();
		await running;
		expect(flags.signedOut).toBe(1);
		expect(controller.getStatus()).toMatchObject({ isConnected: false, error: null });
		expect(files).toHaveLength(count);
	});
});

describe('DriveSyncHelper', () => {
	const texts = new Proxy({} as DriveSyncTexts, { get: (_target, key) => `${String(key)} {{date}}{{count}}` });
	const status: DriveSyncStatus = { isReady: true, isConnected: true, isRunning: false, lastSyncAt: 1, error: null, skipped: 0, hasPendingChanges: false };
	const text = (change: Partial<DriveSyncStatus>) => getDriveSyncStatusText({ ...status, ...change }, texts, () => 'today').split(' ')[0];

	it('names the state', () => {
		expect(getDriveSyncStatusText(status, texts, () => 'today')).toContain('last today');
		expect(text({ isRunning: true, error: 'offline' })).toBe('running');
		expect(text({ error: 'quota' })).toBe('errorQuota');
		expect(text({ error: 'format' })).toBe('errorOther');
		expect(text({ isConnected: false })).toBe('off');
		expect(text({ skipped: 2 })).toBe('skipped');
		expect(text({ lastSyncAt: null })).toBe('connected');
		expect(getDriveSyncIconName({ ...status, error: 'login' })).toBe('cloud-alert-outline');
	});

	it('says "synced" only when nothing is left to do', () => {
		const button = (change: Partial<DriveSyncStatus>) => getDriveSyncButtonText({ ...status, ...change }, texts).split(' ')[0];
		expect(button({})).toBe('synced');
		expect(button({ isRunning: true })).toBe('running');
		for (const change of [{ hasPendingChanges: true }, { error: 'offline' as const }, { skipped: 1 }, { isConnected: false }, { lastSyncAt: null }]) expect(button(change)).toBe('button');
	});

	it('is off as long as the app has no client id', () => {
		const options = { app: 'app', lists: [], marks: new KvSyncMarkStore('app'), canSync: () => true, browser: { openAuthSessionAsync: jest.fn() }, secureStore: { getItem: jest.fn(), setItem: jest.fn(), deleteItem: jest.fn() }, createUuid: () => 'x' };
		expect(createDriveSync({ ...options, clientId: '' })).toBeNull();
		expect(createDriveSync({ ...options, clientId: CLIENT_ID })).toBeInstanceOf(DriveSyncController);
	});
});
