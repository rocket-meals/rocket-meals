/**
 * Tapping suspects in the lineup: select, cross out, reset. Crossed out suspects are stored
 * with the case.
 */

jest.mock('repo-depkit-common-ui', () => ({
	getStorageItem: jest.fn(),
	setStorageItem: jest.fn(),
}));

import { getStorageItem } from 'repo-depkit-common-ui';
import { LineupDifficulty } from '../games/lineup/LineupCase';
import { cycleSuspect, loadCurrentLineupCase, toggleClue, type StoredLineupCase } from '../games/lineup/LineupStorage';

const BASE_CASE: StoredLineupCase = {
	seed: 42,
	difficulty: LineupDifficulty.NORMAL,
	revealedClueCount: 0,
	selectedId: 'suspect-1',
	accusedId: null,
	excludedIds: [],
	checkedClueTraits: [],
};

describe('cycleSuspect', () => {
	it('rules out, selects and resets a suspect like a Minesweeper field', () => {
		const open = { ...BASE_CASE, selectedId: null };
		const crossedOut = cycleSuspect(open, 'suspect-2');
		expect(crossedOut.selectedId).toBeNull();
		expect(crossedOut.excludedIds).toEqual(['suspect-2']);

		const selected = cycleSuspect(crossedOut, 'suspect-2');
		expect(selected.selectedId).toBe('suspect-2');
		expect(selected.excludedIds).toEqual([]);

		const reset = cycleSuspect(selected, 'suspect-2');
		expect(reset.selectedId).toBeNull();
		expect(reset.excludedIds).toEqual([]);
	});

	it('keeps only one suspect selected', () => {
		const crossedOut = { ...BASE_CASE, excludedIds: ['suspect-3'] };
		const other = cycleSuspect(crossedOut, 'suspect-3');
		expect(other.selectedId).toBe('suspect-3');
		expect(other.excludedIds).toEqual([]);
	});

	it('keeps the selection when another suspect is ruled out', () => {
		const ruledOut = cycleSuspect(BASE_CASE, 'suspect-4');
		expect(ruledOut.selectedId).toBe('suspect-1');
		expect(ruledOut.excludedIds).toEqual(['suspect-4']);
	});

	it('works on cases saved before ruling out existed', () => {
		const { excludedIds: _ignored, ...oldCase } = BASE_CASE;
		expect(cycleSuspect(oldCase, 'suspect-2').excludedIds).toEqual(['suspect-2']);
	});
});

describe('loadCurrentLineupCase', () => {
	it('adds empty lists of crossed out suspects and checked clues to older saved cases', async () => {
		const { excludedIds: _ignored, checkedClueTraits: _ignoredClues, ...oldCase } = BASE_CASE;
		(getStorageItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(oldCase));
		await expect(loadCurrentLineupCase()).resolves.toEqual({ ...oldCase, excludedIds: [], checkedClueTraits: [] });
	});

	it('drops unknown clue traits', async () => {
		(getStorageItem as jest.Mock).mockResolvedValueOnce(JSON.stringify({ ...BASE_CASE, checkedClueTraits: ['glasses', 'shoeSize'] }));
		await expect(loadCurrentLineupCase()).resolves.toEqual({ ...BASE_CASE, checkedClueTraits: ['glasses'] });
	});
});

describe('toggleClue', () => {
	it('ticks a clue off and removes the tick again', () => {
		const checked = toggleClue(BASE_CASE, 'heightCm');
		expect(checked.checkedClueTraits).toEqual(['heightCm']);
		expect(toggleClue(checked, 'glasses').checkedClueTraits).toEqual(['heightCm', 'glasses']);
		expect(toggleClue(checked, 'heightCm').checkedClueTraits).toEqual([]);
	});

	it('works on cases saved before clues could be checked', () => {
		const { checkedClueTraits: _ignored, ...oldCase } = BASE_CASE;
		expect(toggleClue(oldCase, 'outfit').checkedClueTraits).toEqual(['outfit']);
	});
});
