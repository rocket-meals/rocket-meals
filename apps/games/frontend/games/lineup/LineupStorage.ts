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
	revealedClueCount: number;
	selectedId: string | null;
	accusedId: string | null;
	/** Suspects the player crossed out. Missing in cases saved by older versions. */
	excludedIds?: string[];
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
	return { ...stored, excludedIds: Array.isArray(stored.excludedIds) ? stored.excludedIds.filter((id) => typeof id === 'string') : [] };
}

/** Crosses a suspect out or brings them back. A crossed out suspect cannot stay selected. */
export function toggleExcludedSuspect(value: StoredLineupCase, suspectId: string): StoredLineupCase {
	const excludedIds = value.excludedIds ?? [];
	if (excludedIds.includes(suspectId)) {
		return { ...value, excludedIds: excludedIds.filter((id) => id !== suspectId) };
	}
	return { ...value, excludedIds: [...excludedIds, suspectId], selectedId: value.selectedId === suspectId ? null : value.selectedId };
}

export async function saveCurrentLineupCase(value: StoredLineupCase): Promise<void> {
	await writeJson(CURRENT_CASE_KEY, value);
}
