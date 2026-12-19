/**
 * endless-spray.js – Sierra's spray in the rapids of the endless river.
 *
 * Sierra's river throws spray where the current breaks on a stone and where a high roller pitches
 * forward (`effects.js`: `launch`, `spill`, `droplets`). Its particle meshes and their materials
 * ('SHEET', 'DROP', 'PLUME') are drawn with Sierra's shaders, light and wind. This file reuses those
 * materials and the same particle layout, and launches Sierra's spray packets with Sierra's numbers
 * at the stones and rollers of the endless rapids: a coherent sheet torn from the water, a veil of fine
 * mist at its root and ballistic beads.
 */
import * as THREE from 'three';

const { sin, cos, min, max, hypot, random } = Math;
const smooth = (a, b, x) => {
	const t = max(0, min(1, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

const FANS = 320;
/** Sierra's veil of mist over the plunge pool of a waterfall (`plumes` in effects.js). */
/** As many as Sierra gives its own fall in full quality (`nMist` in effects.js). */
const BILLOWS = 265;
const BEADS = 9;
const STRIDE = 10;
/** Sierra's spray is drawn within this range of the camera. */
const RANGE = 63;

/** Sierra's beads: launch spread, lift, size and delay of the droplets of one packet. */
const BEAD_TABLE = Array.from({ length: 64 * BEADS }, () => {
	const side = random() - 0.5;
	const push = random() - 0.5;
	const seed = random();
	return { side, push, lift: 0.68 + random() * 0.52, size: 0.005 + 0.017 * random() ** 1.5, seed, delay: random() * 0.036, spread: side * (0.32 + 0.76 * seed ** 3), reach: 1 + 0.39 * push };
});

/** Sierra's particle layout (`particles` in effects.js), drawn with one of Sierra's own materials. */
class SprayBatch {
	constructor(source, count) {
		const geometry = new THREE.InstancedBufferGeometry();
		geometry.setIndex(source.geometry.index);
		geometry.setAttribute('position', source.geometry.attributes.position);
		geometry.setAttribute('uv', source.geometry.attributes.uv);
		this.data = new Float32Array(count * STRIDE);
		this.instance = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
		this.instance.setUsage(THREE.DynamicDrawUsage);
		geometry.setAttribute('origin', new THREE.InterleavedBufferAttribute(this.instance, 3, 0));
		geometry.setAttribute('direction', new THREE.InterleavedBufferAttribute(this.instance, 3, 3));
		geometry.setAttribute('shape', new THREE.InterleavedBufferAttribute(this.instance, 4, 6));
		geometry.instanceCount = 0;
		// The plume's cut corners are only for Sierra's big fall billows: two triangles are enough here.
		if (source.name === 'PLUME') geometry.setDrawRange(0, 6);
		this.geometry = geometry;
		this.capacity = count;
		this.count = 0;
		this.mesh = new THREE.Mesh(geometry, source.material);
		this.mesh.name = `Endless ${source.name}`;
		this.mesh.renderOrder = source.renderOrder;
		this.mesh.frustumCulled = false;
	}

	put(values) {
		if (this.count >= this.capacity) return;
		this.data.set(values, this.count * STRIDE);
		this.count += 1;
	}

	upload() {
		this.geometry.instanceCount = this.count;
		this.instance.clearUpdateRanges();
		if (this.count) {
			this.instance.addUpdateRange(0, this.count * STRIDE);
			this.instance.needsUpdate = true;
		}
		this.count = 0;
	}
}

export class EndlessSpray {
	static batches = null;
	static fans = [];
	static vapor = [];
	static time = 0;

	/** Sierra's spray meshes, found in Sierra's effects. Returns the meshes to add to the scene. */
	static create(ctx) {
		const find = (name) => ctx.effects?.group?.getObjectByName(name);
		const sheet = find('SHEET');
		const drop = find('DROP');
		const plume = find('PLUME');
		if (!sheet || !drop || !plume) return [];
		EndlessSpray.batches = {
			sheets: new SprayBatch(sheet, FANS),
			drops: new SprayBatch(drop, FANS * BEADS),
			mist: new SprayBatch(plume, FANS),
			billows: new SprayBatch(plume, BILLOWS),
		};
		EndlessSpray.vapor = Array.from({ length: BILLOWS }, () => ({ age: 1, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, alpha: 0, size: 0, seed: 0, phase: 0, spin: 0, curl: 0, pool: 0 }));
		EndlessSpray.fans = Array.from({ length: FANS }, () => ({ age: 1, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, alpha: 0, size: 0, seed: random(), phase: 0, rock: false, skim: 0 }));
		return Object.values(EndlessSpray.batches).map((batch) => batch.mesh);
	}

	/**
	 * One frame. `sites()` gives the stones in the rapids near the camera, `roller()` a point on a
	 * rapid's roller or null, `waterAt(x, z)` the river there, all in course coordinates.
	 */
	static update(dt, { origin, eye, stones, roller, waterAt, surface, toes = [], wind = 1 }) {
		const batches = EndlessSpray.batches;
		if (!batches) return;
		EndlessSpray.time += dt;
		EndlessSpray.plumes(dt, toes, origin, eye, wind);
		EndlessSpray.fans.forEach((p) => {
			p.age += dt;
			if (p.age >= p.life) EndlessSpray.launch(p, dt, stones, roller, waterAt, surface);
			if (p.alpha < 0.045 || hypot(p.x - eye.x, p.z - eye.z) > RANGE) return;
			EndlessSpray.draw(p, origin);
		});
		Object.values(batches).forEach((batch) => batch.upload());
	}

	/**
	 * Sierra's `plumes` at the foot of the waterfalls: a short ballistic burst feeds a veil of small
	 * drops, drag takes their momentum and the wind carries them. `toes`: where the falling water
	 * strikes the pool (x, y, z, half width, heading), in course coordinates.
	 */
	static plumes(dt, toes, origin, eye, wind) {
		const { billows } = EndlessSpray.batches;
		const near = toes.filter((toe) => hypot(toe.x - eye.x, toe.z - eye.z) < RANGE * 2);
		const time = EndlessSpray.time;
		EndlessSpray.vapor.forEach((p, i) => {
			const spray = i < BILLOWS * 0.56;
			const skim = i > BILLOWS * 0.84;
			p.age += dt;
			if (p.age >= p.life) {
				p.alpha = 0;
				p.life = 0.5 + random();
				p.age = random() * dt;
				if (!near.length) return;
				const hit = near[Math.floor(random() * near.length)];
				const scale = 0.52 + 0.48 * hit.strength;
				p.life = spray ? 0.68 + random() * 0.62 : skim ? 1.5 + random() * 1.7 : 1.94 + random() * 2.42;
				p.age = random() * dt;
				const dx = random() * 2 - 1;
				const across = dx * hit.half * 0.8;
				const along = 1.6 * ((0.17 + random() * 0.86) * Math.sqrt(1 - dx * dx));
				const sideX = cos(hit.heading);
				const sideZ = -sin(hit.heading);
				const downX = sin(hit.heading);
				const downZ = cos(hit.heading);
				p.x = hit.x + sideX * across + downX * along;
				p.z = hit.z + sideZ * across + downZ * along;
				p.y = hit.y + 0.055;
				p.pool = hit.y;
				const vSide = (dx * 2.55 + (random() - 0.5) * 1.92) * scale;
				const vDown = (skim ? 6.76 : 3.45) * (0.46 + 0.96 * random()) * scale;
				p.vx = sideX * vSide + downX * vDown;
				p.vz = sideZ * vSide + downZ * vDown;
				p.vy = (skim ? 0.63 : spray ? 4.22 : 2.47) * (0.56 + random()) * scale;
				p.seed = random();
				p.phase = random() * 2 * Math.PI;
				p.spin = (random() - 0.5) * 1.6;
				p.size = (spray ? 1.63 : skim ? 3.7 : 3.48) * (0.53 + 0.96 * random()) * scale;
				p.alpha = (spray ? 0.48 : skim ? 0.07 : 0.164) * (0.69 + random() * 0.48) * 1.5;
				p.curl = skim ? 0.085 + 0.23 * p.seed : 0;
			}
			if (p.alpha <= 0) return;
			const t = p.age / p.life;
			const airTime = p.age / (1 + p.age * (spray ? 0.97 : 0.65));
			const gust = sin(p.x * 0.16 - 0.26 * time) * cos(0.47 * time - 0.13 * p.z);
			const shear = (wind + 0.76 * gust) * (p.age - airTime);
			const angle = (skim ? 4.4 + 1.7 * p.spin : 3.92) * t + 0.41 * p.seed;
			const x = p.x + p.vx * airTime + shear - p.curl * sin(angle);
			const y = p.y + p.vy * airTime - (spray ? 0.84 : skim ? 0.086 : 0.26) * p.age + (0.065 + 0.14 * t) * sin(p.phase + p.spin * p.age) + 0.57 * p.curl * (1 - cos(angle));
			const z = p.z + p.vz * airTime + 0.51 * shear;
			const w = p.size * (0.65 + t * (skim ? 1.12 : 1.41));
			const h = w * (skim ? 0.28 : spray ? 0.98 : 0.53);
			const tilt = h * (p.spin * 0.32 + 0.17 * wind + 0.41 * gust - 0.71 * p.curl * cos(angle));
			const dissolve = smooth(0.02, 0.18, t) * (1 - smooth(0.21, 1, t));
			const alpha = p.alpha * dissolve * (0.97 + 0.37 * gust);
			if (alpha <= 0.006) return;
			const a = p.age * p.age;
			const coarse = spray ? 1 : 1 - smooth(0.5 * h, h, (4.905 * a) / (1 + 0.35 * a));
			// Sierra's shader lets a billow thin out into the pool below it: it needs the pool's height there
			// (its own pool falls 0.006 m per metre, which the shader adds back).
			const pool = p.pool - origin.y + 0.006 * (z - origin.z);
			billows.put([x - origin.x, y - origin.y, z - origin.z, tilt, pool, coarse, w, h, alpha, p.seed]);
		});
	}

	/** Sierra's `launch` at a stone of a rapid, or Sierra's `spill` from a pitching roller. */
	static launch(p, dt, stones, roller, waterAt, surface) {
		p.seed = random();
		p.phase = Math.floor(random() * 63) * BEADS;
		p.alpha = 0;
		p.life = 0.3 + 0.3 * random();
		p.age = 0;
		const stone = stones.length && random() < 0.5 ? stones[Math.floor(random() * stones.length)] : null;
		const spot = stone ? null : roller();
		if (!stone && !spot) return;
		const at = stone ?? spot;
		const water = waterAt(at.x, at.z);
		const heading = water.sample.heading;
		const speed = water.current;
		const flow = { x: sin(heading) * speed, z: cos(heading) * speed };
		const rapid = water.rapid;
		if (stone) {
			// The upstream face of the stone, where the current strikes it.
			const angle = heading + Math.PI + (random() - 0.5) * 2.2;
			const ux = sin(angle);
			const uz = cos(angle);
			const offset = 0.067 + random() * 0.38;
			const tangent = 0.46 * (random() - 0.5);
			p.x = stone.x + ux * (stone.r + offset) - uz * tangent;
			p.z = stone.z + uz * (stone.r + offset) + ux * tangent;
			const along = -uz * flow.x + ux * flow.z;
			const impact = max(0, -ux * flow.x - uz * flow.z);
			const stress = smooth(1.47, 4.8, speed) * smooth(0.23, 0.79, rapid + 0.29);
			const breaker = random();
			const deflect = min(2.3, 0.16 + 0.29 * impact + 0.25 * p.seed);
			p.vx = ux * deflect - uz * along * 0.61 + flow.x * 0.16;
			p.vz = uz * deflect + ux * along * 0.61 + flow.z * 0.16;
			p.vy = min(4.1, (0.68 + 0.28 * speed + 0.22 * impact) * (0.48 + 0.42 * random() + 0.52 * breaker));
			p.alpha = stress * (0.39 + 0.61 * breaker) * (0.89 + 0.11 * p.seed);
			p.skim = 1 - impact / max(1, speed);
			p.rock = true;
		} else {
			// A roller pitching forward throws its lip downstream.
			p.x = spot.x;
			p.z = spot.z;
			const curl = 0.4 + 0.6 * random();
			p.vx = flow.x * (0.35 + 0.2 * curl) + (random() - 0.5) * 0.6;
			p.vz = flow.z * (0.35 + 0.2 * curl) + (random() - 0.5) * 0.6;
			p.vy = (1.1 + 1.6 * curl) * (0.7 + 0.3 * random());
			p.alpha = (0.46 + 0.39 * p.seed) * smooth(0.35, 0.9, rapid) * smooth(2.5, 6, speed);
			p.skim = 0.5;
			p.rock = false;
		}
		p.y = surface(p.x, p.z) + 0.012;
		p.life = 0.041 + p.vy * 0.239;
		p.age = random() * dt;
		p.size = 0.19 + 0.39 * random();
	}

	/** Sierra's `droplets`: the sheet, the mist at its root and the beads, in Sierra's coordinates. */
	static draw(p, origin) {
		const { sheets, drops, mist } = EndlessSpray.batches;
		const t = p.age / p.life;
		const x = p.x - origin.x;
		const y = p.y - origin.y;
		const z = p.z - origin.z;
		const breakup = min(p.life * 0.48, 0.155 + 0.09 * p.seed);
		if (p.age < breakup) {
			const f = p.age / breakup;
			const fade = smooth(0, 0.16, f) * (1 - smooth(0.33, 1, f));
			const vy = p.vy - 4.905 * p.age;
			const length = p.age * hypot(p.vx, vy, p.vz);
			const width = min(p.size * (0.52 + 0.36 * p.seed), 0.027 + 0.72 * length);
			sheets.put([x, y, z, p.vx, p.vy, p.vz, width, p.age, min(1, 1.24 * p.alpha) * fade, 2 + p.seed]);
		}
		if (p.rock && t < 0.61 && p.alpha > 0.27 && p.vy > 1.42) {
			const a = p.age;
			const airTime = a / (1 + a * (1.12 + 1.58 * p.skim));
			const height = max(0.08, (p.vy - 4.72 * a) * airTime);
			const drift = (0.76 * a) / (1 + 0.48 * a * hypot(p.vx, p.vz));
			const w = p.size * (0.89 + 0.92 * t) + height * 0.2;
			const fade = smooth(0, 0.12, t) * (1 - smooth(0.16, 0.61, t));
			mist.put([x + 0.5 * drift * p.vx, y + height * 0.46, z + 0.5 * drift * p.vz, p.vx * drift, 0, p.vz * drift, w, height * 1.05 + 0.08, p.alpha * fade * 0.39, 1 + p.seed]);
		}
		const shutter = p.rock ? 0.0075 + 0.002 * p.seed : 0.016 + 0.005 * p.seed;
		const opacity = min(1, 1.24 * p.alpha);
		Array.from({ length: BEADS }, (_, j) => BEAD_TABLE[p.phase + j]).forEach((b) => {
			const age = p.age - b.delay;
			const vy = p.vy * b.lift;
			const u = (age * 4.905) / vy;
			if (u <= 0 || u >= 1) return;
			const vx = p.vx * b.reach + p.vz * b.spread;
			const vz = p.vz * b.reach - p.vx * b.spread;
			const fade = smooth(0, 0.097, u) * (1 - smooth(0.71, 1, u));
			const large = p.rock ? smooth(0.006, 0.021, b.size) : 0;
			const width = b.size * (p.rock ? 0.96 + 0.16 * large : 1.42);
			const light = p.rock ? opacity * (0.58 + 0.42 * large) : opacity;
			drops.put([x + vx * age, y + (vy - 4.905 * age) * age, z + vz * age, vx, vy - 9.81 * age, vz, width, shutter, light * fade, -b.seed]);
		});
	}
}
