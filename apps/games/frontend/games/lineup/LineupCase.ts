/**
 * LineupCase.ts – the puzzle logic of the crime game "Wer war's?" (lineup).
 *
 * A case has one culprit, a lineup of suspects and a few clues from the camera (height, hair,
 * glasses) and from witnesses (beard, clothing, clothing color). Every clue is needed: for each
 * clue there is an innocent suspect that only this clue rules out, so no smaller set of clues
 * solves the case. Traits without a clue differ freely between the suspects, so no clue is
 * useless like "red clothing" when everybody wears red.
 *
 * Pure TypeScript without react-native, so the generator is unit tested and every case can
 * be reproduced from its seed.
 */

export enum HairStyle {
	SHORT = 'short',
	LONG = 'long',
	CURLY = 'curly',
	BUN = 'bun',
	BALD = 'bald',
}

export enum HairColor {
	BLOND = 'blond',
	BLACK = 'black',
	BROWN = 'brown',
	RED = 'red',
	GREY = 'grey',
}

export enum FacialHair {
	NONE = 'none',
	BEARD = 'beard',
	MOUSTACHE = 'moustache',
}

export enum Outfit {
	HOODIE = 'hoodie',
	BLAZER = 'blazer',
	SWEATER = 'sweater',
	SHIRT = 'shirt',
}

export enum OutfitColor {
	RED = 'red',
	BLUE = 'blue',
	GREEN = 'green',
	YELLOW = 'yellow',
	GREY = 'grey',
	PINK = 'pink',
}

export enum LineupDifficulty {
	EASY = 'easy',
	NORMAL = 'normal',
	HARD = 'hard',
}

export enum CaseType {
	JEWELRY = 'jewelry',
	MUSEUM = 'museum',
	BAKERY = 'bakery',
	BIKE = 'bike',
	BANK = 'bank',
	MANOR = 'manor',
}

export type SuspectTraits = {
	heightCm: number;
	hairStyle: HairStyle;
	hairColor: HairColor;
	glasses: boolean;
	facialHair: FacialHair;
	outfit: Outfit;
	outfitColor: OutfitColor;
};

export type TraitKey = keyof SuspectTraits;

/** Traits the surveillance camera shows (the culprit wears a mask and a black hoodie). */
export const CAMERA_TRAITS: readonly TraitKey[] = ['heightCm', 'hairStyle', 'hairColor', 'glasses'];

/** Traits only witnesses can tell, revealed one clue at a time. */
export const WITNESS_TRAITS: readonly TraitKey[] = ['facialHair', 'outfit', 'outfitColor'];

export const ALL_TRAITS: readonly TraitKey[] = [...CAMERA_TRAITS, ...WITNESS_TRAITS];

export type Suspect = {
	id: string;
	/** Letter on the chest in the lineup: A, B, C, ... */
	letter: string;
	name: string;
	traits: SuspectTraits;
	/** Only for the looks, never part of a clue. */
	skinColor: string;
	pantsColor: string;
	smiling: boolean;
};

/** Where a clue comes from: the surveillance camera or a witness. */
export type ClueSource = 'camera' | 'witness';

/** One clue per trait. Camera traits come from the camera picture, the rest from witnesses. */
export type WitnessClue = {
	trait: TraitKey;
	source: ClueSource;
	/** Name of the witness, empty for camera clues. */
	witnessName: string;
};

export type LineupCaseData = {
	seed: number;
	difficulty: LineupDifficulty;
	caseType: CaseType;
	suspects: Suspect[];
	culpritId: string;
	clues: WitnessClue[];
	/** Time stamp shown in the camera picture, e.g. "01:48:12". */
	cameraTime: string;
};

/**
 * People are only about 170, 180 or 190 cm tall, never in between, so a player can read the
 * height from the chart. The scenes show 140 to 220 cm and a head is about 22 cm tall, so
 * 160 cm would cut off the chin at the lower edge.
 */
export const HEIGHT_STEPS_CM: readonly number[] = [170, 180, 190];
/** How far a person may be off a height step: 180 cm means 178 to 182 cm. */
export const HEIGHT_JITTER_CM = 2;
export const HEIGHT_MIN_CM = 170 - HEIGHT_JITTER_CM;
export const HEIGHT_MAX_CM = 190 + HEIGHT_JITTER_CM;

/** The height step a person belongs to, e.g. 178 cm is about 180 cm. This is what the clue says. */
export function getHeightStepCm(heightCm: number): number {
	return Math.round(heightCm / 10) * 10;
}

function randomHeightAround(random: SeededRandom, stepCm: number): number {
	return stepCm + random.int(-HEIGHT_JITTER_CM, HEIGHT_JITTER_CM);
}

const SUSPECT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

const SUSPECT_NAMES = [
	'Alex', 'Billie', 'Charlie', 'Dana', 'Eli', 'Finn', 'Greta', 'Hanna', 'Ilias', 'Jona', 'Kim', 'Lena', 'Mika', 'Noah',
	'Ole', 'Paula', 'Quinn', 'Rosa', 'Sam', 'Tara', 'Uwe', 'Vera', 'Wim', 'Yara', 'Zoe',
];

const WITNESS_NAMES = ['Frau Albers', 'Herr Brandt', 'Frau Celik', 'Herr Dietz', 'Frau Engel', 'Herr Fuchs', 'Frau Graf', 'Herr Hoff'];

const SKIN_COLORS = ['614335', 'd08b5b', 'ae5d29', 'edb98a', 'ffdbb4', 'fd9841'];
const PANTS_COLORS = ['3b4a63', '2f3640', '4b3a2f', '5a6270', '263a5a'];

type DifficultySetup = {
	suspectCount: number;
	/** How many clues the case has. Every one of them is needed to solve it. */
	clueCount: number;
	/**
	 * No giveaways: no trait value is worn by only one person, and the culprit is not the
	 * person that matches the majority of the lineup best. Otherwise the culprit can be
	 * found without reading a single clue ("the only blue shirt is innocent").
	 */
	avoidGiveaways: boolean;
};

export const DIFFICULTY_SETUP: Record<LineupDifficulty, DifficultySetup> = {
	[LineupDifficulty.EASY]: { suspectCount: 4, clueCount: 3, avoidGiveaways: false },
	[LineupDifficulty.NORMAL]: { suspectCount: 5, clueCount: 3, avoidGiveaways: true },
	[LineupDifficulty.HARD]: { suspectCount: 6, clueCount: 4, avoidGiveaways: true },
};

/** How often a lineup is drawn before the best attempt is taken. */
const LINEUP_ATTEMPTS = 400;

/** Small deterministic random number generator (mulberry32), so a case can be replayed from its seed. */
export class SeededRandom {
	private state: number;

	constructor(seed: number) {
		this.state = seed >>> 0;
	}

	/** A float in [0, 1). */
	next(): number {
		this.state = (this.state + 0x6d2b79f5) >>> 0;
		const a = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
		const b = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
		return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
	}

	/** An integer in [min, max]. */
	int(min: number, max: number): number {
		return min + Math.floor(this.next() * (max - min + 1));
	}

	pick<T>(items: readonly T[]): T {
		return items[Math.floor(this.next() * items.length)] as T;
	}

	shuffle<T>(items: readonly T[]): T[] {
		const copy = [...items];
		for (const index of [...copy.keys()].reverse()) {
			const swapIndex = Math.floor(this.next() * (index + 1));
			const current = copy[index] as T;
			copy[index] = copy[swapIndex] as T;
			copy[swapIndex] = current;
		}
		return copy;
	}
}

function enumValues<T extends string>(enumObject: Record<string, T>): T[] {
	return Object.values(enumObject);
}

function randomTraits(random: SeededRandom): SuspectTraits {
	return {
		heightCm: randomHeightAround(random, random.pick(HEIGHT_STEPS_CM)),
		// The culprit always has hair: a bald head would hide the hair color in the camera picture.
		hairStyle: random.pick(enumValues(HairStyle).filter((style) => style !== HairStyle.BALD)),
		hairColor: random.pick(enumValues(HairColor)),
		glasses: random.next() < 0.5,
		facialHair: random.pick(enumValues(FacialHair)),
		outfit: random.pick(enumValues(Outfit)),
		outfitColor: random.pick(enumValues(OutfitColor)),
	};
}

function differentHeight(random: SeededRandom, heightCm: number): number {
	return randomHeightAround(random, pickOther(random, HEIGHT_STEPS_CM, getHeightStepCm(heightCm)));
}

function pickOther<T>(random: SeededRandom, values: readonly T[], current: T): T {
	return random.pick(values.filter((value) => value !== current));
}

/** Returns a copy of the traits where exactly the given trait has a different value. */
export function changeTrait(random: SeededRandom, traits: SuspectTraits, trait: TraitKey): SuspectTraits {
	switch (trait) {
		case 'heightCm':
			return { ...traits, heightCm: differentHeight(random, traits.heightCm) };
		case 'hairStyle':
			return { ...traits, hairStyle: pickOther(random, enumValues(HairStyle), traits.hairStyle) };
		case 'hairColor':
			return { ...traits, hairColor: pickOther(random, enumValues(HairColor), traits.hairColor) };
		case 'glasses':
			return { ...traits, glasses: !traits.glasses };
		case 'facialHair':
			return { ...traits, facialHair: pickOther(random, enumValues(FacialHair), traits.facialHair) };
		case 'outfit':
			return { ...traits, outfit: pickOther(random, enumValues(Outfit), traits.outfit) };
		case 'outfitColor':
			return { ...traits, outfitColor: pickOther(random, enumValues(OutfitColor), traits.outfitColor) };
	}
}

/**
 * Whether a suspect matches the culprit in the given trait, the way a player can see it.
 * Heights count as equal when they belong to the same height step. A bald suspect shows
 * no hair color, so a hair color clue rules a bald suspect out as well.
 */
export function matchesTrait(suspect: SuspectTraits, culprit: SuspectTraits, trait: TraitKey): boolean {
	if (trait === 'heightCm') {
		return getHeightStepCm(suspect.heightCm) === getHeightStepCm(culprit.heightCm);
	}
	if (trait === 'hairColor' && suspect.hairStyle === HairStyle.BALD) {
		return false;
	}
	return suspect[trait] === culprit[trait];
}

/** The traits in which a suspect visibly differs from the culprit, i.e. the reasons it is innocent. */
export function getContradictions(suspect: SuspectTraits, culprit: SuspectTraits): TraitKey[] {
	return ALL_TRAITS.filter((trait) => !matchesTrait(suspect, culprit, trait));
}

function traitSignature(traits: SuspectTraits): string {
	return ALL_TRAITS.map((trait) => (trait === 'heightCm' ? String(getHeightStepCm(traits.heightCm)) : String(traits[trait]))).join('|');
}

/**
 * The value of a trait as a player sees it in the lineup. A bald head shows no hair color,
 * a height is only told apart by its step.
 */
function visibleValue(traits: SuspectTraits, trait: TraitKey): string {
	if (trait === 'hairColor' && traits.hairStyle === HairStyle.BALD) {
		return 'none';
	}
	if (trait === 'heightCm') {
		return String(getHeightStepCm(traits.heightCm));
	}
	return String(traits[trait]);
}

/** Whether two people look the same in a trait. */
function looksAlike(a: SuspectTraits, b: SuspectTraits, trait: TraitKey): boolean {
	return visibleValue(a, trait) === visibleValue(b, trait);
}

/** How many other people in the lineup look the same as this person in the trait. */
function countLookalikes(lineup: readonly SuspectTraits[], index: number, trait: TraitKey): number {
	const person = lineup[index] as SuspectTraits;
	return lineup.filter((other, otherIndex) => otherIndex !== index && looksAlike(person, other, trait)).length;
}

/**
 * How easy it is to guess the culprit (index 0) without any clue. 0 means no giveaway.
 * Counts every trait value only one person has (that person is obviously innocent) and adds
 * a penalty when the culprit is the one person closest to the majority of the lineup.
 */
export function getGiveawayScore(lineup: readonly SuspectTraits[]): number {
	const uniqueValues = lineup.reduce(
		(sum, _person, index) => sum + ALL_TRAITS.filter((trait) => countLookalikes(lineup, index, trait) === 0).length,
		0,
	);
	const commonness = lineup.map((_person, index) => ALL_TRAITS.reduce((sum, trait) => sum + countLookalikes(lineup, index, trait), 0));
	const culpritCommonness = commonness[0] as number;
	const culpritStandsOut = commonness.slice(1).every((value) => value < culpritCommonness);
	return uniqueValues + (culpritStandsOut ? 1 : 0);
}

/** Whether the given traits alone already leave only the culprit (index 0). */
function solvedBy(lineup: readonly SuspectTraits[], traits: readonly TraitKey[]): boolean {
	const culprit = lineup[0] as SuspectTraits;
	return lineup.slice(1).every((person) => traits.some((trait) => !matchesTrait(person, culprit, trait)));
}

/** Whether the case needs every clue: without any single one of them more than one suspect is left. */
export function needsEveryClue(lineup: readonly SuspectTraits[], clueTraits: readonly TraitKey[]): boolean {
	return solvedBy(lineup, clueTraits) && clueTraits.every((left) => !solvedBy(lineup, clueTraits.filter((trait) => trait !== left)));
}

/** Values a trait can take when it is no clue, e.g. every outfit color. Bald is left out, it would hide the hair color. */
function freeValues(trait: TraitKey): readonly (string | number | boolean)[] {
	switch (trait) {
		case 'heightCm':
			return HEIGHT_STEPS_CM;
		case 'hairStyle':
			return enumValues(HairStyle).filter((style) => style !== HairStyle.BALD);
		case 'hairColor':
			return enumValues(HairColor);
		case 'glasses':
			return [true, false];
		case 'facialHair':
			return enumValues(FacialHair);
		case 'outfit':
			return enumValues(Outfit);
		case 'outfitColor':
			return enumValues(OutfitColor);
	}
}

/**
 * The clue traits: at least one from the camera and one from a witness, so both kinds of clue matter.
 */
function pickClueTraits(random: SeededRandom, clueCount: number): TraitKey[] {
	const camera = random.pick(CAMERA_TRAITS);
	const witness = random.pick(WITNESS_TRAITS);
	const rest = random.shuffle(ALL_TRAITS.filter((trait) => trait !== camera && trait !== witness));
	return [camera, witness, ...rest].slice(0, clueCount);
}

type LineupPlan = { lineup: SuspectTraits[]; clueTraits: TraitKey[] };

/**
 * One random lineup, culprit first. For every clue trait one innocent differs from the
 * culprit only in that trait, so that clue is needed. The other innocents differ in several
 * clue traits. Every clue trait has one shared other value, so a look is never worn by one
 * person alone. Traits without a clue are split into two groups that both hold at least two
 * people, the culprit included.
 */
function drawLineup(random: SeededRandom, setup: DifficultySetup): LineupPlan {
	const clueTraits = pickClueTraits(random, setup.clueCount);
	const base = randomTraits(random);
	const decoy = clueTraits.reduce((current, trait) => changeTrait(random, current, trait), base);
	const innocentCount = setup.suspectCount - 1;
	const singleDifferences = clueTraits.map((trait) => [trait]);
	const multiDifferences = Array.from({ length: Math.max(0, innocentCount - clueTraits.length) }, () =>
		random.shuffle(clueTraits).slice(0, random.int(2, clueTraits.length)),
	);
	const differences = [...singleDifferences, ...multiDifferences].slice(0, innocentCount);
	const planned = [base, ...differences.map((changed) => changed.reduce<SuspectTraits>((current, trait) => ({ ...current, [trait]: decoy[trait] }), base))];

	const freeTraits = ALL_TRAITS.filter((trait) => !clueTraits.includes(trait));
	const lineup = freeTraits.reduce((current, trait) => {
		const [first, second] = random.shuffle(freeValues(trait));
		const order = random.shuffle(current.map((_person, index) => index));
		const firstGroupSize = random.int(2, current.length - 2);
		return current.map((person, index) => ({ ...person, [trait]: order.indexOf(index) < firstGroupSize ? first : second }));
	}, planned);
	return { lineup, clueTraits };
}

/** How bad a drawn lineup is, 0 is perfect. Broken rules (not every clue needed, twins) are never taken. */
function rateLineup(plan: LineupPlan, setup: DifficultySetup): number {
	const signatures = new Set(plan.lineup.map(traitSignature));
	if (signatures.size !== plan.lineup.length || !needsEveryClue(plan.lineup, plan.clueTraits)) {
		return Number.POSITIVE_INFINITY;
	}
	return setup.avoidGiveaways ? getGiveawayScore(plan.lineup) : 0;
}

function createLineupPlan(random: SeededRandom, setup: DifficultySetup): LineupPlan {
	const best = { plan: null as LineupPlan | null, score: Number.POSITIVE_INFINITY };
	for (const _attempt of Array.from({ length: LINEUP_ATTEMPTS })) {
		const plan = drawLineup(random, setup);
		const score = rateLineup(plan, setup);
		if (score === 0) {
			return plan;
		}
		if (score < best.score || best.plan === null) {
			best.plan = plan;
			best.score = score;
		}
	}
	return best.plan as LineupPlan;
}

function formatCameraTime(random: SeededRandom): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${pad(random.int(0, 4))}:${pad(random.int(0, 59))}:${pad(random.int(0, 59))}`;
}

export function createLineupCase(params: { seed: number; difficulty: LineupDifficulty }): LineupCaseData {
	const random = new SeededRandom(params.seed);
	const setup = DIFFICULTY_SETUP[params.difficulty];
	const plan = createLineupPlan(random, setup);
	// Everyone of the same height step gets their own few centimeters, so the lineup looks natural.
	const [culpritTraits, ...innocentTraits] = plan.lineup.map((traits) => ({ ...traits, heightCm: randomHeightAround(random, getHeightStepCm(traits.heightCm)) })) as [
		SuspectTraits,
		...SuspectTraits[],
	];

	const names = random.shuffle(SUSPECT_NAMES);
	const lineupTraits = random.shuffle([culpritTraits, ...innocentTraits]);
	const suspects: Suspect[] = lineupTraits.map((traits, index) => ({
		id: `suspect-${index}`,
		letter: SUSPECT_LETTERS[index] as string,
		name: names[index] as string,
		traits,
		skinColor: random.pick(SKIN_COLORS),
		pantsColor: random.pick(PANTS_COLORS),
		smiling: random.next() < 0.5,
	}));
	const culpritIndex = lineupTraits.indexOf(culpritTraits);
	const witnesses = random.shuffle(WITNESS_NAMES);
	const clues: WitnessClue[] = random.shuffle(plan.clueTraits).map((trait) => {
		const source: ClueSource = CAMERA_TRAITS.includes(trait) ? 'camera' : 'witness';
		return {
			trait,
			source,
			witnessName: source === 'witness' ? (witnesses[WITNESS_TRAITS.indexOf(trait)] as string) : '',
		};
	});

	return {
		seed: params.seed,
		difficulty: params.difficulty,
		caseType: random.pick(enumValues(CaseType)),
		suspects,
		culpritId: `suspect-${culpritIndex}`,
		clues,
		cameraTime: formatCameraTime(random),
	};
}

export function getCulprit(lineupCase: LineupCaseData): Suspect {
	return lineupCase.suspects.find((suspect) => suspect.id === lineupCase.culpritId) as Suspect;
}

/**
 * Suspects that still match the given clues (by trait). With every clue only the culprit is left.
 */
export function getRemainingSuspects(lineupCase: LineupCaseData, knownTraits: readonly TraitKey[]): Suspect[] {
	const culprit = getCulprit(lineupCase).traits;
	return lineupCase.suspects.filter((suspect) => knownTraits.every((trait) => matchesTrait(suspect.traits, culprit, trait)));
}

/** Points for a solved case by difficulty. All witness statements are free. */
export const SCORE_BY_DIFFICULTY: Record<LineupDifficulty, number> = {
	[LineupDifficulty.EASY]: 50,
	[LineupDifficulty.NORMAL]: 75,
	[LineupDifficulty.HARD]: 100,
};

/** Points for a solved case. */
export function getScore(difficulty: LineupDifficulty): number {
	return SCORE_BY_DIFFICULTY[difficulty];
}

export function createRandomSeed(): number {
	return Math.floor(Math.random() * 2_000_000_000);
}
