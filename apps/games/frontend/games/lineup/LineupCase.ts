/**
 * LineupCase.ts – the puzzle logic of the crime game "Wer war's?" (lineup).
 *
 * A case is a small logic puzzle: a lineup of suspects in a row and a handful of clues. Only
 * the culprit matches every clue, and every clue is needed for that. On harder cases the clues
 * are indirect: what the culprit did not wear, who stands next to the culprit in the row, who
 * is taller or smaller, either this or that. A single clue rules out only a few people, so the
 * player has to combine them like in a logic puzzle.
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

/** Traits only witnesses can tell. */
export const WITNESS_TRAITS: readonly TraitKey[] = ['facialHair', 'outfit', 'outfitColor'];

export const ALL_TRAITS: readonly TraitKey[] = [...CAMERA_TRAITS, ...WITNESS_TRAITS];

/** Traits a clue can name as a look ("with glasses", "in red"). The height has its own clues. */
export type FeatureTrait = Exclude<TraitKey, 'heightCm'>;

export const FEATURE_TRAITS: readonly FeatureTrait[] = ['hairStyle', 'hairColor', 'glasses', 'facialHair', 'outfit', 'outfitColor'];

/** One look, e.g. glasses "true" or outfit color "red". The value is always a string. */
export type Feature = { trait: FeatureTrait; value: string };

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

export enum ClueKind {
	/** The culprit had the look. */
	HAS = 'has',
	/** The culprit did not have the look. */
	HAS_NOT = 'hasNot',
	/** The culprit is about this tall. */
	HEIGHT = 'height',
	/** Right next to the culprit in the row stands someone with the look. */
	NEXT_TO = 'nextTo',
	/** Right next to the culprit in the row stands nobody with the look. */
	NOT_NEXT_TO = 'notNextTo',
	/** The culprit is taller than another suspect. */
	TALLER_THAN = 'tallerThan',
	/** The culprit is smaller than another suspect. */
	SHORTER_THAN = 'shorterThan',
	/** The culprit stands at one end of the row. */
	AT_EDGE = 'atEdge',
	/** The culprit does not stand at an end of the row. */
	NOT_AT_EDGE = 'notAtEdge',
	/** The culprit had exactly one of two looks. */
	EITHER_OR = 'eitherOr',
}

/** Clues that compare the culprit with the others or the row instead of naming a look directly. */
export const RELATION_KINDS: readonly ClueKind[] = [ClueKind.NEXT_TO, ClueKind.NOT_NEXT_TO, ClueKind.TALLER_THAN, ClueKind.SHORTER_THAN, ClueKind.EITHER_OR];

/** Where a clue comes from: the surveillance camera, a witness, or the notes of the investigation. */
export type ClueSource = 'camera' | 'witness' | 'notes';

export type LineupClue = {
	/** Stable id within the case, e.g. "clue-2". */
	id: string;
	kind: ClueKind;
	source: ClueSource;
	/** Name of the witness, empty for camera clues and notes. */
	witnessName: string;
	feature?: Feature;
	/** The second look of an either or clue. */
	otherFeature?: Feature;
	/** The suspect a height comparison refers to. */
	otherSuspectId?: string;
	/** Height step of a height clue, e.g. 180. */
	heightCm?: number;
};

export type LineupCaseData = {
	seed: number;
	difficulty: LineupDifficulty;
	caseType: CaseType;
	suspects: Suspect[];
	culpritId: string;
	clues: LineupClue[];
	/** Time stamp shown in camera clues, e.g. "01:48:12". */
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

/** The height step a person belongs to, e.g. 178 cm is about 180 cm. This is what the clues compare. */
export function getHeightStepCm(heightCm: number): number {
	return Math.round(heightCm / 10) * 10;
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
	minClues: number;
	maxClues: number;
	/** Kinds of clue the difficulty may use. */
	kinds: readonly ClueKind[];
	/** How many clues may name the culprit's look or height directly (HAS, HEIGHT). */
	maxDirectClues: number;
	/** How many clues at least compare with the others or the row (see RELATION_KINDS). */
	minRelationClues: number;
	/** How many suspects a single clue may rule out at most. Lower means more combining. */
	maxRuledOutPerClue: number;
};

export const DIFFICULTY_SETUP: Record<LineupDifficulty, DifficultySetup> = {
	[LineupDifficulty.EASY]: {
		suspectCount: 4,
		minClues: 3,
		maxClues: 3,
		kinds: [ClueKind.HAS, ClueKind.HAS_NOT, ClueKind.HEIGHT],
		maxDirectClues: 3,
		minRelationClues: 0,
		maxRuledOutPerClue: 3,
	},
	[LineupDifficulty.NORMAL]: {
		suspectCount: 5,
		minClues: 3,
		maxClues: 4,
		kinds: [ClueKind.HAS, ClueKind.HAS_NOT, ClueKind.HEIGHT, ClueKind.NEXT_TO, ClueKind.TALLER_THAN, ClueKind.SHORTER_THAN, ClueKind.AT_EDGE, ClueKind.NOT_AT_EDGE],
		maxDirectClues: 1,
		minRelationClues: 1,
		maxRuledOutPerClue: 3,
	},
	[LineupDifficulty.HARD]: {
		// Not more: the row must fit in one line on a phone, otherwise "next to" gets ambiguous.
		suspectCount: 6,
		minClues: 4,
		maxClues: 5,
		kinds: [
			ClueKind.HAS_NOT,
			ClueKind.NEXT_TO,
			ClueKind.NOT_NEXT_TO,
			ClueKind.TALLER_THAN,
			ClueKind.SHORTER_THAN,
			ClueKind.AT_EDGE,
			ClueKind.NOT_AT_EDGE,
			ClueKind.EITHER_OR,
		],
		maxDirectClues: 0,
		minRelationClues: 3,
		maxRuledOutPerClue: 2,
	},
};

/** How many lineups are drawn before the best one is taken. */
const LINEUP_ATTEMPTS = 300;
/** How many clue sets are tried on one lineup. */
const CLUE_SET_ATTEMPTS = 40;
/** How many either or pairs are considered per lineup. */
const EITHER_OR_CANDIDATES = 40;
/** At most this many clues of one kind, so a case mixes kinds of clue. */
const MAX_CLUES_OF_ONE_KIND = 2;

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

function randomHeightAround(random: SeededRandom, stepCm: number): number {
	return stepCm + random.int(-HEIGHT_JITTER_CM, HEIGHT_JITTER_CM);
}

function randomTraits(random: SeededRandom): SuspectTraits {
	return {
		heightCm: randomHeightAround(random, random.pick(HEIGHT_STEPS_CM)),
		// Bald heads are rare, so hair clues stay useful.
		hairStyle: random.next() < 0.1 ? HairStyle.BALD : random.pick(enumValues(HairStyle).filter((style) => style !== HairStyle.BALD)),
		hairColor: random.pick(enumValues(HairColor)),
		glasses: random.next() < 0.5,
		facialHair: random.pick(enumValues(FacialHair)),
		outfit: random.pick(enumValues(Outfit)),
		outfitColor: random.pick(enumValues(OutfitColor)),
	};
}

/** The value of a trait as a player sees it. A bald head shows no hair color, heights only by their step. */
export function visibleValue(traits: SuspectTraits, trait: TraitKey): string {
	if (trait === 'hairColor' && traits.hairStyle === HairStyle.BALD) {
		return 'none';
	}
	if (trait === 'heightCm') {
		return String(getHeightStepCm(traits.heightCm));
	}
	return String(traits[trait]);
}

export function hasFeature(traits: SuspectTraits, feature: Feature): boolean {
	return visibleValue(traits, feature.trait) === feature.value;
}

/** Every look a clue may name. Missing looks like "no beard" or "without glasses" are only named positively. */
function allFeatures(): Feature[] {
	return [
		...enumValues(HairStyle).map((value) => ({ trait: 'hairStyle' as const, value })),
		...enumValues(HairColor).map((value) => ({ trait: 'hairColor' as const, value })),
		{ trait: 'glasses', value: 'true' },
		{ trait: 'glasses', value: 'false' },
		...enumValues(FacialHair).map((value) => ({ trait: 'facialHair' as const, value })),
		...enumValues(Outfit).map((value) => ({ trait: 'outfit' as const, value })),
		...enumValues(OutfitColor).map((value) => ({ trait: 'outfitColor' as const, value })),
	];
}

/** Looks that are an absence. "Not without glasses" reads badly, so they are never negated. */
function isAbsence(feature: Feature): boolean {
	return (feature.trait === 'glasses' && feature.value === 'false') || (feature.trait === 'facialHair' && feature.value === FacialHair.NONE);
}

function isSameFeature(a: Feature, b: Feature): boolean {
	return a.trait === b.trait && a.value === b.value;
}

/** Whether the suspect at the index matches the clue, given the whole row. */
export function matchesClue(clue: LineupClue, row: readonly Suspect[], index: number): boolean {
	const suspect = row[index] as Suspect;
	const neighbors = [row[index - 1], row[index + 1]].filter((neighbor): neighbor is Suspect => neighbor !== undefined);
	const other = row.find((candidate) => candidate.id === clue.otherSuspectId);
	const step = getHeightStepCm(suspect.traits.heightCm);
	const feature = clue.feature as Feature;
	switch (clue.kind) {
		case ClueKind.HAS:
			return hasFeature(suspect.traits, feature);
		case ClueKind.HAS_NOT:
			return !hasFeature(suspect.traits, feature);
		case ClueKind.HEIGHT:
			return step === clue.heightCm;
		case ClueKind.NEXT_TO:
			return neighbors.some((neighbor) => hasFeature(neighbor.traits, feature));
		case ClueKind.NOT_NEXT_TO:
			return !neighbors.some((neighbor) => hasFeature(neighbor.traits, feature));
		case ClueKind.TALLER_THAN:
			return other !== undefined && other.id !== suspect.id && step > getHeightStepCm(other.traits.heightCm);
		case ClueKind.SHORTER_THAN:
			return other !== undefined && other.id !== suspect.id && step < getHeightStepCm(other.traits.heightCm);
		case ClueKind.AT_EDGE:
			return index === 0 || index === row.length - 1;
		case ClueKind.NOT_AT_EDGE:
			return index !== 0 && index !== row.length - 1;
		case ClueKind.EITHER_OR:
			return hasFeature(suspect.traits, feature) !== hasFeature(suspect.traits, clue.otherFeature as Feature);
	}
}

/** Ids of the suspects that match every given clue. With all clues of a case only the culprit is left. */
function remainingIds(row: readonly Suspect[], clues: readonly LineupClue[]): string[] {
	return row.filter((_suspect, index) => clues.every((clue) => matchesClue(clue, row, index))).map((suspect) => suspect.id);
}

/** Whether the clues leave only the culprit and every single clue is needed for that. */
export function needsEveryClue(row: readonly Suspect[], clues: readonly LineupClue[], culpritId: string): boolean {
	const solved = (subset: readonly LineupClue[]) => {
		const left = remainingIds(row, subset);
		return left.length === 1 && left[0] === culpritId;
	};
	return solved(clues) && clues.every((left) => !solved(clues.filter((clue) => clue !== left)));
}

function sourceOf(kind: ClueKind, features: readonly Feature[]): ClueSource {
	if (kind === ClueKind.HEIGHT) return 'camera';
	if (kind === ClueKind.HAS || kind === ClueKind.HAS_NOT || kind === ClueKind.EITHER_OR) {
		return features.every((feature) => CAMERA_TRAITS.includes(feature.trait)) ? 'camera' : 'witness';
	}
	return 'notes';
}

type ClueDraft = Omit<LineupClue, 'id' | 'source' | 'witnessName'>;

/** Every clue that is true for the culprit, in all kinds the difficulty allows. */
function candidateClues(random: SeededRandom, row: readonly Suspect[], culpritIndex: number, kinds: readonly ClueKind[]): ClueDraft[] {
	const culprit = row[culpritIndex] as Suspect;
	const features = allFeatures();
	const positiveFeatures = features.filter((feature) => !isAbsence(feature));
	const others = row.filter((_suspect, index) => index !== culpritIndex);
	// Hundreds of pairs are possible, a random few are enough and keep the search fast.
	const eitherOrPairs = kinds.includes(ClueKind.EITHER_OR)
		? random
				.shuffle(features.flatMap((feature, index) => features.slice(index + 1).filter((other) => other.trait !== feature.trait).map((other) => [feature, other] as const)))
				.slice(0, EITHER_OR_CANDIDATES)
		: [];
	const drafts: ClueDraft[] = [
		...features.map((feature) => ({ kind: ClueKind.HAS, feature })),
		...positiveFeatures.map((feature) => ({ kind: ClueKind.HAS_NOT, feature })),
		{ kind: ClueKind.HEIGHT, heightCm: getHeightStepCm(culprit.traits.heightCm) },
		...positiveFeatures.map((feature) => ({ kind: ClueKind.NEXT_TO, feature })),
		...positiveFeatures.map((feature) => ({ kind: ClueKind.NOT_NEXT_TO, feature })),
		...others.map((other) => ({ kind: ClueKind.TALLER_THAN, otherSuspectId: other.id })),
		...others.map((other) => ({ kind: ClueKind.SHORTER_THAN, otherSuspectId: other.id })),
		{ kind: ClueKind.AT_EDGE },
		{ kind: ClueKind.NOT_AT_EDGE },
		...eitherOrPairs.map(([feature, otherFeature]) => ({ kind: ClueKind.EITHER_OR, feature, otherFeature })),
	];
	const asClue = (draft: ClueDraft): LineupClue => ({ ...draft, id: '', source: 'notes', witnessName: '' });
	return drafts.filter((draft) => kinds.includes(draft.kind) && matchesClue(asClue(draft), row, culpritIndex));
}

/** The trait a clue is about, so a case does not ask about the same thing twice. */
function clueTopic(clue: ClueDraft): string {
	if (clue.kind === ClueKind.HEIGHT || clue.kind === ClueKind.TALLER_THAN || clue.kind === ClueKind.SHORTER_THAN) return 'height';
	if (clue.kind === ClueKind.AT_EDGE || clue.kind === ClueKind.NOT_AT_EDGE) return 'edge';
	if (clue.kind === ClueKind.EITHER_OR) return `${clue.feature?.trait}+${clue.otherFeature?.trait}`;
	return `${clue.kind === ClueKind.NEXT_TO || clue.kind === ClueKind.NOT_NEXT_TO ? 'neighbor' : 'self'}:${clue.feature?.trait}`;
}

function isDirect(clue: ClueDraft): boolean {
	return clue.kind === ClueKind.HAS || clue.kind === ClueKind.HEIGHT;
}

/**
 * Tries to find a set of clues on a fixed row: clues are added in random order while they
 * still rule someone out, then every clue that is not needed is dropped again.
 */
function findClueSet(random: SeededRandom, row: readonly Suspect[], culpritIndex: number, setup: DifficultySetup): ClueDraft[] | null {
	const culpritId = (row[culpritIndex] as Suspect).id;
	const asClue = (draft: ClueDraft): LineupClue => ({ ...draft, id: '', source: 'notes', witnessName: '' });
	const ruledOut = (draft: ClueDraft) => row.filter((_suspect, index) => !matchesClue(asClue(draft), row, index)).length;
	const pool = candidateClues(random, row, culpritIndex, setup.kinds).filter((draft) => {
		const count = ruledOut(draft);
		return count > 0 && count <= setup.maxRuledOutPerClue;
	});
	for (const _attempt of Array.from({ length: CLUE_SET_ATTEMPTS })) {
		const chosen = random.shuffle(pool).reduce<ClueDraft[]>((current, draft) => {
			const before = remainingIds(row, current.map(asClue)).length;
			const sameTopic = current.some((clue) => clueTopic(clue) === clueTopic(draft));
			const directCount = current.filter(isDirect).length;
			const sameKindCount = current.filter((clue) => clue.kind === draft.kind).length;
			if (before === 1 || sameTopic || sameKindCount >= MAX_CLUES_OF_ONE_KIND || (isDirect(draft) && directCount >= setup.maxDirectClues)) return current;
			const after = remainingIds(row, [...current, draft].map(asClue)).length;
			return after < before ? [...current, draft] : current;
		}, []);
		const pruned = random.shuffle(chosen).reduce<ClueDraft[]>((current, draft) => {
			const without = current.filter((clue) => clue !== draft);
			const left = remainingIds(row, without.map(asClue));
			return left.length === 1 && left[0] === culpritId ? without : current;
		}, chosen);
		const relationCount = pruned.filter((clue) => RELATION_KINDS.includes(clue.kind)).length;
		const fits =
			pruned.length >= setup.minClues &&
			pruned.length <= setup.maxClues &&
			relationCount >= setup.minRelationClues &&
			needsEveryClue(row, pruned.map(asClue), culpritId);
		if (fits) {
			return pruned;
		}
	}
	return null;
}

function signature(traits: SuspectTraits): string {
	return ALL_TRAITS.map((trait) => visibleValue(traits, trait)).join('|');
}

function drawRow(random: SeededRandom, suspectCount: number): Suspect[] {
	const names = random.shuffle(SUSPECT_NAMES);
	const traits = Array.from({ length: LINEUP_ATTEMPTS }).reduce<SuspectTraits[]>((current) => {
		if (current.length >= suspectCount) return current;
		const next = randomTraits(random);
		return current.some((existing) => signature(existing) === signature(next)) ? current : [...current, next];
	}, []);
	return traits.map((suspectTraits, index) => ({
		id: `suspect-${index}`,
		letter: SUSPECT_LETTERS[index] as string,
		name: names[index] as string,
		traits: suspectTraits,
		skinColor: random.pick(SKIN_COLORS),
		pantsColor: random.pick(PANTS_COLORS),
		smiling: random.next() < 0.5,
	}));
}

function formatCameraTime(random: SeededRandom): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${pad(random.int(0, 4))}:${pad(random.int(0, 59))}:${pad(random.int(0, 59))}`;
}

type Puzzle = { row: Suspect[]; culpritIndex: number; clues: ClueDraft[] };

function createPuzzle(random: SeededRandom, setup: DifficultySetup): Puzzle {
	for (const _attempt of Array.from({ length: LINEUP_ATTEMPTS })) {
		const row = drawRow(random, setup.suspectCount);
		const culpritIndex = random.int(0, row.length - 1);
		const clues = findClueSet(random, row, culpritIndex, setup);
		if (clues) {
			return { row, culpritIndex, clues };
		}
	}
	throw new Error('[LineupCase] No puzzle found, the difficulty setup is too strict');
}

export function createLineupCase(params: { seed: number; difficulty: LineupDifficulty }): LineupCaseData {
	const random = new SeededRandom(params.seed);
	const setup = DIFFICULTY_SETUP[params.difficulty];
	const puzzle = createPuzzle(random, setup);
	const witnesses = random.shuffle(WITNESS_NAMES);
	const clues: LineupClue[] = random.shuffle(puzzle.clues).map((draft, index) => {
		const source = sourceOf(draft.kind, [draft.feature, draft.otherFeature].filter((feature): feature is Feature => feature !== undefined));
		return { ...draft, id: `clue-${index}`, source, witnessName: source === 'witness' ? (witnesses[index % witnesses.length] as string) : '' };
	});
	return {
		seed: params.seed,
		difficulty: params.difficulty,
		caseType: random.pick(enumValues(CaseType)),
		suspects: puzzle.row,
		culpritId: (puzzle.row[puzzle.culpritIndex] as Suspect).id,
		clues,
		cameraTime: formatCameraTime(random),
	};
}

export function getCulprit(lineupCase: LineupCaseData): Suspect {
	return lineupCase.suspects.find((suspect) => suspect.id === lineupCase.culpritId) as Suspect;
}

/** Suspects that still match the given clues. With every clue only the culprit is left. */
export function getRemainingSuspects(lineupCase: LineupCaseData, clueIds: readonly string[]): Suspect[] {
	const clues = lineupCase.clues.filter((clue) => clueIds.includes(clue.id));
	const ids = remainingIds(lineupCase.suspects, clues);
	return lineupCase.suspects.filter((suspect) => ids.includes(suspect.id));
}

/** The clues a suspect does not match, i.e. the reasons it is innocent. Empty for the culprit. */
export function getRuledOutBy(lineupCase: LineupCaseData, suspectId: string): LineupClue[] {
	const index = lineupCase.suspects.findIndex((suspect) => suspect.id === suspectId);
	return lineupCase.clues.filter((clue) => !matchesClue(clue, lineupCase.suspects, index));
}

/** Points for a solved case by difficulty. */
export const SCORE_BY_DIFFICULTY: Record<LineupDifficulty, number> = {
	[LineupDifficulty.EASY]: 50,
	[LineupDifficulty.NORMAL]: 100,
	[LineupDifficulty.HARD]: 200,
};

/** Points for a solved case. */
export function getScore(difficulty: LineupDifficulty): number {
	return SCORE_BY_DIFFICULTY[difficulty];
}

export function createRandomSeed(): number {
	return Math.floor(Math.random() * 2_000_000_000);
}
