export type SyncRecord = Record<string, unknown>;

/** How two versions of one entry are joined when both devices changed it. */
export interface SyncMergeRules {
	/** Fields that stand on their own, e.g. a rating. Each one keeps its own latest change. */
	independentFields?: readonly string[];
	/** Fields with a list of ids: additions and removals of both devices are kept. */
	setFields?: readonly string[];
	// All other fields belong together (e.g. rounds and final scores) and are taken from
	// one of the two versions as a whole, so a merge never mixes them into nonsense.
}

export interface SyncMergeInput {
	/** Last version both devices had, if it is still known. */
	base?: SyncRecord;
	local: SyncRecord;
	remote: SyncRecord;
	/** Decides only where both devices changed the same thing. */
	localIsNewer: boolean;
	rules?: SyncMergeRules;
}

/** Pure functions behind the sync: comparable JSON and joining two versions of an entry. */
export class SyncMergeHelper {
	/** JSON with sorted keys and without undefined, so equal data always gives equal text. */
	static canonicalJson(value: unknown): string {
		if (Array.isArray(value)) {
			return `[${value.map(item => SyncMergeHelper.canonicalJson(item)).join(',')}]`;
		}
		if (typeof value === 'object' && value !== null) {
			const record = value as SyncRecord;
			const parts = Object.keys(record)
				.filter(key => record[key] !== undefined)
				.sort((a, b) => (a < b ? -1 : 1))
				.map(key => `${JSON.stringify(key)}:${SyncMergeHelper.canonicalJson(record[key])}`);
			return `{${parts.join(',')}}`;
		}
		return JSON.stringify(value) ?? 'null';
	}

	static isRecord(value: unknown): value is SyncRecord {
		return typeof value === 'object' && value !== null && !Array.isArray(value);
	}

	/** Three way merge, or a careful two way merge when no common version is known. */
	static merge({ base, local, remote, localIsNewer, rules = {} }: SyncMergeInput): SyncRecord {
		const independent = new Set(rules.independentFields ?? []);
		const sets = new Set(rules.setFields ?? []);
		const isGrouped = (key: string) => !independent.has(key) && !sets.has(key);
		const pickGroup = (record: SyncRecord): SyncRecord => Object.fromEntries(Object.entries(record).filter(([key]) => isGrouped(key)));

		const groupSource = SyncMergeHelper.useLocal(pickGroup(local), pickGroup(remote), base ? { value: pickGroup(base) } : undefined, localIsNewer) ? local : remote;
		const fieldKeys = [...new Set([...Object.keys(local), ...Object.keys(remote)])].filter(key => !isGrouped(key));
		const fields = fieldKeys.map((key): [string, unknown] => {
			const baseField = base ? { value: base[key] } : undefined;
			if (sets.has(key) && (Array.isArray(local[key]) || Array.isArray(remote[key]))) {
				return [key, SyncMergeHelper.mergeSet(baseField?.value, local[key], remote[key])];
			}
			return [key, SyncMergeHelper.useLocal(local[key], remote[key], baseField, localIsNewer) ? local[key] : remote[key]];
		});
		return Object.fromEntries([...Object.entries(pickGroup(groupSource)), ...fields].filter(([, value]) => value !== undefined));
	}

	private static useLocal(local: unknown, remote: unknown, base: { value: unknown } | undefined, localIsNewer: boolean): boolean {
		const localText = SyncMergeHelper.canonicalJson(local);
		const remoteText = SyncMergeHelper.canonicalJson(remote);
		if (localText === remoteText) return true;
		if (base) {
			const baseText = SyncMergeHelper.canonicalJson(base.value);
			if (localText === baseText) return false;
			if (remoteText === baseText) return true;
		}
		// Both changed it, or nobody knows who did: a value is never given up for an empty one.
		if (remoteText === 'null') return true;
		if (localText === 'null') return false;
		return localIsNewer;
	}

	private static mergeSet(base: unknown, local: unknown, remote: unknown): unknown[] {
		const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
		const localList = asList(local);
		const remoteList = asList(remote);
		const localSet = new Set(localList);
		const remoteSet = new Set(remoteList);
		const removed = new Set(asList(base).filter(item => !localSet.has(item) || !remoteSet.has(item)));
		return [...new Set([...localList, ...remoteList])].filter(item => !removed.has(item));
	}
}
