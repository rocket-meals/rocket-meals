import type { HexTileRecord } from './HexTileStorage';

type TileMap = Readonly<Record<string, HexTileRecord>>;

/** Fields of a tile that follow from the activities. All others are its look. */
const COUNT_FIELDS = ['visitCount', 'enclosedCount', 'avenueCount', 'level'] as const;
const DERIVED_FIELDS: ReadonlySet<string> = new Set([...COUNT_FIELDS, 'h3Index', 'lastVisitedAt', 'lastEnclosedAt', 'walkedOn', 'activityReferences', 'parentH3Index', 'parentChildIndex']);

function isSame(a: unknown, b: unknown): boolean {
	return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** What the user or the app put there by hand stays, everything else follows the rebuild. */
function mergeLook(current: unknown, before: unknown, after: unknown): unknown {
	if (isSame(current, before)) return after;
	if (!isPlainObject(current) || !isPlainObject(after)) return current ?? after;
	const old = isPlainObject(before) ? before : {};
	const keys = new Set([...Object.keys(after), ...Object.keys(current)]);
	return Object.fromEntries([...keys].map((key) => [key, mergeLook(current[key], old[key], after[key])] as const).filter(([, value]) => value !== undefined));
}

const latest = (a: number | null, b: number | null): number | null => (a === null || b === null ? (a ?? b) : Math.max(a, b));

function mergeTile(current: HexTileRecord, before: HexTileRecord | undefined, after: HexTileRecord): HexTileRecord {
	const look = Object.fromEntries(
		[...new Set([...Object.keys(current), ...Object.keys(after)])]
			.filter((field) => !DERIVED_FIELDS.has(field))
			.map((field) => {
				const key = field as keyof HexTileRecord;
				return [field, mergeLook(current[key], before?.[key], after[key])] as const;
			})
			.filter(([, value]) => value !== undefined)
	);
	const newActivities = new Set(after.activityReferences?.map((reference) => reference.activityId));
	return {
		...current,
		...look,
		// Never less than before: activities deleted earlier keep their tiles on the map.
		...Object.fromEntries(COUNT_FIELDS.map((field) => [field, Math.max(current[field], after[field])])),
		lastVisitedAt: latest(current.lastVisitedAt, after.lastVisitedAt),
		lastEnclosedAt: latest(current.lastEnclosedAt, after.lastEnclosedAt),
		walkedOn: current.walkedOn || after.walkedOn,
		activityReferences: [...(current.activityReferences ?? []).filter((reference) => !newActivities.has(reference.activityId)), ...(after.activityReferences ?? [])],
		parentH3Index: after.parentH3Index ?? current.parentH3Index,
		parentChildIndex: after.parentChildIndex ?? current.parentChildIndex,
	};
}

/**
 * Adds activities to the hex map without losing what is on it. `before` is the map rebuilt
 * from the activities that were already there, `after` the one rebuilt from all: only what
 * differs between the two is new.
 */
export function mergeRebuiltTiles(current: TileMap, before: TileMap, after: TileMap): Record<string, HexTileRecord> {
	const merged = Object.entries(after).map(([id, tile]) => {
		const existing = current[id];
		return [id, existing ? mergeTile(existing, before[id], tile) : tile] as const;
	});
	return { ...current, ...Object.fromEntries(merged) };
}
