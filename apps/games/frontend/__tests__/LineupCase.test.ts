import {
	ALL_TRAITS,
	CAMERA_TRAITS,
	DIFFICULTY_SETUP,
	HairStyle,
	LineupDifficulty,
	SeededRandom,
	createLineupCase,
	getContradictions,
	getCulprit,
	getGiveawayScore,
	getHeightStepCm,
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
		const remaining = getRemainingSuspects(lineupCase, lineupCase.clues.map((clue) => clue.trait));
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

	it('has its number of clues, from the camera and from witnesses, every trait at most once', () => {
		for (const seed of SEEDS.slice(0, 50)) {
			const lineupCase = createLineupCase({ seed, difficulty });
			const traits = lineupCase.clues.map((clue) => clue.trait);
			expect(traits).toHaveLength(DIFFICULTY_SETUP[difficulty].clueCount);
			expect(new Set(traits).size).toBe(traits.length);
			expect(traits.some((trait) => CAMERA_TRAITS.includes(trait))).toBe(true);
			expect(traits.some((trait) => !CAMERA_TRAITS.includes(trait))).toBe(true);
			for (const clue of lineupCase.clues) {
				const fromCamera = CAMERA_TRAITS.includes(clue.trait);
				expect(clue.source).toBe(fromCamera ? 'camera' : 'witness');
				expect(clue.witnessName === '').toBe(fromCamera);
			}
		}
	});

	it.each(SEEDS)('needs every clue: without any one of them more than one suspect is left (seed %i)', (seed) => {
		const lineupCase = createLineupCase({ seed, difficulty });
		const traits = lineupCase.clues.map((clue) => clue.trait);
		for (const left of traits) {
			expect(getRemainingSuspects(lineupCase, traits.filter((trait) => trait !== left)).length).toBeGreaterThan(1);
		}
	});

	it('has no useless clue: every clue rules out at least one suspect', () => {
		for (const seed of SEEDS) {
			const lineupCase = createLineupCase({ seed, difficulty });
			for (const clue of lineupCase.clues) {
				expect(getRemainingSuspects(lineupCase, [clue.trait]).length).toBeLessThan(lineupCase.suspects.length);
			}
		}
	});
});

describe('hard cases', () => {
	it('need witness statements: the camera clues alone never solve them', () => {
		const solvedByCamera = SEEDS.filter((seed) => {
			const lineupCase = createLineupCase({ seed, difficulty: LineupDifficulty.HARD });
			const cameraClues = lineupCase.clues.filter((clue) => clue.source === 'camera').map((clue) => clue.trait);
			return getRemainingSuspects(lineupCase, cameraClues).length === 1;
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
	it('gives more points for harder cases', () => {
		expect(getScore(LineupDifficulty.EASY)).toBe(50);
		expect(getScore(LineupDifficulty.NORMAL)).toBe(75);
		expect(getScore(LineupDifficulty.HARD)).toBe(100);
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

	it('only uses heights at most 2 cm off 170, 180 or 190 cm', () => {
		for (const seed of SEEDS) {
			for (const difficulty of DIFFICULTIES) {
				for (const suspect of createLineupCase({ seed, difficulty }).suspects) {
					const step = getHeightStepCm(suspect.traits.heightCm);
					expect([170, 180, 190]).toContain(step);
					expect(Math.abs(suspect.traits.heightCm - step)).toBeLessThanOrEqual(2);
				}
			}
		}
	});
});

describe('no giveaways in normal and hard cases', () => {
	const lineupOf = (lineupCase: ReturnType<typeof createLineupCase>) => [
		getCulprit(lineupCase).traits,
		...lineupCase.suspects.filter((suspect) => suspect.id !== lineupCase.culpritId).map((suspect) => suspect.traits),
	];

	it.each([LineupDifficulty.NORMAL, LineupDifficulty.HARD])('never shows a trait only one person has and never makes the culprit the most typical person (%s)', (difficulty) => {
		const withGiveaways = SEEDS.filter((seed) => getGiveawayScore(lineupOf(createLineupCase({ seed, difficulty }))) > 0);
		expect(withGiveaways).toEqual([]);
	});

	it('spots a lineup where the only blue shirt is innocent', () => {
		const lineupCase = createLineupCase({ seed: 1, difficulty: LineupDifficulty.EASY });
		const culprit = getCulprit(lineupCase).traits;
		const lineup = [culprit, { ...culprit, heightCm: culprit.heightCm + 20 }, { ...culprit, heightCm: culprit.heightCm + 20, glasses: !culprit.glasses }];
		expect(getGiveawayScore(lineup)).toBeGreaterThan(0);
	});
});
