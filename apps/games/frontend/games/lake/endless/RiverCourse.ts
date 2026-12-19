/**
 * RiverCourse.ts – the course of the endless river: where the water runs, how wide it is, how high
 * its surface lies, and where it splits. Pure logic without graphics, so it can be tested on its own.
 * The scene in the lake game's addon (`apps/games/scripts/sierra-addon`) builds terrain, water, trees
 * and rocks along it while the kayak paddles.
 *
 * The river is built from pieces, one after the other, from a seed:
 * - straight: a calm stretch with a little wobble
 * - bend: a curve of 20 to 50 degrees
 * - lbend: a tight curve, almost a right angle
 * - chute: narrow and steep, the water drops several metres over a short distance
 * - fall: a waterfall, 3 to 9 m down over 3 m
 * - island: the river widens and flows on both sides of an island, then joins again
 * - fork: the river splits into two arms. The kayak picks one, the other one ends out of sight.
 *
 * Downstream is +z. The heading stays within ±80 degrees of +z, so the river never turns back and
 * never crosses itself: every channel is a function of z.
 */

export type PieceKind = 'straight' | 'bend' | 'lbend' | 'chute' | 'fall' | 'island' | 'fork';

/** One metre of a channel. */
export type RiverSample = {
	/** Distance along the channel from the start of the course, in metres. */
	s: number;
	x: number;
	z: number;
	/** Direction of flow in radians, 0 is +z, positive turns towards +x. */
	heading: number;
	/** Half the width of the water. */
	half: number;
	/** Height of the water surface. */
	level: number;
	/** Half width of an island in the middle of the channel, 0 without one. */
	island: number;
	kind: PieceKind;
};

export type RiverChannel = {
	id: number;
	samples: RiverSample[];
	/** A fork arm the kayak did not take: it stops after a while and is not continued. */
	ended: boolean;
};

export type RiverFork = {
	/** Distance along the channel where the arms part. */
	s: number;
	from: number;
	arms: [number, number];
	chosen: number | null;
};

const STEP = 1;
const MAX_HEADING = (80 * Math.PI) / 180;
/** Arms of a fork are built this far ahead before the kayak has to pick one. */
const FORK_ARM_LENGTH = 150;
/** After this many metres in one arm the choice is made. */
const FORK_COMMIT = 28;

/** Small, fast, repeatable random numbers (mulberry32). */
export class SeededRandom {
	private readonly state: { value: number };

	constructor(seed: number) {
		this.state = { value: seed >>> 0 };
	}

	next(): number {
		this.state.value = (this.state.value + 0x6d2b79f5) >>> 0;
		const a = Math.imul(this.state.value ^ (this.state.value >>> 15), 1 | this.state.value);
		const b = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
		return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
	}

	between(low: number, high: number): number {
		return low + (high - low) * this.next();
	}

	sign(): number {
		return this.next() < 0.5 ? -1 : 1;
	}
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const ease = (t: number) => t * t * (3 - 2 * t);

type Piece = {
	kind: PieceKind;
	length: number;
	turn: number;
	drop: number;
	/** Half width at the end of the piece. */
	half: number;
	island: number;
	/** No meander: the pool below a waterfall runs straight. */
	calm?: boolean;
};

/** The pieces that may follow, weighted. Steeper pieces become more frequent further down. */
function pickKind(random: SeededRandom, s: number, last: PieceKind): PieceKind {
	const hard = clamp(s / 3000, 0, 1);
	const weights: [PieceKind, number][] = [
		['straight', last === 'straight' ? 0 : 1.2],
		['bend', 5],
		['lbend', 1.6 + hard],
		['chute', last === 'chute' ? 1.4 : 3.4 + hard * 1.5],
		['fall', last === 'fall' ? 0 : 0.8 + hard],
		['island', last === 'island' || last === 'fork' ? 0 : 0.9],
		['fork', last === 'fork' || last === 'island' || s < 250 ? 0 : 0.8],
	];
	const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
	const roll = random.next() * total;
	const found = weights.reduce<{ kind: PieceKind | null; left: number }>(
		(state, [kind, weight]) => (state.kind || state.left >= weight ? { kind: state.kind, left: state.left - weight } : { kind, left: 0 }),
		{ kind: null, left: roll },
	);
	return found.kind ?? 'straight';
}

/** The pool below a waterfall: short, nearly straight and almost flat. */
function planOutrun(random: SeededRandom, last: RiverSample): Piece {
	const deg = Math.PI / 180;
	return { kind: 'straight', length: random.between(18, 28), turn: random.between(-4, 4) * deg, drop: random.between(0.05, 0.2), half: last.half, island: 0, calm: true };
}

/** Turns towards the middle when the river already points far to one side. */
function turnTowardsMiddle(random: SeededRandom, heading: number, size: number): number {
	const away = Math.abs(heading) > 0.6 ? -Math.sign(heading) : random.sign();
	const wanted = heading + away * size;
	return clamp(wanted, -MAX_HEADING, MAX_HEADING) - heading;
}

function planPiece(random: SeededRandom, kind: PieceKind, last: RiverSample): Piece {
	const baseHalf = clamp(last.half + random.between(-1.2, 1.2), 6.5, 11);
	const deg = Math.PI / 180;
	switch (kind) {
		case 'bend':
			return { kind, length: random.between(30, 60), turn: turnTowardsMiddle(random, last.heading, random.between(30, 65) * deg), drop: random.between(0.2, 0.8), half: baseHalf, island: 0 };
		case 'lbend':
			return { kind, length: random.between(24, 34), turn: turnTowardsMiddle(random, last.heading, random.between(65, 85) * deg), drop: random.between(0.3, 1), half: clamp(baseHalf - 1, 6, 9), island: 0 };
		case 'chute':
			return { kind, length: random.between(35, 60), turn: random.between(-12, 12) * deg, drop: random.between(3, 7), half: clamp(baseHalf * 0.6, 4.5, 6.5), island: 0 };
		case 'fall':
			return { kind, length: 3, turn: 0, drop: random.between(3, 9), half: baseHalf, island: 0 };
		case 'island':
			return { kind, length: random.between(70, 120), turn: random.between(-15, 15) * deg, drop: random.between(0.3, 1.2), half: baseHalf, island: random.between(4, 8) };
		case 'fork':
			return { kind, length: 0, turn: 0, drop: 0, half: baseHalf, island: 0 };
		default:
			return { kind: 'straight', length: random.between(20, 40), turn: random.between(-20, 20) * deg, drop: random.between(0.1, 0.5), half: baseHalf, island: 0 };
	}
}

/** The river's widening and narrowing at a distance along it, as a factor around 1. */
function widthWave(s: number): number {
	return 1 + 0.26 * Math.sin(s / 43 + 0.4) + 0.1 * Math.sin(s / 17 + 2.1);
}

/** The meander's swing of the heading at a distance along the river, radians. */
function meander(s: number): number {
	return 0.24 * Math.sin(s / 31) + 0.11 * Math.sin(s / 13 + 1.7);
}

/** Samples of one piece, starting one metre after `last`. */
function buildPiece(piece: Piece, last: RiverSample): RiverSample[] {
	const count = Math.max(1, Math.round(piece.length / STEP));
	return Array.from({ length: count }).reduce<RiverSample[]>((samples, _, index) => {
		const previous = samples[samples.length - 1] ?? last;
		const t = (index + 1) / count;
		const t0 = index / count;
		// Like Sierra's river the water never runs dead straight: a meander swings through every piece.
		const s = last.s + (index + 1) * STEP;
		const heading = clamp(last.heading + piece.turn * ease(t) + (piece.calm ? 0 : meander(s) - meander(last.s)), -MAX_HEADING, MAX_HEADING);
		// A waterfall drops at once, a chute steadily, everything else gently.
		const dropShape = piece.kind === 'fall' ? (t >= 0.5 ? 1 : 0) - (t0 >= 0.5 ? 1 : 0) : ease(t) - ease(t0);
		// An island grows wider in the middle of its piece and the river widens around it.
		const island = piece.island * Math.sin(Math.PI * t) ** 0.8;
		// Like a real river it widens and narrows along the way, on top of the piece's own width.
		const breadth = clamp((last.half + (piece.half - last.half) * ease(t)) * (widthWave(s) / widthWave(last.s)), 3.5, 15);
		const half = breadth + island * 1.15;
		samples.push({
			s: previous.s + STEP,
			x: previous.x + Math.sin(heading) * STEP,
			z: previous.z + Math.cos(heading) * STEP,
			heading,
			half,
			level: previous.level - piece.drop * dropShape,
			island,
			kind: piece.kind,
		});
		return samples;
	}, []);
}

/**
 * The course, built on demand: `extend(s)` makes sure the chosen channel reaches at least `s`.
 * At a fork both arms are built ahead, `choose` (or `follow`) settles which one the river continues in.
 */
export class RiverCourse {
	readonly channels: RiverChannel[] = [];
	readonly forks: RiverFork[] = [];
	private readonly randoms = new Map<number, SeededRandom>();
	private readonly current: { channel: number; last: PieceKind };

	constructor(readonly seed: number) {
		const first: RiverSample = { s: 0, x: 0, z: 0, heading: 0, half: 8.5, level: 0, island: 0, kind: 'straight' };
		this.channels.push({ id: 0, samples: [first], ended: false });
		this.randoms.set(0, new SeededRandom(seed));
		this.current = { channel: 0, last: 'straight' };
		// A calm start.
		this.channels[0].samples.push(...buildPiece({ kind: 'straight', length: 60, turn: 0, drop: 0.2, half: 8.5, island: 0 }, first));
	}

	/** The channel the river continues in. */
	get mainChannel(): RiverChannel {
		return this.channels[this.current.channel];
	}

	/** The fork the kayak still has to decide, if any. */
	get openFork(): RiverFork | null {
		return this.forks.find((fork) => fork.chosen === null) ?? null;
	}

	/** Builds the course until the chosen channel reaches `s` (or an open fork waits for a choice). */
	extend(s: number): void {
		const guard = { pieces: 0 };
		while (!this.openFork && this.lastSample().s < s && guard.pieces < 500) {
			guard.pieces += 1;
			this.addPiece();
		}
	}

	private lastSample(): RiverSample {
		const samples = this.mainChannel.samples;
		return samples[samples.length - 1];
	}

	private random(channel: number): SeededRandom {
		const existing = this.randoms.get(channel);
		if (existing) return existing;
		const created = new SeededRandom(this.seed * 7919 + channel * 104729);
		this.randoms.set(channel, created);
		return created;
	}

	private addPiece(): void {
		const random = this.random(this.current.channel);
		const last = this.lastSample();
		if (this.current.last === 'fall') {
			// Below a waterfall the river always runs out in a short, calm straight before anything else (no fork, bend or rapid right at the foot).
			this.current.last = 'straight';
			this.mainChannel.samples.push(...buildPiece(planOutrun(random, last), last));
			return;
		}
		const kind = pickKind(random, last.s, this.current.last);
		this.current.last = kind;
		if (kind === 'fork') {
			this.addFork(random, last);
			return;
		}
		this.mainChannel.samples.push(...buildPiece(planPiece(random, kind, last), last));
	}

	/** Two arms part at an angle, each runs FORK_ARM_LENGTH metres before the kayak must pick one. */
	private addFork(random: SeededRandom, last: RiverSample): void {
		const spread = random.between(28, 40) * (Math.PI / 180);
		const ids: [number, number] = [this.channels.length, this.channels.length + 1];
		[-1, 1].forEach((side, index) => {
			const start: RiverSample = { ...last, kind: 'fork' };
			const target = clamp(last.heading + side * spread, -MAX_HEADING, MAX_HEADING);
			const half = clamp(last.half * 0.72, 5, 8);
			const arm = buildPiece({ kind: 'fork', length: FORK_ARM_LENGTH, turn: target - last.heading, drop: random.between(0.5, 2), half, island: 0 }, start);
			this.channels.push({ id: ids[index], samples: [start, ...arm], ended: false });
		});
		this.forks.push({ s: last.s, from: this.current.channel, arms: ids, chosen: null });
	}

	/** Settles an open fork: the river continues in `arm`, the other arm ends. */
	choose(arm: number): void {
		const fork = this.openFork;
		if (!fork || !fork.arms.includes(arm)) return;
		fork.chosen = arm;
		const other = fork.arms[0] === arm ? fork.arms[1] : fork.arms[0];
		this.channels[other].ended = true;
		this.current.channel = arm;
		this.current.last = 'fork';
	}

	/**
	 * Picks the arm of an open fork the kayak is in, once it is FORK_COMMIT metres past the split.
	 * Returns the arm it chose, or null.
	 */
	follow(x: number, z: number): number | null {
		const fork = this.openFork;
		if (!fork) return null;
		const distances = fork.arms.map((id) => this.nearest(this.channels[id], x, z));
		const closer = distances[0].distance <= distances[1].distance ? 0 : 1;
		if (distances[closer].sample.s - fork.s < FORK_COMMIT) return null;
		this.choose(fork.arms[closer]);
		return fork.arms[closer];
	}

	/** The sample of a channel closest to a point. Channels are functions of z: search near the right z. */
	nearest(channel: RiverChannel, x: number, z: number): { sample: RiverSample; distance: number } {
		const samples = channel.samples;
		const search = { low: 0, high: samples.length - 1 };
		while (search.low < search.high) {
			const middle = (search.low + search.high) >> 1;
			if (samples[middle].z < z) search.low = middle + 1;
			else search.high = middle;
		}
		// In a tight bend the closest sample can lie a good way along the channel.
		const from = clamp(search.low - 90, 0, samples.length - 1);
		const to = clamp(search.low + 90, 0, samples.length - 1);
		return samples.slice(from, to + 1).reduce(
			(best, sample) => {
				const distance = Math.hypot(sample.x - x, sample.z - z);
				return distance < best.distance ? { sample, distance } : best;
			},
			{ sample: samples[from], distance: Infinity },
		);
	}

	/** All channels with samples in a z range, for building the scene piece by piece. */
	channelsNear(z0: number, z1: number): RiverChannel[] {
		return this.channels.filter((channel) => channel.samples.some((sample) => sample.z >= z0 && sample.z <= z1));
	}
}
