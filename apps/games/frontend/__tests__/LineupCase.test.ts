import {
	ALL_TRAITS,
	DIFFICULTY_SETUP,
	HairStyle,
	LineupDifficulty,
	SeededRandom,
	createLineupCase,
	getContradictions,
	getCulprit,
	getRemainingSuspects,
	getScore,
} from '../games/lineup/LineupCase';

const DIFFICULTIES = Object.values(LineupDifficulty);
const SEEDS = Array.from({ length: 300 }, (_, i) => i * 7919 + 13);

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
	it('is reproducible from its seed', () => {
		expect(createLineupCase({ seed: 1234, difficulty })).toEqual(createLineupCase({ seed: 1234, difficulty }));
	});

	it.each(SEEDS)('has exactly one solution once every clue is revealed (seed %i)', (seed) => {
		const lineupCase = createLineupCase({ seed, difficulty });
		const remaining = getRemainingSuspects(lineupCase, lineupCase.clues.length);
		expect(remaining.map((suspect) => suspect.id)).toEqual([lineupCase.culpritId]);
	});

	it('uses the number of suspects of the difficulty and unique letters', () => {
		for (const seed of SEEDS.slice(0, 30)) {
			const lineupCase = createLineupCase({ seed, difficulty });
			expect(lineupCase.suspects).toHaveLength(DIFFICULTY_SETUP[difficulty].suspectCount);
			expect(new Set(lineupCase.suspects.map((suspect) => suspect.letter)).size).toBe(lineupCase.suspects.length);
		}
	});

	it('never gives the culprit a bald head (the camera has to show the hair)', () => {
		for (const seed of SEEDS) {
			expect(getCulprit(createLineupCase({ seed, difficulty })).traits.hairStyle).not.toBe(HairStyle.BALD);
		}
	});

	it('has one witness clue per witness trait', () => {
		const lineupCase = createLineupCase({ seed: 99, difficulty });
		expect(lineupCase.clues.map((clue) => clue.trait).sort()).toEqual(['facialHair', 'outfit', 'outfitColor']);
	});
});

describe('hard cases', () => {
	it('mostly need witness statements: the camera alone rarely solves them', () => {
		const solvedByCamera = SEEDS.filter((seed) => {
			const lineupCase = createLineupCase({ seed, difficulty: LineupDifficulty.HARD });
			return getRemainingSuspects(lineupCase, 0).length === 1;
		});
		expect(solvedByCamera).toHaveLength(0);
	});
});

describe('getContradictions', () => {
	it('names the traits that rule a suspect out', () => {
		const lineupCase = createLineupCase({ seed: 5, difficulty: LineupDifficulty.NORMAL });
		const culprit = getCulprit(lineupCase).traits;
		for (const suspect of lineupCase.suspects) {
			const contradictions = getContradictions(suspect.traits, culprit);
			if (suspect.id === lineupCase.culpritId) {
				expect(contradictions).toEqual([]);
			} else {
				expect(contradictions.length).toBeGreaterThan(0);
				expect(contradictions.every((trait) => ALL_TRAITS.includes(trait))).toBe(true);
			}
		}
	});
});

describe('getScore', () => {
	it('gives fewer points for more revealed clues, but never less than 20', () => {
		expect(getScore(0)).toBe(100);
		expect(getScore(1)).toBe(80);
		expect(getScore(3)).toBe(40);
		expect(getScore(10)).toBe(20);
	});
});

describe('heights fit the cropped scenes', () => {
	it('keeps every head inside the 140 to 220 cm view', () => {
		for (const seed of Array.from({ length: 300 }, (_, index) => index * 7919)) {
			for (const difficulty of Object.values(LineupDifficulty)) {
				for (const suspect of createLineupCase({ seed, difficulty }).suspects) {
					expect(suspect.traits.heightCm).toBeGreaterThanOrEqual(163);
					expect(suspect.traits.heightCm).toBeLessThanOrEqual(198);
				}
			}
		}
	});
});
