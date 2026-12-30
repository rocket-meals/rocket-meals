import { MathHelper } from 'repo-depkit-common';
import type { SyncMark, SyncMarkStore, SyncStateStore } from 'repo-depkit-common';
import type { DriveSyncConnection, DriveSyncConnectionStore } from './DriveSyncController';
import { getStorageEntriesByPrefix, getStorageItem, replaceStorageItemIfUnchanged, setStorageItem, setStorageItems } from './SqliteKeyValueStorage';

// What the sync between devices has to remember, kept in the same kv storage as the data
// itself. That way a restored backup always brings the matching memory along.

export type KvEntry = readonly [key: string, value: string];

/**
 * Notes about what the user changed or deleted since the last sync, one entry per item.
 * The app writes them together with the data (`entryFor`), the sync removes them again.
 */
export class KvSyncMarkStore implements SyncMarkStore {
	private readonly prefix: string;
	private readonly listeners = new Set<() => void>();

	constructor(app: string) {
		this.prefix = `${app}-sync-mark:`;
	}

	/** The note as storage entry, to be saved in the same statement as the changed item. */
	entryFor({ list, id, kind, at }: Omit<SyncMark, 'token'>): KvEntry {
		// The random part makes every note different, so the sync never removes a newer one.
		return [`${this.prefix}${list}:${id}`, JSON.stringify({ kind, at, nonce: MathHelper.random() })];
	}

	/** Called after every change of the user, to start a sync soon. */
	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	notify(): void {
		this.listeners.forEach(listener => listener());
	}

	/** Notes changes of items that are stored elsewhere (e.g. in the redux store). */
	async markAll(marks: readonly Omit<SyncMark, 'token'>[]): Promise<void> {
		await setStorageItems(marks.map(mark => this.entryFor(mark)));
		this.notify();
	}

	async load(): Promise<SyncMark[]> {
		const entries = await getStorageEntriesByPrefix(this.prefix);
		return Object.entries(entries).flatMap(([key, token]) => {
			const [list = '', ...id] = key.slice(this.prefix.length).split(':');
			const { kind, at } = KvSyncMarkStore.parse(token);
			return [{ list, id: id.join(':'), kind, at, token }];
		});
	}

	/** A damaged note still says that something changed. It never counts as a deletion. */
	private static parse(token: string): Pick<SyncMark, 'kind' | 'at'> {
		try {
			const data = JSON.parse(token) as Partial<SyncMark>;
			return { kind: data.kind === 'deleted' ? 'deleted' : 'changed', at: typeof data.at === 'number' ? data.at : 0 };
		} catch {
			return { kind: 'changed', at: 0 };
		}
	}

	async put(mark: Omit<SyncMark, 'token'>): Promise<SyncMark> {
		const entry = this.entryFor(mark);
		await setStorageItems([entry]);
		return { ...mark, token: entry[1] };
	}

	async clear(marks: readonly SyncMark[]): Promise<void> {
		for (const mark of marks) {
			await replaceStorageItemIfUnchanged(`${this.prefix}${mark.list}:${mark.id}`, mark.token, null); // NOSONAR S9382 - sequential on purpose: expo-sqlite runs all queries over one shared connection anyway
		}
	}
}

/** Last common state of this device and the user's Google Drive. */
export class KvSyncStateStore implements SyncStateStore {
	private readonly key: string;

	constructor(app: string) {
		this.key = `${app}-sync-state.json`;
	}

	async load(): Promise<{ text: string | null; token: string | null }> {
		const text = await getStorageItem(this.key);
		return { text, token: text };
	}

	save(text: string, expected: unknown): Promise<boolean> {
		return replaceStorageItemIfUnchanged(this.key, typeof expected === 'string' ? expected : null, text);
	}
}

/** Whether the user switched the sync on, and when it last ran. */
export class KvSyncConnectionStore implements DriveSyncConnectionStore {
	private readonly key: string;

	constructor(app: string) {
		this.key = `${app}-sync-connection.json`;
	}

	async load(): Promise<DriveSyncConnection> {
		const text = await getStorageItem(this.key);
		try {
			const { isConnected, lastSyncAt } = JSON.parse(text ?? '{}') as Partial<DriveSyncConnection>;
			return { isConnected: isConnected === true, lastSyncAt: typeof lastSyncAt === 'number' ? lastSyncAt : null };
		} catch {
			return { isConnected: false, lastSyncAt: null };
		}
	}

	save(connection: DriveSyncConnection): Promise<void> {
		return setStorageItem(this.key, JSON.stringify(connection));
	}
}
