/**
 * endless-course.js – the course of the endless river (see endless-river.js), without any graphics, so
 * it can be tested on its own: centre line, width, water surface with its drops, and the ground.
 * Downstream is +z. Every place is computed from its coordinates alone, the same spot always looks
 * the same.
 */
export const FALL_SPACING = 130;

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const smoothstep = (low, high, value) => {
	const t = clamp((value - low) / (high - low), 0, 1);
	return t * t * (3 - 2 * t);
};
export const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);

/** Repeatable random numbers: the same place always looks the same. */
export const hash = (n) => {
	const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
	return s - Math.floor(s);
};
export const noise1 = (x, seed) => {
	const i = Math.floor(x);
	const f = x - i;
	const u = f * f * (3 - 2 * f);
	return hash(i + seed * 57) * (1 - u) + hash(i + 1 + seed * 57) * u;
};
export const noise2 = (x, z, seed) => {
	const i = Math.floor(x);
	const j = Math.floor(z);
	const fx = x - i;
	const fz = z - j;
	const ux = fx * fx * (3 - 2 * fx);
	const uz = fz * fz * (3 - 2 * fz);
	const corner = (a, b) => hash(a * 157 + b * 113 + seed * 71);
	return (corner(i, j) * (1 - ux) + corner(i + 1, j) * ux) * (1 - uz) + (corner(i, j + 1) * (1 - ux) + corner(i + 1, j + 1) * ux) * uz;
};

/** The course: centre line, width and the drops of the water surface. */
export function riverX(z) {
	return 22 * Math.sin(z * 0.011 + 1.3) + 9 * Math.sin(z * 0.027 + 0.4) + 14 * (noise1(z * 0.006, 3) - 0.5);
}

export function riverWidth(z) {
	return 8.5 + 3.5 * noise1(z * 0.013, 5) + 1.5 * Math.sin(z * 0.041);
}

/** At most one drop per stretch of FALL_SPACING metres, between 1 and 5 m high. The first comes soon. */
export function fallOf(index) {
	if (index < 0) return null;
	const roll = index === 0 ? 0.5 : hash(index * 9.13);
	if (roll < 0.18) return null;
	const height = roll > 0.82 ? 3.5 + 1.5 * hash(index * 4.1) : 1 + 1.8 * hash(index * 2.7);
	return { z: (index + 0.3 + 0.4 * hash(index * 5.3)) * FALL_SPACING, height, length: 1.2 + height * 0.35 };
}

class FallTable {
	static before = [0];

	/** Sum of all drops in the stretches before `index`. */
	static dropBefore(index) {
		const table = FallTable.before;
		range(table.length, index).forEach((next) => {
			const fall = fallOf(next - 1);
			table.push(table[next - 1] + (fall ? fall.height : 0));
		});
		return table[Math.max(0, index)];
	}
}

export function waterLevel(z) {
	const index = Math.floor(z / FALL_SPACING);
	const fall = fallOf(index);
	const within = fall ? fall.height * smoothstep(fall.z - fall.length * 0.5, fall.z + fall.length * 0.5, z) : 0;
	return -0.012 * z - FallTable.dropBefore(index) - within;
}

/** How steep the water is at z (0 calm, 1 a waterfall), for speed, foam and spray. */
export function waterSlope(z) {
	return clamp((waterLevel(z - 0.5) - waterLevel(z + 0.5)) / 1.2, 0, 1);
}

/** Ground height: river bed below the water, banks rising into hills with a few cliffs at the falls. */
export function groundHeight(x, z) {
	const half = riverWidth(z);
	const d = Math.abs(x - riverX(z));
	const water = waterLevel(z);
	if (d < half) return water - 1.6 * (1 - (d / half) ** 2) - 0.15;
	const bank = d - half;
	const hills = 12 * noise2(x * 0.02, z * 0.02, 11) + 5 * noise2(x * 0.06, z * 0.06, 12);
	const rise = Math.min(0.2 + 0.6 * bank + 0.02 * bank * bank, 5 + 0.3 * bank);
	return water - 0.15 + rise + hills * smoothstep(3, 28, bank) + 0.5 * noise2(x * 0.3, z * 0.3, 13) * smoothstep(0, 2, bank);
}

/** Whitewater below a drop: 1 right under it, fading over the next metres downstream. */
export function churn(z) {
	const fall = fallOf(Math.floor(z / FALL_SPACING));
	if (!fall || z < fall.z) return 0;
	return Math.min(1, fall.height / 2) * Math.exp(-(z - fall.z) / (3 + fall.height * 1.6));
}
