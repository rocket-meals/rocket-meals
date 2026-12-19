/**
 * river-field.js – the ground of the endless river, as a height field over the course of
 * `RiverCourse` (apps/games/frontend/games/lake/endless/RiverCourse.ts).
 *
 * The profile follows Sierra's own valley (`sierra-water/src/world.js`, `ground`): the same noise, the
 * same scoured bed with a thalweg, the same gravel shelf at the waterline and the same bank that
 * steepens into rock. Instead of Sierra's fixed `center(z)`, `width(z)` and `level(z)` it reads the
 * nearest metre of any channel of the course, so it works for bends, forks and islands alike.
 *
 * Everything here is in course coordinates (metres, downstream is +z). The scene moves it into
 * Sierra's world.
 */
import { noise, smooth, clamp } from '../../../sierra-water/src/world.js';

const bell = (t) => Math.exp(-t * t);
/** Depth of the water over the rock sill at the lip of a waterfall, in metres. */
const SILL_DEPTH = 1.1;
const CELL = 8;
const FAR_CELL = 32;
/** Beyond this distance a point is far from every channel and only needs a coarse answer. */
const NEAR = 40;
/** Every n-th sample goes into the coarse index. */
const FAR_STRIDE = 4;
/** Bank levels of channel metres up to this much further away than the closest one are blended in. */
const BLEND = 24;

const key = (i, j) => i * 73856093 + j * 19349663;

/** Values along one channel that the ground needs and that depend on neighbouring metres. */
class ChannelInfo {
	constructor(channel) {
		this.channel = channel;
		/** Prefix sums of the water level, for the averaged level under a wide bank. */
		this.levelSums = [0];
		/** Rock shoulders beside a waterfall or a chute, in metres. */
		this.shoulder = [];
		/** 0 to 1: the rock sill at the lip of a waterfall, where the water runs shallow before it falls. */
		this.sill = [];
		/** Extra depth of the plunge pool below a fall. */
		this.pool = [];
		/** 0 calm, 1 inside a chute. */
		this.rapid = [];
		/** Whitewater on the surface, 0 to 1: chutes, waterfalls and the boil below them. */
		this.foam = [];
		this.done = 0;
	}

	update() {
		const samples = this.channel.samples;
		const from = this.done;
		samples.slice(from).forEach((sample) => this.levelSums.push(this.levelSums[this.levelSums.length - 1] + sample.level));
		// Falls and chutes influence the metres around them, up to 30 m away: recompute that tail.
		const start = Math.max(0, from - 30);
		// Metres within 12 m of the end still miss their neighbours ahead, they are redone next time.
		const drops = samples.slice(Math.max(0, start - 30)).flatMap((sample, offset) => {
			const index = Math.max(0, start - 30) + offset;
			const previous = samples[index - 1];
			const drop = previous ? previous.level - sample.level : 0;
			return drop > 1 ? [{ index, drop }] : [];
		});
		samples.slice(start).forEach((sample, offset) => {
			const index = start + offset;
			const near = drops.map(({ index: at, drop }) => ({ distance: index - at, drop }));
			// Share of chute metres around this one, so banks and bed change gradually.
			const window = samples.slice(Math.max(0, index - 12), index + 13);
			const chute = window.filter((other) => other.kind === 'chute').length / window.length;
			this.shoulder[index] = near.reduce((sum, { distance, drop }) => sum + drop * 0.9 * bell(distance / 11), 0) + 2.2 * chute;
			this.pool[index] = near.reduce((sum, { distance, drop }) => sum + Math.min(2.6, drop * 0.32) * bell((distance - 5) / 5), 0);
			this.sill[index] = near.reduce((most, { distance, drop }) => (distance <= -1 ? Math.max(most, Math.min(1, (drop - 1) / 2.5) * bell((distance + 1) / 2.5)) : most), 0);
			this.rapid[index] = chute;
			const falling = near.reduce((most, { distance, drop }) => Math.max(most, Math.min(1, drop / 3.5) * (distance >= -1 && distance <= 1 ? 1 : bell((distance - 3) / 7))), 0);
			this.foam[index] = Math.min(1, 0.62 * chute + falling);
		});
		this.done = samples.length;
	}

	/** Sum of the levels before a fractional index, linear between whole metres. */
	levelSumAt(position) {
		const count = this.channel.samples.length;
		const at = clamp(position, 0, count);
		const whole = Math.min(count - 1, Math.floor(at));
		return this.levelSums[whole] + (this.levelSums[whole + 1] - this.levelSums[whole]) * (at - whole);
	}

	/** Mean level within `radius` metres along the channel around a fractional index. */
	meanLevel(position, radius) {
		const count = this.channel.samples.length;
		const from = clamp(position - radius, 0, count - 1);
		const to = clamp(position + radius + 1, from + 1, count);
		return (this.levelSumAt(to) - this.levelSumAt(from)) / (to - from);
	}

	/** A value of a per metre list, linear between whole metres. */
	static between(list, position) {
		const whole = clamp(Math.floor(position), 0, list.length - 1);
		const next = Math.min(list.length - 1, whole + 1);
		return (list[whole] ?? 0) + ((list[next] ?? 0) - (list[whole] ?? 0)) * clamp(position - whole, 0, 1);
	}
}

export class RiverField {
	constructor(course) {
		this.course = course;
		this.infos = new Map();
		this.near = new Map();
		this.far = new Map();
		this.nearMemo = new Map();
		this.farMemo = new Map();
	}

	/** Takes in the samples the course has grown since the last call. */
	refresh() {
		const grown = this.course.channels.some((channel) => (this.infos.get(channel.id)?.done ?? 0) !== channel.samples.length);
		if (grown) {
			this.nearMemo.clear();
			this.farMemo.clear();
		}
		this.course.channels.forEach((channel) => {
			const info = this.infos.get(channel.id) ?? new ChannelInfo(channel);
			this.infos.set(channel.id, info);
			const from = info.done;
			if (from === channel.samples.length) return;
			channel.samples.slice(from).forEach((sample, offset) => {
				const index = from + offset;
				const entry = { channel: channel.id, index, x: sample.x, z: sample.z };
				const cell = key(Math.floor(sample.x / CELL), Math.floor(sample.z / CELL));
				this.near.set(cell, [...(this.near.get(cell) ?? []), entry]);
				if (index % FAR_STRIDE === 0) {
					const farCell = key(Math.floor(sample.x / FAR_CELL), Math.floor(sample.z / FAR_CELL));
					this.far.set(farCell, [...(this.far.get(farCell) ?? []), entry]);
				}
			});
			info.update();
		});
	}

	/**
	 * The metres of the channels that can be the closest one for some point of a cell: all entries in
	 * reach, minus those that are further from every point of the cell than another entry is from its
	 * farthest point. Usually a handful remain. Kept per cell until the course grows.
	 */
	candidates(index, cell, reach, i, j) {
		const memo = index === this.near ? this.nearMemo : this.farMemo;
		const id = `${i},${j},${reach}`;
		const known = memo.get(id);
		if (known) return known;
		const box = { x0: i * cell, x1: (i + 1) * cell, z0: j * cell, z1: (j + 1) * cell };
		const span = Array.from({ length: 2 * reach + 1 }, (_, a) => a - reach);
		const all = span.flatMap((a) => span.flatMap((b) => index.get(key(i + a, j + b)) ?? []));
		const nearestTo = (entry) => Math.hypot(Math.max(box.x0 - entry.x, 0, entry.x - box.x1), Math.max(box.z0 - entry.z, 0, entry.z - box.z1));
		const farthestTo = (entry) => Math.hypot(Math.max(Math.abs(entry.x - box.x0), Math.abs(entry.x - box.x1)), Math.max(Math.abs(entry.z - box.z0), Math.abs(entry.z - box.z1)));
		const bound = all.reduce((lowest, entry) => Math.min(lowest, farthestTo(entry)), Infinity);
		const kept = all.filter((entry) => nearestTo(entry) <= bound + (index === this.far ? BLEND : 0));
		memo.set(id, kept);
		return kept;
	}

	/** The closest metre of any channel, and the coarse metres around it for blending bank levels. */
	nearest(x, z) {
		const pick = (entries) =>
			entries.reduce(
				(best, entry) => {
					const distance = Math.hypot(entry.x - x, entry.z - z);
					return distance < best.distance ? { entry, distance, entries } : best;
				},
				{ entry: null, distance: Infinity, entries },
			);
		// Coarse rings, wider until the hit and its blend band lie inside the searched square.
		const fi = Math.floor(x / FAR_CELL);
		const fj = Math.floor(z / FAR_CELL);
		const far = [2, 4, 7, 11, 17].reduce(
			(found, reach) => (found.distance + BLEND <= reach * FAR_CELL - FAR_CELL ? found : pick(this.candidates(this.far, FAR_CELL, reach, fi, fj))),
			{ entry: null, distance: Infinity, entries: [] },
		);
		const close = pick(this.candidates(this.near, CELL, Math.ceil(NEAR / CELL), Math.floor(x / CELL), Math.floor(z / CELL)));
		const best = close.distance <= NEAR || close.distance < far.distance ? close : far;
		return { entry: best.entry, distance: best.distance, around: far.entries, farDistance: far.distance };
	}

	/** Bank level, blended over the coarse metres about as close as the closest one, so no seams appear where two stretches meet. */
	blendedLevel(x, z, around, closest, radius) {
		const sums = around.reduce(
			(total, entry) => {
				const distance = Math.hypot(entry.x - x, entry.z - z);
				const weight = (1 - clamp((distance - closest) / BLEND, 0, 1)) ** 2;
				if (weight <= 0) return total;
				const info = this.infos.get(entry.channel);
				const sample = info.channel.samples[entry.index];
				const along = (x - sample.x) * Math.sin(sample.heading) + (z - sample.z) * Math.cos(sample.heading);
				const position = clamp(entry.index + along, 0, info.channel.samples.length - 1);
				return { level: total.level + weight * info.meanLevel(position, radius), weight: total.weight + weight };
			},
			{ level: 0, weight: 0 },
		);
		return sums.weight > 0 ? sums.level / sums.weight : null;
	}

	/**
	 * Ground height and the values Sierra's terrain shader reads (`site`): height above the water,
	 * distance from the waterline (negative in the water) and the water level itself.
	 */
	sample(x, z) {
		const { entry, distance, around, farDistance } = this.nearest(x, z);
		if (!entry) return { y: -40, level: -40, edge: 200, rapid: 0, pool: 0 };
		const info = this.infos.get(entry.channel);
		const sample = info.channel.samples[entry.index];
		const lateral = (x - sample.x) * Math.cos(sample.heading) - (z - sample.z) * Math.sin(sample.heading);
		const across = Math.abs(lateral);
		const island = sample.island > 0.4 && across < sample.island && distance < sample.half;
		const edge = island ? sample.island - across : sample.island > 0.4 && distance < sample.half ? -Math.min(sample.half - distance, across - sample.island) : distance - sample.half;
		const n = noise(x * 0.15, z * 0.15);
		const d = noise(x * 0.51, z * 0.51);
		// Where along the channel the point lies, between whole metres: keeps the banks free of steps.
		const along = (x - sample.x) * Math.sin(sample.heading) + (z - sample.z) * Math.cos(sample.heading);
		const position = clamp(entry.index + along, 0, info.channel.samples.length - 1);
		const shoulder = ChannelInfo.between(info.shoulder, position);
		const pool = info.pool[entry.index] ?? 0;
		const rapid = info.rapid[entry.index] ?? 0;
		if (edge < 0) {
			// Sierra's scoured bed: deepest along a thalweg that swings to the outside of bends.
			const u = lateral / Math.max(1, sample.half);
			const outside = sample.island > 0.4 ? 0 : -0.45 * clamp(curvature(info, entry.index) * 18, -1, 1);
			const thalweg = 0.3 * Math.sin(sample.s * 0.072) + outside;
			// Deep: about 4.8 m at the edge of the core, up to 10 m along the thalweg, rapids nearly as deep.
			const deep = 4.8 + 5.4 * bell((u - thalweg) * 1.55) + pool;
			// Shallow over the sill of a waterfall, so the cliff below the lip stands behind the curtain.
			const sill = info.sill[entry.index] ?? 0;
			const core = deep + (SILL_DEPTH - deep) * sill;
			const shelf = smooth(0, 1, -edge);
			const cut = (core * (1 - 0.12 * rapid) + (0.28 + 0.12 * rapid) * n + 0.15 * d + 0.07 * noise(x * 1.2, z * 1.2)) * (1 - 0.08 * rapid);
			const y = sample.level - Math.max(0.02, cut) * (1 - Math.exp(edge * 0.62)) - 0.09 * shelf;
			return { y, level: sample.level, edge, rapid, pool };
		}
		// The bank: Sierra's riparian slope, a rock shoulder beside falls and chutes, then the valley walls.
		const radius = clamp(edge * 0.7, 0, 45);
		const blended = island ? null : this.blendedLevel(x, z, around, farDistance, radius);
		const level = island ? sample.level : (blended ?? info.meanLevel(position, radius));
		const broad = noise(x * 0.035, z * 0.034);
		// Sierra's bank is made for the first 60 m, the valley walls take over beyond.
		const reach = Math.min(edge, 60);
		const bank = (0.24 + 0.13 * broad) * reach + 0.45 * n + 0.21 * d + 0.09 * noise(x * 1.33, z * 1.33);
		const steep = smooth(12, 55, reach) * reach * (0.22 + 0.21 * broad);
		const islandCap = island ? 0.55 + 0.25 * n : Infinity;
		const riparian = Math.min(islandCap, (0.09 + Math.max(0.015, bank) + steep) * smooth(0, 0.83, edge));
		const rock = island ? 0 : smooth(0, 6, edge) * (1 - smooth(25, 45, edge)) * shoulder * (0.75 + 0.45 * n);
		const ridges = 1 - Math.abs(noise(x * 0.009 + 17, z * 0.009 - 9)) + 0.5 * (1 - Math.abs(noise(x * 0.027 - 4, z * 0.027 + 31)));
		const walls = island ? 0 : smooth(28, 260, edge) ** 1.4 * (26 + 26 * ridges * ridges + 10 * broad);
		return { y: level + riparian + rock + walls, level, edge, rapid, pool };
	}
}

/** Change of heading per metre around a sample, positive turning towards +x. */
function curvature(info, index) {
	const samples = info.channel.samples;
	const a = samples[Math.max(0, index - 4)];
	const b = samples[Math.min(samples.length - 1, index + 4)];
	return (b.heading - a.heading) / Math.max(1, b.s - a.s);
}
