/**
 * Ruling out suspects in the lineup: crossed out suspects are stored with the case and a
 * crossed out suspect never stays the selected one.
 */

jest.mock('repo-depkit-common-ui', () => ({
	getStorageItem: jest.fn(),
	setStorageItem: jest.fn(),
}));

import { getStorageItem } from 'repo-depkit-common-ui';
import { LineupDifficulty } from '../games/lineup/LineupCase';
import { loadCurrentLineupCase, toggleExcludedSuspect, type StoredLineupCase } from '../games/lineup/LineupStorage';

const BASE_CASE: StoredLineupCase = {
	seed: 42,
	difficulty: LineupDifficulty.NORMAL,
	revealedClueCount: 0,
	selectedId: 'suspect-1',
	accusedId: null,
	excludedIds: [],
};

describe('toggleExcludedSuspect', () => {
	it('crosses a suspect out and brings them back', () => {
		const excluded = toggleExcludedSuspect(BASE_CASE, 'suspect-2');
		expect(excluded.excludedIds).toEqual(['suspect-2']);
		expect(excluded.selectedId).toBe('suspect-1');
		expect(toggleExcludedSuspect(excluded, 'suspect-2').excludedIds).toEqual([]);
	});

	it('clears the selection when the selected suspect is crossed out', () => {
		const excluded = toggleExcludedSuspect(BASE_CASE, 'suspect-1');
		expect(excluded.excludedIds).toEqual(['suspect-1']);
		expect(excluded.selectedId).toBeNull();
	});

	it('works on cases saved before ruling out existed', () => {
		const { excludedIds: _ignored, ...oldCase } = BASE_CASE;
		expect(toggleExcludedSuspect(oldCase, 'suspect-0').excludedIds).toEqual(['suspect-0']);
	});
});

describe('loadCurrentLineupCase', () => {
	it('adds an empty list of crossed out suspects to older saved cases', async () => {
		const { excludedIds: _ignored, ...oldCase } = BASE_CASE;
		(getStorageItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(oldCase));
		await expect(loadCurrentLineupCase()).resolves.toEqual({ ...oldCase, excludedIds: [] });
	});
});
