import { SyncError } from './SyncError';

/** Current version of one entry: what it contains, since when, and which versions came before. */
export interface SyncEntry {
	/** Version id: hash of the content, or a unique id for a deletion. */
	v: string;
	/** Time of the change (ms). Always later than the versions it replaces. */
	t: number;
	/** Set when the entry was deleted. */
	d?: 1;
	/** Earlier versions, newest first. Tells a newer version from an independent one. */
	a: string[];
}

export type SyncEntryRelation = 'equal' | 'ahead' | 'behind' | 'diverged';

/** Enough history for a device that stays away for a long time, small enough for the file. */
const MAX_ANCESTORS = 30;

export class SyncEntryHelper {
	/** How `other` relates to `known`: 'ahead' means it builds on it. */
	static relation(known: SyncEntry, other: SyncEntry): SyncEntryRelation {
		if (known.v === other.v) return 'equal';
		const isAhead = other.a.includes(known.v);
		const isBehind = known.a.includes(other.v);
		if (isAhead && isBehind) return other.t >= known.t ? 'ahead' : 'behind';
		if (isAhead) return 'ahead';
		return isBehind ? 'behind' : 'diverged';
	}

	/** New version that replaces all `parents`. */
	static child(parents: readonly SyncEntry[], v: string, time: number, deleted = false): SyncEntry {
		const ancestors = new Set([...parents.map(parent => parent.v), ...parents.flatMap(parent => parent.a)]);
		ancestors.delete(v);
		const entry: SyncEntry = { v, t: Math.max(1, time, ...parents.map(parent => parent.t + 1)), a: [...ancestors].slice(0, MAX_ANCESTORS) };
		return deleted ? { ...entry, d: 1 } : entry;
	}

	/** The one of two entries that counts, the same on every device. */
	static newest(first: SyncEntry, second: SyncEntry): SyncEntry {
		const relation = SyncEntryHelper.relation(first, second);
		if (relation === 'ahead') return second;
		if (relation === 'behind') return first;
		if (first.t !== second.t) return first.t > second.t ? first : second;
		return first.v >= second.v ? first : second;
	}

	static isEntry(value: unknown): value is SyncEntry {
		if (typeof value !== 'object' || value === null) return false;
		const { v, t, d, a } = value as Partial<SyncEntry>;
		return typeof v === 'string' && Number.isFinite(t) && (d === undefined || d === 1) && Array.isArray(a) && a.every(item => typeof item === 'string');
	}
}

const INDEX_VERSION = 1;

/** Table of contents of a synced app: the current version of every entry of every list. */
export class SyncIndex {
	/** Identifies this table. A device that remembers another one starts over without assumptions. */
	readonly store: string;
	readonly lists: Map<string, Map<string, SyncEntry>>;

	constructor(store: string, lists: Map<string, Map<string, SyncEntry>> = new Map()) {
		this.store = store;
		this.lists = lists;
	}

	/** Throws instead of skipping what it does not understand, so nothing gets lost by writing it back. */
	static parse(text: string, app: string): SyncIndex {
		const data = SyncIndex.parseObject(text);
		if (data.app !== app) throw new SyncError('format', 'app');
		if (typeof data.version !== 'number') throw new SyncError('format', 'version');
		if (data.version > INDEX_VERSION) throw new SyncError('newer');
		if (typeof data.store !== 'string' || typeof data.lists !== 'object' || data.lists === null) throw new SyncError('format', 'lists');
		const lists = new Map<string, Map<string, SyncEntry>>();
		for (const [name, entries] of Object.entries(data.lists as Record<string, unknown>)) {
			if (typeof entries !== 'object' || entries === null) throw new SyncError('format', 'list');
			const list = new Map<string, SyncEntry>();
			for (const [id, entry] of Object.entries(entries)) {
				if (!SyncEntryHelper.isEntry(entry)) throw new SyncError('format', 'entry');
				list.set(id, entry);
			}
			lists.set(name, list);
		}
		return new SyncIndex(data.store, lists);
	}

	private static parseObject(text: string): Record<string, unknown> {
		try {
			const data: unknown = JSON.parse(text);
			if (typeof data === 'object' && data !== null) return data as Record<string, unknown>;
		} catch {
			// reported below
		}
		throw new SyncError('format', 'json');
	}

	serialize(app: string): string {
		const byKey = <T>([a]: [string, T], [b]: [string, T]) => (a < b ? -1 : 1);
		const lists = Object.fromEntries([...this.lists].sort(byKey).map(([name, entries]) => [name, Object.fromEntries([...entries].sort(byKey))]));
		return JSON.stringify({ app, version: INDEX_VERSION, store: this.store, lists });
	}

	list(name: string): Map<string, SyncEntry> {
		const existing = this.lists.get(name);
		if (existing) return existing;
		const created = new Map<string, SyncEntry>();
		this.lists.set(name, created);
		return created;
	}

	clone(): SyncIndex {
		return new SyncIndex(this.store, new Map([...this.lists].map(([name, entries]) => [name, new Map(entries)])));
	}

	/** Takes over everything newer from another table (two devices may both create the first one). */
	mergeFrom(other: SyncIndex): void {
		for (const [name, entries] of other.lists) {
			const list = this.list(name);
			for (const [id, entry] of entries) {
				const existing = list.get(id);
				list.set(id, existing ? SyncEntryHelper.newest(existing, entry) : entry);
			}
		}
	}
}
