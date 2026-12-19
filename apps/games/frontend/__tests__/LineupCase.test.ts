import {
	ClueKind,
	DIFFICULTY_SETUP,
	LineupDifficulty,
	RELATION_KINDS,
	SeededRandom,
	createLineupCase,
	getCulprit,
	getHeightStepCm,
	getRemainingSuspects,
	getRuledOutBy,
	getScore,
	matchesClue,
	type LineupCaseData,
} from '../games/lineup/LineupCase';

const DIFFICULTIES = Object.values(LineupDifficulty);
/** Seeds per difficulty. */
const SEED_COUNT: Record<LineupDifficulty, number> = {
	[LineupDifficulty.EASY]: 200,
	[LineupDifficulty.NORMAL]: 200,
	[LineupDifficulty.HARD]: 200,
};
const seedsFor = (difficulty: LineupDifficulty) => Array.from({ length: SEED_COUNT[difficulty] }, (_, i) => i * 7919 + 13);

const CASES = new Map<string, LineupCaseData>();
/** Cached, every test looks at the same generated cases. */
function caseFor(seed: number, difficulty: LineupDifficulty): LineupCaseData {
	const key = `${difficulty}:${seed}`;
	const cached = CASES.get(key) ?? createLineupCase({ seed, difficulty });
	CASES.set(key, cached);
	return cached;
}

const clueIds = (lineupCase: LineupCaseData) => lineupCase.clues.map((clue) => clue.id);

describe('SeededRandom', () => {
	it('repeats the same numbers for the same seed', () => {
		const a = new SeededRandom(42);
		const b = new SeededRandom(42);
		const first = Array.from({ length: 5 }, () => a.next());
		const second = Array.from({ length: 5 }, () => b.next());
		expect(first).toEqual(second);
		expect(first.every((value) => value >= 0 && value < 1)).toBe(true);
	});

	it('shuffles without losing items', () => {
		const random = new SeededRandom(7);
		expect(random.shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
	});
});

describe.each(DIFFICULTIES)('createLineupCase (%s)', (difficulty) => {
	const setup = DIFFICULTY_SETUP[difficulty];

	it('is reproducible from its seed', () => {
		expect(createLineupCase({ seed: 1234, difficulty })).toEqual(createLineupCase({ seed: 1234, difficulty }));
	});

	it('has exactly one solution once every clue is used', () => {
		for (const seed of seedsFor(difficulty)) {
			const lineupCase = caseFor(seed, difficulty);
			expect(getRemainingSuspects(lineupCase, clueIds(lineupCase)).map((suspect) => suspect.id)).toEqual([lineupCase.culpritId]);
		}
	});

	it('needs every clue: without any one of them more than one suspect is left', () => {
		for (const seed of seedsFor(difficulty)) {
			const lineupCase = caseFor(seed, difficulty);
			for (const left of clueIds(lineupCase)) {
				expect(getRemainingSuspects(lineupCase, clueIds(lineupCase).filter((id) => id !== left)).length).toBeGreaterThan(1);
			}
		}
	});

	it('follows the rules of the difficulty: number of suspects and clues, kinds, direct and relation clues', () => {
		for (const seed of seedsFor(difficulty)) {
			const lineupCase = caseFor(seed, difficulty);
			expect(lineupCase.suspects).toHaveLength(setup.suspectCount);
			expect(lineupCase.clues.length).toBeGreaterThanOrEqual(setup.minClues);
			expect(lineupCase.clues.length).toBeLessThanOrEqual(setup.maxClues);
			expect(lineupCase.clues.every((clue) => setup.kinds.includes(clue.kind))).toBe(true);
			const direct = lineupCase.clues.filter((clue) => clue.kind === ClueKind.HAS || clue.kind === ClueKind.HEIGHT);
			expect(direct.length).toBeLessThanOrEqual(setup.maxDirectClues);
			expect(lineupCase.clues.filter((clue) => RELATION_KINDS.includes(clue.kind)).length).toBeGreaterThanOrEqual(setup.minRelationClues);
		}
	});

	it('never lets a single clue rule out too many suspects, so clues must be combined', () => {
		for (const seed of seedsFor(difficulty)) {
			const lineupCase = caseFor(seed, difficulty);
			for (const clue of lineupCase.clues) {
				const ruledOut = lineupCase.suspects.length - getRemainingSuspects(lineupCase, [clue.id]).length;
				expect(ruledOut).toBeGreaterThan(0);
				expect(ruledOut).toBeLessThanOrEqual(setup.maxRuledOutPerClue);
			}
		}
	});

	it('gives every clue a source and unique letters to the suspects', () => {
		const lineupCase = caseFor(seedsFor(difficulty)[0] as number, difficulty);
		expect(new Set(lineupCase.suspects.map((suspect) => suspect.letter)).size).toBe(lineupCase.suspects.length);
		for (const clue of lineupCase.clues) {
			expect(['camera', 'witness', 'notes']).toContain(clue.source);
			expect(clue.witnessName === '').toBe(clue.source !== 'witness');
		}
	});
});

describe('hard cases', () => {
	it('name the culprit never directly and mostly compare with the row', () => {
		for (const seed of seedsFor(LineupDifficulty.HARD)) {
			const lineupCase = caseFor(seed, LineupDifficulty.HARD);
			expect(lineupCase.clues.some((clue) => clue.kind === ClueKind.HAS || clue.kind === ClueKind.HEIGHT)).toBe(false);
			expect(lineupCase.clues.filter((clue) => RELATION_KINDS.includes(clue.kind)).length).toBeGreaterThanOrEqual(3);
		}
	});
});

describe('matchesClue', () => {
	const lineupCase = createLineupCase({ seed: 5, difficulty: LineupDifficulty.NORMAL });
	const row = lineupCase.suspects;

	it('finds neighbors only right next to a suspect in the row', () => {
		const first = row[0]!;
		const third = row[2]!;
		const feature = { trait: 'outfitColor' as const, value: third.traits.outfitColor };
		const nextTo = { id: 'x', kind: ClueKind.NEXT_TO, source: 'notes' as const, witnessName: '', feature };
		const secondHasIt = row[1]!.traits.outfitColor === feature.value;
		expect(matchesClue(nextTo, row, 0)).toBe(secondHasIt);
		expect(matchesClue(nextTo, row, 1)).toBe(first.traits.outfitColor === feature.value || third.traits.outfitColor === feature.value);
	});

	it('compares heights by their 10 cm step and never with the suspect itself', () => {
		const taller = { id: 'x', kind: ClueKind.TALLER_THAN, source: 'notes' as const, witnessName: '', otherSuspectId: row[0]!.id };
		expect(matchesClue(taller, row, 0)).toBe(false);
		row.forEach((suspect, index) => {
			expect(matchesClue(taller, row, index)).toBe(index !== 0 && getHeightStepCm(suspect.traits.heightCm) > getHeightStepCm(row[0]!.traits.heightCm));
		});
	});

	it('knows both ends of the row', () => {
		const edge = { id: 'x', kind: ClueKind.AT_EDGE, source: 'notes' as const, witnessName: '' };
		expect(row.map((_suspect, index) => matchesClue(edge, row, index))).toEqual(row.map((_suspect, index) => index === 0 || index === row.length - 1));
	});
});

describe('getRuledOutBy', () => {
	it('names no clue for the culprit and at least one for everybody else', () => {
		const lineupCase = createLineupCase({ seed: 5, difficulty: LineupDifficulty.HARD });
		const culprit = getCulprit(lineupCase);
		for (const suspect of lineupCase.suspects) {
			expect(getRuledOutBy(lineupCase, suspect.id).length === 0).toBe(suspect.id === culprit.id);
		}
	});
});

describe('getScore', () => {
	it('gives more points for harder cases', () => {
		expect(getScore(LineupDifficulty.EASY)).toBe(50);
		expect(getScore(LineupDifficulty.NORMAL)).toBe(100);
		expect(getScore(LineupDifficulty.HARD)).toBe(200);
	});
});

describe('heights fit the cropped scenes', () => {
	it('only uses heights at most 2 cm off 170, 180 or 190 cm', () => {
		for (const difficulty of DIFFICULTIES) {
			for (const seed of seedsFor(difficulty)) {
				for (const suspect of caseFor(seed, difficulty).suspects) {
					const step = getHeightStepCm(suspect.traits.heightCm);
					expect([170, 180, 190]).toContain(step);
					expect(Math.abs(suspect.traits.heightCm - step)).toBeLessThanOrEqual(2);
				}
			}
		}
	});
});
