import { Platform } from 'react-native';
import type { SyncLocalList, SyncMergeRules, SyncRecord } from 'repo-depkit-common';
import { getStorageItem, getStorageKeysByPrefix, KvSyncMarkStore, removeStorageItem, setStorageItem, setStorageItems } from 'repo-depkit-common-ui';
import type { KvEntry } from 'repo-depkit-common-ui';
import { GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID } from '../config';
import { DevDataSpace } from './DevDataSpace';

/** iOS only: Android needs its own OAuth client and another way to sign in. */
export function isDriveSyncAvailable(): boolean {
	return Platform.OS === 'ios' && GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID !== '';
}

/** Notes which activities and routes the user changed since the last sync. */
export const geonexiaSyncMarks = new KvSyncMarkStore('geonexia');

/** Key prefix of the real data. The sync never touches the dev mode's data space. */
const REAL_SPACE_PREFIX = 'geonexia-';

/**
 * Storage of activities or routes: one key per item, plus an index key listing which ids
 * exist. Everything that changes the index runs one after the other, otherwise two parallel
 * saves (or a save and the sync) would each write an index without the other's item.
 */
export class SyncedItemStorage<T extends { id: string }> {
	private static queue: Promise<unknown> = Promise.resolve();

	constructor(
		/** Name of the list in the sync and in the index key: `<listName>-index.json`. */
		private readonly listName: 'activities' | 'routes',
		/** Item keys are `<itemName>-<id>.json`. */
		private readonly itemName: 'activity' | 'route'
	) {}

	private static runExclusive<Result>(task: () => Promise<Result>): Promise<Result> {
		const result = SyncedItemStorage.queue.then(task);
		SyncedItemStorage.queue = result.catch(() => undefined);
		return result;
	}

	private itemKey(id: string, prefix: string): string {
		return `${prefix}${this.itemName}-${id}.json`;
	}

	private indexKey(prefix: string): string {
		return `${prefix}${this.listName}-index.json`;
	}

	private static getPrefix(): Promise<string> {
		return DevDataSpace.key('');
	}

	/** Throws when the storage cannot be read, so a broken read never leads to an empty index. */
	private async readIds(prefix: string): Promise<string[]> {
		const raw = await getStorageItem(this.indexKey(prefix));
		if (raw === null) return [];
		try {
			const ids: unknown = JSON.parse(raw);
			if (Array.isArray(ids)) return ids.filter((id): id is string => typeof id === 'string');
		} catch {
			// damaged, see below
		}
		return this.findIds(prefix);
	}

	/** Ids of all stored items, straight from their keys. */
	private async findIds(prefix: string): Promise<string[]> {
		const start = `${prefix}${this.itemName}-`;
		return (await getStorageKeysByPrefix(start)).map((key) => key.slice(start.length, -'.json'.length));
	}

	async getIds(): Promise<string[]> {
		try {
			return await this.readIds(await SyncedItemStorage.getPrefix());
		} catch {
			return [];
		}
	}

	async readRaw(id: string): Promise<string | null> {
		return getStorageItem(this.itemKey(id, await SyncedItemStorage.getPrefix()));
	}

	private mark(prefix: string, id: string, kind: 'changed' | 'deleted'): KvEntry[] {
		return prefix === REAL_SPACE_PREFIX && isDriveSyncAvailable() ? [geonexiaSyncMarks.entryFor({ list: this.listName, id, kind, at: Date.now() })] : [];
	}

	/** Item, index and the note for the sync are written in one step. */
	private async write(prefix: string, id: string, text: string, extra: readonly KvEntry[]): Promise<void> {
		const ids = await this.readIds(prefix);
		const index: KvEntry[] = ids.includes(id) ? [] : [[this.indexKey(prefix), JSON.stringify([...ids, id])]];
		await setStorageItems([[this.itemKey(id, prefix), text], ...index, ...extra]);
	}

	/** Index first: if the app is closed in between, only an unused key is left over. */
	private async removeItems(prefix: string, removed: readonly string[], extra: readonly KvEntry[]): Promise<void> {
		const ids = await this.readIds(prefix);
		await setStorageItems([[this.indexKey(prefix), JSON.stringify(ids.filter((id) => !removed.includes(id)))], ...extra]);
		for (const id of removed) {
			await removeStorageItem(this.itemKey(id, prefix)); // NOSONAR S9382 - sequential on purpose: expo-sqlite runs all queries over one shared connection anyway
		}
	}

	async save(item: T): Promise<void> {
		// Turned into text right away: screens keep changing their object while this waits.
		const text = JSON.stringify(item);
		await SyncedItemStorage.runExclusive(async () => {
			const prefix = await SyncedItemStorage.getPrefix();
			await this.write(prefix, item.id, text, this.mark(prefix, item.id, 'changed'));
		});
		geonexiaSyncMarks.notify();
	}

	/** The user deletes an item. The sync deletes it on the other devices too. */
	async delete(id: string): Promise<void> {
		await SyncedItemStorage.runExclusive(async () => {
			const prefix = await SyncedItemStorage.getPrefix();
			await this.removeItems(prefix, [id], this.mark(prefix, id, 'deleted'));
		});
		geonexiaSyncMarks.notify();
	}

	/** `onAllDevices` false empties only this device, the sync will not hear about it. */
	async deleteAll({ onAllDevices }: { onAllDevices: boolean }): Promise<void> {
		await SyncedItemStorage.runExclusive(async () => {
			const prefix = await SyncedItemStorage.getPrefix();
			const ids = await this.readIds(prefix);
			await this.removeItems(prefix, ids, onAllDevices ? ids.flatMap((id) => this.mark(prefix, id, 'deleted')) : []);
		});
		geonexiaSyncMarks.notify();
	}

	/**
	 * The real items as the sync sees them. The stored text itself tells whether an item was
	 * changed since reading. `onNewItem` returns what to store together with an item that
	 * came from another device.
	 */
	toSyncList({ rules, isValid, onNewItem }: { rules: SyncMergeRules; isValid: (value: SyncRecord) => boolean; onNewItem?: (id: string) => Promise<KvEntry[]> }): SyncLocalList {
		const prefix = REAL_SPACE_PREFIX;
		const readCurrent = async (id: string): Promise<string | null> => ((await this.readIds(prefix)).includes(id) ? getStorageItem(this.itemKey(id, prefix)) : null);
		return {
			name: this.listName,
			rules,
			listIds: () =>
				SyncedItemStorage.runExclusive(async () => {
					const stored = new Set(await this.findIds(prefix));
					return (await this.readIds(prefix)).filter((id) => stored.has(id));
				}),
			read: async (id) => {
				const text = await SyncedItemStorage.runExclusive(() => readCurrent(id));
				return text === null ? null : { value: SyncedItemStorage.parse(text), token: text };
			},
			write: (id, value, expected) =>
				SyncedItemStorage.runExclusive(async () => {
					if ((await readCurrent(id)) !== expected) return false;
					await this.write(prefix, id, JSON.stringify(value), expected === null && onNewItem ? await onNewItem(id) : []);
					return true;
				}),
			remove: (id, expected) =>
				SyncedItemStorage.runExclusive(async () => {
					if ((await readCurrent(id)) !== expected) return false;
					await this.removeItems(prefix, [id], []);
					return true;
				}),
			isValid: (id, value) => value.id === id && isValid(value),
		};
	}

	private static parse(text: string): SyncRecord | null {
		try {
			const value: unknown = JSON.parse(text);
			return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as SyncRecord) : null;
		} catch {
			return null;
		}
	}
}

/** Activities from other devices that are not drawn on the hex map yet. Survives a restart. */
export class PendingMapActivities {
	private static readonly key = 'geonexia-sync-map-pending.json';

	static async load(): Promise<string[]> {
		try {
			const ids: unknown = JSON.parse((await getStorageItem(PendingMapActivities.key)) ?? '[]');
			return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
		} catch {
			return [];
		}
	}

	/** Entry that adds an id, to be stored together with the activity (see `onNewItem`). */
	static async entryWith(id: string): Promise<KvEntry> {
		return [PendingMapActivities.key, JSON.stringify([...new Set([...(await PendingMapActivities.load()), id])])];
	}

	static async done(ids: readonly string[]): Promise<void> {
		const left = (await PendingMapActivities.load()).filter((id) => !ids.includes(id));
		await setStorageItem(PendingMapActivities.key, JSON.stringify(left));
	}
}
