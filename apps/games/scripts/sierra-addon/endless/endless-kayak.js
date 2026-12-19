/**
 * endless-kayak.js – the kayak on the endless river: Sierra's own creek kayak with its paddler
 * (`paddler.js`, `buildBoat`) and Sierra's own descent physics from `kayak.js` (`race`), the same
 * numbers, worked in the frame of the endless channel instead of Sierra's straight valley:
 * - speed down the river eases towards Sierra's target (current, rapids, paddling harder or softer),
 *   gravity pulls in chutes, and every stroke gives Sierra's two thrust peaks,
 * - steering ferries the kayak across the current like Sierra's, the current draws it back towards
 *   the line of the channel, the bow points along the line it ferries,
 * - the hull rides the water on Sierra's seven probes (bow, stern, fore, aft, port, starboard, middle):
 *   heave, pitch and roll follow the waves under it with Sierra's damping,
 * - the paddle phase runs at Sierra's descent pace.
 * Kept from the endless engine: waterfalls (free fall into the pool), banks and islands, the stones of
 * the endless river, and the Y forks, where the line of the kayak picks the arm.
 *
 * Positions here are course coordinates. The scene moves the boat into Sierra's world.
 */
import { buildBoat } from '../../../sierra-water/src/paddler.js';

const { sin, cos, atan, atan2, abs, min, max } = Math;
const clamp = (value, low, high) => max(low, min(high, value));
const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const wrap = (angle) => atan2(sin(angle), cos(angle));
const smooth = (a, b, x) => {
	const t = clamp((x - a) / (b - a), 0, 1);
	return t * t * (3 - 2 * t);
};

/** Sierra's creek kayak: how far its hull probes reach from the middle, metres. */
const BOW = 0.93;
const FORE = 0.46;
const BEAM = 0.34;
/** Sierra keeps the kayak within this share of the half width of the channel. */
const ROOM = 0.74;
/** Sierra's ferry speed across the current at full steering, m/s. */
const FERRY = 6.85;
const GRAVITY = 9.81;

/**
 * The current of the endless river for a drop per metre and a half width, m/s: brisk in the calm,
 * fast in rapids, faster where the river narrows and slower where it widens, as the same water has
 * to pass.
 */
export function riverCurrent(slope, half = 8.5) {
	return (3.2 + min(7.5, max(0, slope) * 32)) * clamp(8.5 / max(1, half), 0.7, 1.5);
}

/**
 * The uneven water of a real river, the same for the kayak and the water's shader, at metre `s` of the
 * course and `across` metres from the middle of a channel `half` wide, its current `speed`: fastest
 * along the middle and slow by the banks, and rolling eddies of different sizes laid over it (from a
 * stream function, so the water swirls and is never pushed together). In rapids they are stronger.
 * Returns the water's speed along the channel and across it (positive towards `across`), m/s.
 */
export function riverEddies(s, across, half, speed, rough = 0) {
	const r = clamp(abs(across) / max(1, half), 0, 1);
	// Fast in the thread of the current, slower towards the banks.
	const along = speed * (1.12 - 0.62 * r ** 2.5);
	const strength = speed * (0.13 + 0.22 * rough) * (0.55 + 0.45 * sin(s * 0.047 + 1.3));
	// Three families of eddies: big slow rolls across the river, mid ones, and small ones near the banks.
	const cells = [
		[0.13, (Math.PI * 1) / max(1, half), 1, 0.4],
		[0.29, (Math.PI * 2) / max(1, half), 0.55, 2.1],
		[0.61, (Math.PI * 3) / max(1, half), 0.3 + 0.5 * r, 4.7],
	];
	// psi = a sin(k s + p) sin(m (across + half)): along = dpsi/dacross, across = -dpsi/ds.
	const swirl = cells.reduce(
		(sum, [k, m, a, p]) => {
			const phase = k * s + p + 0.8 * sin(s * 0.019 + p);
			const w = across + half;
			return { along: sum.along + a * m * sin(phase) * cos(m * w), across: sum.across - a * k * cos(phase) * sin(m * w) };
		},
		{ along: 0, across: 0 },
	);
	// Scaled so the swirl's speed is about `strength` whatever the width.
	const scale = strength / (1 + Math.PI / max(1, half) * 3);
	return { along: along + swirl.along * scale * max(1, half) * 0.35, across: swirl.across * scale * 9 };
}

/** How far around a stone the water swings aside, in stone radii. */
const DEFLECT_REACH = 4;

/**
 * The water's sideways speed at a point, m/s across the channel (positive towards `across`): the
 * current parts in front of every stone and closes in behind it (potential flow around a round
 * stone, like the flow Sierra's solver finds around its rocks), and in rapids boils and eddies push
 * the water left and right.
 */
export function sideFlow(x, z, heading, current, rocks, rapids, time) {
	const along = { x: sin(heading), z: cos(heading) };
	const across = { x: cos(heading), z: -sin(heading) };
	const parted = rocks.reduce((sum, rock) => {
		const dx = x - rock.x;
		const dz = z - rock.z;
		const a = dx * along.x + dz * along.z;
		const c = dx * across.x + dz * across.z;
		const radius = rock.r + 0.25;
		const r2 = max(a * a + c * c, radius * radius);
		if (r2 > (radius * DEFLECT_REACH) ** 2) return sum;
		const fade = 1 - smooth(DEFLECT_REACH * 0.6, DEFLECT_REACH, Math.sqrt(r2) / radius);
		return sum - (current * 2 * radius * radius * a * c * fade) / (r2 * r2);
	}, 0);
	const s = x * along.x + z * along.z;
	const t = x * across.x + z * across.z;
	const boils = rapids * (0.9 * sin(0.43 * s + 1.6 * time + 0.5 * t) + 0.55 * sin(1.07 * s - 2.3 * time + 1.3) + 0.35 * sin(0.21 * s + 0.8 * time - 0.9 * t));
	return clamp(parted + boils, -3.2, 3.2);
}

export class EndlessKayak {
	constructor(sunDir) {
		this.kayak = buildBoat(sunDir);
		this.boat = this.kayak.boat;
		this.boat.name = 'Endless creek kayak';
		this.x = 0;
		this.z = 0;
		this.y = 0;
		this.fall = 0;
		this.yaw = 0;
		this.steer = 0;
		this.speed = 0;
		this.lateral = 0;
		this.phase = 0;
		this.bump = 0;
		this.heave = 0;
		this.travelled = 0;
		this.time = 0;
		this.twist = 0;
		this.flow = 0;
		this.onCurtain = false;
		this.pitch = 0;
		this.plunge = 0;
		this.sink = 0;
		this.splash = null;
		this.spin = 0;
		this.drifting = false;
	}

	place(sample) {
		this.x = sample.x;
		this.z = sample.z;
		this.y = sample.level;
		this.fall = 0;
		this.yaw = sample.heading;
		this.speed = 3.38;
		this.lateral = 0;
		this.heave = 0;
		this.travelled = sample.s;
		this.twist = 0;
		this.flow = 0;
		this.onCurtain = false;
		this.pitch = 0;
		this.plunge = 0;
		this.sink = 0;
		this.splash = null;
		this.spin = 0;
		this.drifting = false;
	}

	/**
	 * One step of Sierra's descent. `water(x, z)` gives the nearest metre of the river the kayak may be
	 * in, with its lateral offset and the drop per metre, `rocks` the stones near the kayak.
	 */
	update(dt, input, water, rocks) {
		const here = water(this.x, this.z);
		const { sample, lateral: offset } = here;
		const heading = sample.heading;
		const gradient = here.slope;
		const current = riverCurrent(gradient, sample.half - sample.island);
		// A frame without time (a paused or hand stepped river) leaves the kayak where it is.
		if (!(dt > 0)) return { slope: gradient, current };
		const rapids = sample.kind === 'chute' ? 1 : 0;
		// Brake tapped: the paddler stops paddling and the kayak drifts with the water.
		const drifting = input.drift === true;
		this.drifting = drifting;
		const drag = drifting ? 0 : input.accelerate;
		this.steer = damp(this.steer, input.axis, 9, dt);
		const stroke = drifting ? 0 : -cos(this.phase * 2);
		const rough = clamp(rapids + max(0, gradient - 0.03) * 8, 0, 1);
		const eddy = riverEddies(sample.s, offset, sample.half, current, rough);
		// Sierra's race: two thrust peaks per stroke, gravity assisting in the chutes.
		// The steeper the river, the faster its water and the kayak in it: the river's own speed, and on top
		// of it what the paddler adds.
		// The water itself is uneven: faster in the middle, slower by the banks, eddies hold it back or push.
		const surge = eddy.along - current;
		const target = drifting ? clamp(eddy.along * 0.95, 0.6, 13.5) : clamp(3.38 + current * 0.68 + surge * 0.6 + rapids * 0.3 + drag * 2.35, 2.4, 13.5);
		const drive = GRAVITY * gradient + (1.45 + 0.61 * drag) * stroke;
		this.speed += dt * clamp((target - this.speed) * 2.75 + drive, -6.1, 5.4);
		// Sierra's ferry: steering drives the kayak across, the current draws it back to its line.
		// Beside an island the line is the middle of the arm the kayak is in.
		const line = sample.island > 0.4 ? Math.sign(offset || 1) * (sample.island + sample.half) * 0.5 : 0;
		// Without steering the current keeps the kayak off the banks: the pull back to the line grows as
		// the kayak nears an edge, and only while the player does not steer.
		const free = 1 - smooth(0.15, 0.5, abs(this.steer));
		const away = abs(offset - line) / max(1, sample.island > 0.4 ? (sample.half - sample.island) * 0.5 : sample.half * ROOM);
		const pull = 0.23 + 1.6 * free * smooth(0.3, 0.9, away);
		// Like Sierra's, the sideways current carries the kayak: around a stone the water parts and swings it
		// aside, in rapids boils push it left and right.
		this.time += dt;
		const flowAt = (px, pz) => {
			const dx = px - this.x;
			const dz = pz - this.z;
			const sAt = sample.s + dx * sin(heading) + dz * cos(heading);
			const acrossAt = offset + dx * cos(heading) - dz * sin(heading);
			return sideFlow(px, pz, heading, current, rocks, rough, this.time) + riverEddies(sAt, acrossAt, sample.half, current, rough).across;
		};
		this.flow = flowAt(this.x, this.z);
		const ferry = drifting ? 0 : this.steer * FERRY;
		this.lateral = damp(this.lateral, -ferry + this.flow * 0.82 - clamp((offset - line) * pull, -3.5, 3.5), drifting ? 2.5 : 5, dt);
		const across = { x: cos(heading), z: -sin(heading) };
		// On the curtain of a waterfall the kayak runs down the falling water: most of its speed goes down.
		const ahead = this.onCurtain ? this.speed * cos(this.pitch) : this.speed;
		if (this.onCurtain) this.speed = min(16, this.speed + GRAVITY * sin(this.pitch) * dt);
		this.x += (sin(heading) * ahead + across.x * this.lateral) * dt;
		this.z += (cos(heading) * ahead + across.z * this.lateral) * dt;
		// Banks and islands: like Sierra, the kayak keeps within its share of the channel.
		const after = water(this.x, this.z);
		const side = { x: cos(after.sample.heading), z: -sin(after.sample.heading) };
		const room = after.sample.half * ROOM;
		const island = after.sample.island > 0.4 ? after.sample.island + 0.8 : 0;
		const outside = abs(after.lateral) > room ? abs(after.lateral) - room : island && abs(after.lateral) < island ? -(island - abs(after.lateral)) : 0;
		if (outside !== 0) {
			const direction = Math.sign(after.lateral);
			this.x -= side.x * direction * outside;
			this.z -= side.z * direction * outside;
			if (this.lateral * direction > 0) this.lateral *= 0.4;
		}
		// Sierra's glancing hit: slide along the stone and bleed speed, never below 1.9 m/s.
		const impulse = rocks.reduce((strongest, rock) => {
			const dx = this.x - rock.x;
			const dz = this.z - rock.z;
			const distance = Math.hypot(dx, dz);
			const reach = rock.r + 0.5;
			if (distance >= reach || distance < 1e-4) return strongest;
			const correction = min(reach - distance, 11 * dt);
			this.x += (dx / distance) * correction;
			this.z += (dz / distance) * correction;
			return max(strongest, reach - distance);
		}, 0);
		if (impulse > 0) {
			this.speed = max(1.9, this.speed - min(10 * dt, impulse * 1.5));
			this.bump = 1;
		}
		this.bump = damp(this.bump, 0, 3, dt);
		// The bow points along the line the kayak ferries, like Sierra's.
		// The water also turns the kayak: where the bow meets other water than the stern, the hull swings
		// round, and the bow points along the line it ferries, like Sierra's.
		const bowFlow = flowAt(this.x + sin(this.yaw) * BOW, this.z + cos(this.yaw) * BOW);
		const sternFlow = flowAt(this.x - sin(this.yaw) * BOW, this.z - cos(this.yaw) * BOW);
		const shear = bowFlow - sternFlow;
		if (drifting) {
			// Without paddling nothing holds the bow: the water turns the kayak where bow and stern meet
			// different water, and it keeps turning until the water turns it back. The paddle as a rudder
			// turns it a little.
			this.spin += (shear * 0.55 - this.steer * 0.9 - this.spin * 0.6 + 0.08 * wrap(heading - this.yaw)) * dt;
			this.spin = clamp(this.spin, -1.4, 1.4);
			this.yaw = wrap(this.yaw + this.spin * dt);
			this.twist = wrap(this.yaw - heading);
		} else {
			this.spin = damp(this.spin, 0, 4, dt);
			this.twist = damp(this.twist, clamp(shear * 0.32, -0.45, 0.45), 2.2, dt);
			this.yaw = wrap(this.yaw + wrap(heading + atan(this.lateral * 0.121) + this.twist - this.yaw) * (1 - Math.exp(-6 * dt)));
		}
		// Over a waterfall the kayak rides the falling water like in Sierra's river: it follows the curtain
		// down, the bow tips over with it, and at the foot the kayak plunges into the pool, dives a little
		// and pops up again in Sierra's mist.
		const below = water(this.x, this.z);
		const surface = below.level;
		const wasOnCurtain = this.onCurtain;
		this.onCurtain = below.top > surface + 0.05;
		if (this.onCurtain) {
			const reach = 0.4;
			const further = water(this.x + sin(this.yaw) * reach, this.z + cos(this.yaw) * reach).top;
			const steep = clamp(atan((below.top - further) / reach), 0, 1.2);
			this.pitch = wasOnCurtain ? damp(this.pitch, steep, 14, dt) : steep * 0.5;
			const drop = this.y - below.top;
			this.y = below.top;
			this.fall = dt > 0 ? drop / dt : 0;
		} else if (this.y > surface + 0.05) {
			this.fall += GRAVITY * dt;
			this.y = max(surface, this.y - this.fall * dt);
			this.pitch = damp(this.pitch, 0.5, 4, dt);
		} else {
			if (wasOnCurtain) {
				// The plunge: the deeper the drop, the deeper the dive and the bigger the burst of spray.
				this.sink = this.fall * 0.28;
				this.splash = { x: this.x, z: this.z, y: surface, heading, strength: clamp(this.fall / 9, 0.4, 1) };
				this.speed *= 0.72;
			}
			this.fall = 0;
			this.y = damp(this.y, surface, 14, dt);
			this.pitch = damp(this.pitch, 0, 3.2, dt);
		}
		// The dive and the pop up after a plunge: a damped spring, the kayak a little under the foam.
		const push = -40 * this.plunge - 7 * this.sink;
		this.sink += push * dt;
		this.plunge += this.sink * dt;
		this.travelled = water(this.x, this.z).sample.s;
		// Sierra's descent pace.
		if (!drifting) this.phase += dt * (4.22 + 0.15 * this.speed + 0.27 * drag) * (1 - 0.033 * cos(2 * this.phase + 0.42));
		return { slope: gradient, current };
	}

	/**
	 * Puts Sierra's boat where the kayak is: on Sierra's seven hull probes over `surfaceAt(x, z)`, the
	 * water surface with its waves in Sierra's coordinates, and lets the paddler paddle.
	 */
	pose(origin, dt, slope, surfaceAt) {
		const boat = this.boat;
		const x = this.x - origin.x;
		const z = this.z - origin.z;
		const s = sin(this.yaw);
		const c = cos(this.yaw);
		const bow = surfaceAt(x + BOW * s, z + BOW * c);
		const stern = surfaceAt(x - BOW * s, z - BOW * c);
		const fore = surfaceAt(x + FORE * s, z + FORE * c);
		const aft = surfaceAt(x - FORE * s, z - FORE * c);
		const port = surfaceAt(x + BEAM * c, z - BEAM * s);
		const starboard = surfaceAt(x - BEAM * c, z + BEAM * s);
		const mid = surfaceAt(x, z);
		const datum = this.y - origin.y;
		const mean = 0.24 * mid + 0.095 * (bow + stern) + 0.16 * (fore + aft) + 0.125 * (port + starboard);
		const pitch = clamp(atan((stern - bow) * (0.354 / BOW) + (aft - fore) * (0.143 / FORE)), -0.136, 0.185);
		const high = max(stern - BOW * pitch, bow + BOW * pitch, aft - FORE * pitch, fore + FORE * pitch, mid);
		const lift = mean - datum + 0.39 * clamp(high - mean - 0.011, 0, 0.156);
		const falling = this.onCurtain || this.fall > 0.5;
		this.heave = falling ? 0 : dt ? damp(this.heave, lift, 10.6, dt) : lift;
		const waveRoll = 0.61 * atan((port - starboard) / (2 * BEAM));
		// The sideways water heels the kayak a little, as it does Sierra's in a cross current.
		const roll = clamp(waveRoll + 0.113 * this.steer - 0.045 * this.flow + 0.017 * sin(this.phase) + 0.1 * this.bump * sin(this.phase * 7), -0.23, 0.23);
		const tilt = this.pitch > 0.04 ? this.pitch : max(pitch, clamp(slope * 0.6, -0.1, 0.55));
		boat.position.set(x, datum + this.heave - 0.016 - this.plunge, z);
		boat.rotation.set(damp(boat.rotation.x, tilt, this.onCurtain ? 16 : 9.5, dt), this.yaw, damp(boat.rotation.z, roll, 8, dt), 'YXZ');
		boat.updateMatrixWorld();
		this.kayak.animate(this.phase, this.steer, (px, pz) => surfaceAt(px, pz), dt, null, 1);
	}
}
