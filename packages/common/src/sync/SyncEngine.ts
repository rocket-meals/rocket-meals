import { Sha256Helper } from './Sha256Helper';
import { SyncError } from './SyncError';
import { SyncEntryHelper, SyncIndex } from './SyncIndex';
import type { SyncEntry } from './SyncIndex';
import { SyncMergeHelper } from './SyncMergeHelper';
import type { SyncMergeRules, SyncRecord } from './SyncMergeHelper';

// Sync of an app's own lists over a plain file store (the user's Google Drive), entry by
// entry. Two rules keep data safe:
//
// 1. An entry that is missing on the device is never taken for deleted. Only an explicit
//    mark from the app's delete function counts, everything else is fetched again.
// 2. Local content is only overwritten when it is exactly the version the other device
//    built on. Otherwise both versions are merged, and both stay in the store for a while.
//
// Layout of the store: `<app>-sync.json` is the table of contents (SyncIndex), every
// version of an entry is its own file `<app>-item-<list>-<id hash>-<content hash>.json`.
// Those files never change, so an interrupted run leaves nothing half written.

/** Content of a local entry. `token` lets the list notice a change since reading. */
export interface SyncLocalValue {
	/** null when the stored data is damaged. Such an entry is left alone. */
	value: SyncRecord | null;
	token: unknown;
}

/** One list of an app that is synced entry by entry, e.g. all activities. */
export interface SyncLocalList {
	/** Letters and digits only, part of the file names. */
	name: string;
	rules?: SyncMergeRules;
	/** Must throw when the list cannot be read, never return an empty list instead. */
	listIds(): Promise<string[]>;
	read(id: string): Promise<SyncLocalValue | null>;
	/** Writes only if the entry is still the one behind `expected` (null: does not exist). */
	write(id: string, value: SyncRecord, expected: unknown): Promise<boolean>;
	/** Same condition as `write`. */
	remove(id: string, expected: unknown): Promise<boolean>;
	/** Whether data from the store is a usable entry with this id. */
	isValid(id: string, value: SyncRecord): boolean;
	/** Called once after the last write of a run, must wait until everything is on disk. */
	commit?(): Promise<void>;
}

export interface SyncMark {
	list: string;
	id: string;
	kind: 'changed' | 'deleted';
	/** When the user made the change (ms). */
	at: number;
	/** Identifies this very mark, so a newer one is not cleared by accident. */
	token: string;
}

/** Changes since the last sync, written by the app together with the data. */
export interface SyncMarkStore {
	load(): Promise<SyncMark[]>;
	put(mark: Omit<SyncMark, 'token'>): Promise<SyncMark>;
	clear(marks: readonly SyncMark[]): Promise<void>;
}

/** Remembers the last common state of this device and the store. Lives next to the data. */
export interface SyncStateStore {
	load(): Promise<{ text: string | null; token: unknown }>;
	/** Returns false when somebody else (e.g. a restored backup) replaced the state meanwhile. */
	save(text: string, expected: unknown): Promise<boolean>;
}

export interface SyncRemoteFile {
	id: string;
	name: string;
	createdTime: string;
	modifiedTime: string;
}

export interface SyncRemoteStore {
	/** All files, oldest first. */
	list(): Promise<SyncRemoteFile[]>;
	read(id: string): Promise<string>;
	create(name: string, text: string): Promise<SyncRemoteFile>;
	update(id: string, text: string): Promise<void>;
	remove(id: string): Promise<void>;
}

export interface SyncSummary {
	/** Entries fetched from other devices. */
	pulled: { list: string; id: string; isNew: boolean }[];
	/** Entries deleted here because they were deleted on another device. */
	removed: { list: string; id: string }[];
	pushed: number;
	merged: number;
	/** Entries that could not be synced now (file missing or unreadable). Nothing was changed. */
	skipped: number;
	/** The app changed data meanwhile, another run should follow. */
	again: boolean;
}

export interface SyncEngineOptions {
	app: string;
	lists: readonly SyncLocalList[];
	remote: SyncRemoteStore;
	marks: SyncMarkStore;
	state: SyncStateStore;
	createStoreId: () => string;
	/** Asked before every entry. True ends the run at once, everything done so far stays valid. */
	shouldStop?: () => boolean;
	/** Called when entries on this device were changed, also before a run ends with an error. */
	onLocalDataChanged?: () => Promise<void> | void;
	now?: () => number;
}

interface LocalVersion extends SyncLocalValue {
	value: SyncRecord;
	text: string;
	v: string;
}

interface IndexFiles {
	files: SyncRemoteFile[];
	first: string | null;
	index: SyncIndex | null;
}

const PARALLEL_ITEMS = 4;
const MAX_ATTEMPTS = 3;
const MAX_CLEANUP_PER_RUN = 50;
/** Replaced and deleted versions stay in the store this long, as a safety net. */
export const SYNC_KEEP_OLD_VERSIONS_MS = 30 * 24 * 60 * 60 * 1000;

export function getSyncIndexName(app: string): string {
	return `${app}-sync.json`;
}

function idHash(id: string): string {
	return Sha256Helper.hex(id).slice(0, 16);
}

export function getSyncItemName(app: string, list: string, id: string, version: string): string {
	return `${app}-item-${list}-${idHash(id)}-${version}.json`;
}

export async function getSyncVersion(text: string): Promise<string> {
	return (await Sha256Helper.hexInSteps(text)).slice(0, 32);
}

/** Works through one run. A new object per run, so no state survives by accident. */
class SyncRun {
	readonly summary: SyncSummary = { pulled: [], removed: [], pushed: 0, merged: 0, skipped: 0, again: false };
	/** Entries that did not come through: their marks have to stay. */
	readonly unfinished = new Set<string>();
	/** Versions that count for this device once the table of contents is written. */
	readonly pushed: { list: string; id: string; entry: SyncEntry }[] = [];
	readonly touchedLists = new Set<string>();

	constructor(
		private readonly options: SyncEngineOptions,
		private readonly fullScan: boolean,
		private readonly files: Map<string, SyncRemoteFile>,
		/** Last common state, grows with everything that is fetched. */
		readonly known: SyncIndex,
		/** Table of contents as it will be written. */
		readonly next: SyncIndex,
		private readonly marks: Map<string, SyncMark>
	) {}

	static key(list: string, id: string): string {
		return `${list}:${id}`;
	}

	get usedMarks(): SyncMark[] {
		return [...this.marks].filter(([key]) => !this.unfinished.has(key)).map(([, mark]) => mark);
	}

	private now(): number {
		return (this.options.now ?? Date.now)();
	}

	async syncList(list: SyncLocalList): Promise<void> {
		const localIds = new Set(await list.listIds());
		const markedIds = [...this.marks.values()].filter(mark => mark.list === list.name).map(mark => mark.id);
		const ids = [...new Set([...localIds, ...this.next.list(list.name).keys(), ...this.known.list(list.name).keys(), ...markedIds])];
		const queue = ids.values();
		const failures: unknown[] = [];
		const work = async () => {
			for (const id of queue) {
				if (failures.length > 0) return;
				try {
					this.stopIfAsked();
					await (localIds.has(id) ? this.syncPresent(list, id) : this.syncAbsent(list, id));
				} catch (error) {
					failures.push(error);
				}
			}
		};
		// Waits for all workers, so nothing is still writing when the run ends with an error.
		await Promise.all(Array.from({ length: PARALLEL_ITEMS }, work));
		if (failures.length > 0) throw failures[0];
	}

	stopIfAsked(): void {
		if (this.options.shouldStop?.()) throw new SyncError('stopped');
	}

	private entries(list: SyncLocalList, id: string): { base?: SyncEntry; other?: SyncEntry; mark?: SyncMark } {
		const base = this.known.list(list.name).get(id);
		const remote = this.next.list(list.name).get(id);
		// Older than what this device already wrote: another device overwrote the table of
		// contents at the same moment. Our version is put back.
		const isOutdated = base && remote && SyncEntryHelper.relation(base, remote) === 'behind';
		return { base, other: isOutdated ? undefined : remote, mark: this.marks.get(SyncRun.key(list.name, id)) };
	}

	private skip(list: SyncLocalList, id: string): void {
		this.summary.skipped += 1;
		this.unfinished.add(SyncRun.key(list.name, id));
	}

	/** The app changed the entry while we were working on it. */
	private postpone(list: SyncLocalList, id: string): void {
		this.summary.again = true;
		this.unfinished.add(SyncRun.key(list.name, id));
	}

	private fileName(list: SyncLocalList, id: string, version: string): string {
		return getSyncItemName(this.options.app, list.name, id, version);
	}

	private async upload(list: SyncLocalList, id: string, version: string, text: string): Promise<void> {
		const name = this.fileName(list, id, version);
		if (this.files.has(name)) return;
		this.files.set(name, await this.options.remote.create(name, text));
	}

	private async download(list: SyncLocalList, id: string, version: string): Promise<SyncRecord | null> {
		const file = this.files.get(this.fileName(list, id, version));
		if (!file) return null;
		const text = await this.options.remote.read(file.id);
		if ((await getSyncVersion(text)) !== version) return null;
		const value: unknown = JSON.parse(text);
		return SyncMergeHelper.isRecord(value) && list.isValid(id, value) ? value : null;
	}

	private push(list: SyncLocalList, id: string, entry: SyncEntry): void {
		this.next.list(list.name).set(id, entry);
		this.pushed.push({ list: list.name, id, entry });
		this.summary.pushed += 1;
	}

	private agree(list: SyncLocalList, id: string, entry: SyncEntry): void {
		this.next.list(list.name).set(id, entry);
		this.known.list(list.name).set(id, entry);
	}

	private async pull(list: SyncLocalList, id: string, entry: SyncEntry, token: unknown): Promise<void> {
		const value = await this.download(list, id, entry.v);
		if (!value) {
			this.skip(list, id);
			return;
		}
		if (token === null && (await this.wasDeletedMeanwhile(list, id))) {
			this.postpone(list, id);
			return;
		}
		if (!(await list.write(id, value, token))) {
			this.postpone(list, id);
			return;
		}
		this.touchedLists.add(list.name);
		this.agree(list, id, entry);
		this.summary.pulled.push({ list: list.name, id, isNew: token === null });
	}

	/** The user deleted the entry after this run started. It must not come back. */
	private async wasDeletedMeanwhile(list: SyncLocalList, id: string): Promise<boolean> {
		if (!this.known.list(list.name).has(id)) return false;
		const used = this.marks.get(SyncRun.key(list.name, id));
		return (await this.options.marks.load()).some(mark => mark.list === list.name && mark.id === id && mark.kind === 'deleted' && mark.token !== used?.token);
	}

	/** Entry that is not on this device. */
	private async syncAbsent(list: SyncLocalList, id: string): Promise<void> {
		const { base, other, mark } = this.entries(list, id);
		const current = other ?? base;
		if (!current) return;
		if (current.d) {
			this.agree(list, id, current);
			return;
		}
		const isUnchangedElsewhere = base !== undefined && (!other || other.v === base.v);
		if (mark?.kind === 'deleted' && isUnchangedElsewhere) {
			this.push(list, id, SyncEntryHelper.child([current], `del-${mark.at.toString(36)}-${idHash(id)}`, mark.at, true));
			return;
		}
		// Not deleted by the user, or changed on another device since: fetch it (again).
		await this.pull(list, id, current, null);
	}

	private async readLocal(list: SyncLocalList, id: string): Promise<LocalVersion | null> {
		const local = await list.read(id);
		if (!local) {
			this.postpone(list, id);
			return null;
		}
		if (!local.value || !list.isValid(id, local.value)) {
			this.skip(list, id);
			return null;
		}
		const text = SyncMergeHelper.canonicalJson(local.value);
		return { value: local.value, token: local.token, text, v: await getSyncVersion(text) };
	}

	/** Entry that is on this device. */
	private async syncPresent(list: SyncLocalList, id: string): Promise<void> {
		const { base, other, mark } = this.entries(list, id);
		const mayBeEdited = mark !== undefined || this.fullScan || !base || base.d === 1;
		const isUnchangedElsewhere = base !== undefined && (!other || other.v === base.v);
		if (!mayBeEdited && isUnchangedElsewhere && this.files.has(this.fileName(list, id, base.v))) {
			this.agree(list, id, other ?? base);
			return;
		}
		const local = await this.readLocal(list, id);
		if (!local) return;
		const isEdited = !base || base.d === 1 || local.v !== base.v;
		if (!other) {
			await this.upload(list, id, local.v, local.text);
			if (isEdited) {
				this.push(list, id, SyncEntryHelper.child(base ? [base] : [], local.v, this.changeTime(base, mark)));
			} else {
				this.next.list(list.name).set(id, base);
			}
			return;
		}
		if (other.v === local.v) {
			await this.upload(list, id, local.v, local.text);
			this.agree(list, id, other);
			return;
		}
		if (!isEdited && SyncEntryHelper.relation(base, other) === 'ahead') {
			await this.takeOver(list, id, other, local);
			return;
		}
		if (other.d || isUnchangedElsewhere) {
			// Only this device changed it. A deletion elsewhere never beats a change here.
			await this.upload(list, id, local.v, local.text);
			this.push(list, id, SyncEntryHelper.child(base ? [other, base] : [other], local.v, this.changeTime(base, mark)));
			return;
		}
		await this.mergeBoth(list, id, local, other, base, mark);
	}

	/** 0 for "nobody knows": such a version never wins against a dated change. */
	private changeTime(base: SyncEntry | undefined, mark: SyncMark | undefined): number {
		if (mark) return mark.at;
		return base ? this.now() : 0;
	}

	private async takeOver(list: SyncLocalList, id: string, entry: SyncEntry, local: LocalVersion): Promise<void> {
		if (!entry.d) {
			await this.pull(list, id, entry, local.token);
			return;
		}
		if (!(await list.remove(id, local.token))) {
			this.postpone(list, id);
			return;
		}
		this.touchedLists.add(list.name);
		this.agree(list, id, entry);
		this.summary.removed.push({ list: list.name, id });
	}

	/** Newest version both sides know, as long as its file still exists. */
	private async commonAncestor(list: SyncLocalList, id: string, base: SyncEntry | undefined, other: SyncEntry): Promise<SyncRecord | undefined> {
		if (!base) return undefined;
		const otherVersions = new Set([other.v, ...other.a]);
		const version = [base.v, ...base.a].find(candidate => otherVersions.has(candidate) && this.files.has(this.fileName(list, id, candidate)));
		return version ? ((await this.download(list, id, version)) ?? undefined) : undefined;
	}

	private async mergeBoth(list: SyncLocalList, id: string, local: LocalVersion, other: SyncEntry, base: SyncEntry | undefined, mark: SyncMark | undefined): Promise<void> {
		const remoteValue = await this.download(list, id, other.v);
		if (!remoteValue) {
			this.skip(list, id);
			return;
		}
		// Both versions stay readable in the store, whatever the merge makes of them.
		await this.upload(list, id, local.v, local.text);
		const isEdited = local.v !== base?.v;
		const localTime = isEdited ? this.changeTime(base, mark) : (base?.t ?? 0);
		const merged = SyncMergeHelper.merge({ base: await this.commonAncestor(list, id, base, other), local: local.value, remote: remoteValue, localIsNewer: localTime > other.t, rules: list.rules });
		const text = SyncMergeHelper.canonicalJson(merged);
		const version = await getSyncVersion(text);
		if (version !== local.v) {
			// Marked first: if the app is closed right after the write, the merge is not mistaken
			// for an unchanged entry.
			const newMark = await this.options.marks.put({ list: list.name, id, kind: 'changed', at: Math.max(1, localTime) });
			this.marks.set(SyncRun.key(list.name, id), newMark);
			if (!(await list.write(id, merged, local.token))) {
				this.postpone(list, id);
				return;
			}
			this.touchedLists.add(list.name);
			this.summary.pulled.push({ list: list.name, id, isNew: false });
		}
		this.summary.merged += 1;
		if (version === other.v) {
			this.agree(list, id, other);
			return;
		}
		await this.upload(list, id, version, text);
		const localEntry: SyncEntry = { v: local.v, t: 0, a: base ? [base.v, ...base.a] : [] };
		this.push(list, id, SyncEntryHelper.child([other, localEntry], version, this.now()));
	}

	/** Makes everything that was fetched durable, before the state claims to have it. */
	async commitLists(): Promise<void> {
		for (const list of this.options.lists) {
			if (this.touchedLists.has(list.name)) await list.commit?.();
		}
		if (this.touchedLists.size > 0) await this.options.onLocalDataChanged?.();
	}
}

export class SyncEngine {
	constructor(private readonly options: SyncEngineOptions) {}

	/**
	 * One complete sync. `fullScan` compares every entry instead of only the marked ones.
	 * Throws a SyncError when it cannot finish. Whatever was done until then stays valid.
	 */
	async run({ fullScan = false }: { fullScan?: boolean } = {}): Promise<SyncSummary> {
		const total: SyncSummary = { pulled: [], removed: [], pushed: 0, merged: 0, skipped: 0, again: false };
		for (const _attempt of Array.from({ length: MAX_ATTEMPTS })) {
			const { summary, isWritten } = await this.runOnce(fullScan);
			total.pulled.push(...summary.pulled);
			total.removed.push(...summary.removed);
			total.merged += summary.merged;
			if (isWritten) return { ...total, pushed: summary.pushed, skipped: summary.skipped, again: summary.again };
		}
		throw new SyncError('busy');
	}

	private async readIndex(files: readonly SyncRemoteFile[]): Promise<IndexFiles> {
		const indexFiles = files.filter(file => file.name === getSyncIndexName(this.options.app));
		const texts = await Promise.all(indexFiles.map(file => this.options.remote.read(file.id)));
		const [first, ...others] = texts.map(text => SyncIndex.parse(text, this.options.app));
		if (!first) return { files: indexFiles, first: null, index: null };
		const firstText = first.serialize(this.options.app);
		others.forEach(other => first.mergeFrom(other));
		return { files: indexFiles, first: firstText, index: first };
	}

	private loadKnown(text: string | null): SyncIndex | null {
		if (text === null) return null;
		try {
			return SyncIndex.parse(text, this.options.app);
		} catch {
			// Unreadable memory is no memory: everything is compared again, nothing is deleted.
			return null;
		}
	}

	private async runOnce(fullScan: boolean): Promise<{ summary: SyncSummary; isWritten: boolean }> {
		const { app, lists, remote, marks, state } = this.options;
		const savedState = await state.load();
		const markList = await marks.load();
		const files = await remote.list();
		const indexFiles = await this.readIndex(files);
		const next = indexFiles.index ?? new SyncIndex(this.options.createStoreId());
		const saved = this.loadKnown(savedState.text);
		// Another account or a store that was emptied: what this device remembers does not apply.
		const known = saved?.store === next.store ? saved : new SyncIndex(next.store);
		const filesByName = new Map(files.map(file => [file.name, file]));
		const run = new SyncRun(this.options, fullScan, filesByName, known, next, new Map(markList.map(mark => [SyncRun.key(mark.list, mark.id), mark])));

		const saveState = async (): Promise<void> => {
			const text = known.serialize(app);
			if (text !== savedState.text && !(await state.save(text, savedState.token))) throw new SyncError('busy', 'state');
		};
		try {
			for (const list of lists) {
				await run.syncList(list);
			}
		} catch (error) {
			// Keep what already arrived. The state only contains entries both sides agree on.
			await run.commitLists();
			await saveState();
			throw error;
		}
		await run.commitLists();
		run.stopIfAsked();
		if (!(await this.writeIndex(indexFiles, next))) {
			return { summary: run.summary, isWritten: false };
		}
		for (const { list, id, entry } of run.pushed) {
			known.list(list).set(id, entry);
		}
		await saveState();
		await marks.clear(run.usedMarks);
		await this.cleanUp(files, next);
		return { summary: run.summary, isWritten: true };
	}

	/** Returns false when another device wrote meanwhile. Then the run starts over. */
	private async writeIndex(before: IndexFiles, next: SyncIndex): Promise<boolean> {
		const { app, remote } = this.options;
		const text = next.serialize(app);
		if (text === before.first) return true;
		const fingerprint = (files: readonly SyncRemoteFile[]) => files.map(file => `${file.id}@${file.modifiedTime}`).join();
		const current = (await remote.list()).filter(file => file.name === getSyncIndexName(app));
		if (fingerprint(current) !== fingerprint(before.files)) return false;
		const [target] = current;
		if (target) {
			await remote.update(target.id, text);
		} else {
			await remote.create(getSyncIndexName(app), text);
		}
		return true;
	}

	/**
	 * Removes versions that were replaced or deleted long ago. Files that do not belong to a
	 * known entry stay. "Now" is the newest time stamp Google set itself, so a wrong clock on
	 * this device cannot make young files look old.
	 */
	private async cleanUp(files: readonly SyncRemoteFile[], next: SyncIndex): Promise<void> {
		const { app, lists, remote } = this.options;
		const timeOf = (text: string): number => Date.parse(text) || 0;
		const now = files.reduce((latest, file) => Math.max(latest, timeOf(file.createdTime), timeOf(file.modifiedTime)), 0);
		const isOld = (time: number): boolean => time > 0 && now - time > SYNC_KEEP_OLD_VERSIONS_MS;
		const createdByName = new Map(files.map(file => [file.name, timeOf(file.createdTime)]));
		const expired = lists.flatMap(list => {
			const prefix = `${app}-item-${list.name}-`;
			const candidates = files.filter(file => file.name.startsWith(prefix) && isOld(timeOf(file.createdTime)));
			if (candidates.length === 0) return [];
			const entriesByHash = new Map([...next.list(list.name)].map(([id, entry]) => [idHash(id), entry]));
			return candidates.filter(file => {
				const [hash = '', version = ''] = file.name.slice(prefix.length, -'.json'.length).split('-');
				const entry = entriesByHash.get(hash);
				if (!entry || entry.v === version || !isOld(entry.t)) return false;
				return entry.d === 1 || isOld(createdByName.get(`${prefix}${hash}-${entry.v}.json`) ?? 0);
			});
		});
		for (const file of expired.slice(0, MAX_CLEANUP_PER_RUN)) {
			try {
				await remote.remove(file.id);
			} catch {
				// Only housekeeping, the next run tries again.
				return;
			}
		}
	}
}
