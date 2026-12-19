/**
 * LineupStorage.ts – persists the running case and the statistics of the lineup game in the
 * shared key value storage of repo-depkit-common-ui.
 */
import { getStorageItem, setStorageItem } from 'repo-depkit-common-ui';
import { LineupDifficulty } from './LineupCase';

const STATS_KEY = 'games-lineup-stats.json';
const CURRENT_CASE_KEY = 'games-lineup-current-case.json';

export type LineupStats = {
	played: number;
	solved: number;
	currentStreak: number;
	bestStreak: number;
	totalPoints: number;
};

export const EMPTY_LINEUP_STATS: LineupStats = { played: 0, solved: 0, currentStreak: 0, bestStreak: 0, totalPoints: 0 };

/** Everything needed to restore a case: the case itself is regenerated from its seed. */
export type StoredLineupCase = {
	seed: number;
	difficulty: LineupDifficulty;
	/** Unused since all witness statements are free, kept for stored cases of older versions. */
	revealedClueCount: number;
	selectedId: string | null;
	accusedId: string | null;
	/** Suspects the player crossed out. Missing in cases saved by older versions. */
	excludedIds?: string[];
	/** Ids of the clues the player ticked off as checked. Missing in cases saved by older versions. */
	checkedClueIds?: string[];
};

async function readJson<T>(key: string): Promise<T | null> {
	try {
		const raw = await getStorageItem(key);
		return raw === null ? null : (JSON.parse(raw) as T);
	} catch (error) {
		console.warn('[LineupStorage] Failed to read', key, error);
		return null;
	}
}

async function writeJson(key: string, value: unknown): Promise<void> {
	try {
		await setStorageItem(key, JSON.stringify(value));
	} catch (error) {
		console.warn('[LineupStorage] Failed to write', key, error);
	}
}

export async function loadLineupStats(): Promise<LineupStats> {
	const stored = await readJson<Partial<LineupStats>>(STATS_KEY);
	return { ...EMPTY_LINEUP_STATS, ...stored };
}

export async function saveLineupStats(stats: LineupStats): Promise<void> {
	await writeJson(STATS_KEY, stats);
}

/** The statistics after one finished case. */
export function addCaseResult(stats: LineupStats, solved: boolean, points: number): LineupStats {
	const currentStreak = solved ? stats.currentStreak + 1 : 0;
	return {
		played: stats.played + 1,
		solved: stats.solved + (solved ? 1 : 0),
		currentStreak,
		bestStreak: Math.max(stats.bestStreak, currentStreak),
		totalPoints: stats.totalPoints + (solved ? points : 0),
	};
}

export async function loadCurrentLineupCase(): Promise<StoredLineupCase | null> {
	const stored = await readJson<StoredLineupCase>(CURRENT_CASE_KEY);
	if (!stored || typeof stored.seed !== 'number' || !Object.values(LineupDifficulty).includes(stored.difficulty)) {
		return null;
	}
	return {
		...stored,
		excludedIds: Array.isArray(stored.excludedIds) ? stored.excludedIds.filter((id) => typeof id === 'string') : [],
		checkedClueIds: Array.isArray(stored.checkedClueIds) ? stored.checkedClueIds.filter((id) => typeof id === 'string') : [],
	};
}

/** Ticks a clue off as checked, or removes the tick again. */
export function toggleClue(value: StoredLineupCase, clueId: string): StoredLineupCase {
	const checked = value.checkedClueIds ?? [];
	return {
		...value,
		checkedClueIds: checked.includes(clueId) ? checked.filter((current) => current !== clueId) : [...checked, clueId],
	};
}

/**
 * One tap on a suspect, like flagging a field in Minesweeper: an open suspect gets crossed out,
 * a crossed out one gets selected, a selected one is open again. Ruling out comes first because
 * players rule out far more people than they accuse. Only one suspect can be selected,
 * selecting another one sets the previous selection back to open.
 */
export function cycleSuspect(value: StoredLineupCase, suspectId: string): StoredLineupCase {
	const excludedIds = value.excludedIds ?? [];
	if (value.selectedId === suspectId) {
		return { ...value, selectedId: null, excludedIds };
	}
	if (excludedIds.includes(suspectId)) {
		return { ...value, selectedId: suspectId, excludedIds: excludedIds.filter((id) => id !== suspectId) };
	}
	return { ...value, excludedIds: [...excludedIds, suspectId] };
}

export async function saveCurrentLineupCase(value: StoredLineupCase): Promise<void> {
	await writeJson(CURRENT_CASE_KEY, value);
}
