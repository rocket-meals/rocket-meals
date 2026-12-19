/**
 * endless-kayak.js – the kayak on the endless river: Sierra's own creek kayak with its paddler
 * (`paddler.js`, `buildBoat`) and Sierra's own lake paddling from `kayak.js` (`paddleLake`), the same
 * numbers, in water that flows:
 * - the paddler drives the kayak through the water towards Sierra's cruising speed with two thrust
 *   peaks per stroke, Sierra's rudder turns it, and the kayak can turn right round and paddle slowly
 *   against the current,
 * - the water carries the kayak at the speed and in the direction the water's shader shows: fast in
 *   the middle, slower by the banks, eddies, parting around stones, boils in rapids. Where bow and
 *   stern meet different water the kayak turns,
 * - paddling is switched on and off, brake back paddles to stand still over the ground,
 * - near a bank the kayak sweeps back into open water like Sierra's near the lake shore,
 * - the hull rides the water on Sierra's seven probes (bow, stern, fore, aft, port, starboard, middle):
 *   heave, pitch and roll follow the waves under it with Sierra's damping.
 * Kept from the endless engine: waterfalls (the kayak rides the curtain down into the pool), banks
 * and islands, the stones of the endless river, and the Y forks, where the line of the kayak picks
 * the arm.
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
const GRAVITY = 9.81;
/** Sierra's lake paddling: cruising speed through the water, m/s (`paddleLake`). */
const CRUISE = 3.6;
/** How fast the paddler can back paddle against the current, m/s. */
const BACK_PADDLE = 2.2;

/**
 * The current of the endless river for a drop per metre and a half width, m/s: gentle in the calm,
 * fast in rapids, faster where the river narrows and slower where it widens, as the same water has
 * to pass.
 */
export function riverCurrent(slope, half = 8.5) {
	return (2 + min(7.5, max(0, slope) * 32)) * clamp(8.5 / max(1, half), 0.7, 1.5);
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
	return { along: along + swirl.along * scale * max(1, half) * 0.35, across: swirl.across * scale * 4 };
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
	const boils = rapids * (0.45 * sin(0.43 * s + 1.6 * time + 0.5 * t) + 0.3 * sin(1.07 * s - 2.3 * time + 1.3) + 0.2 * sin(0.21 * s + 0.8 * time - 0.9 * t));
	return clamp(parted + boils, -2, 2);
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
		this.turn = 0;
		this.ground = 0;
		this.drifting = false;
		this.carry = null;
	}

	place(sample) {
		this.x = sample.x;
		this.z = sample.z;
		this.y = sample.level;
		this.fall = 0;
		this.yaw = sample.heading;
		this.speed = CRUISE;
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
		this.turn = 0;
		this.ground = 0;
		this.drifting = false;
		this.carry = null;
	}

	/**
	 * One step. Sierra's lake paddling (`paddleLake` in kayak.js), the same numbers, but in water that
	 * flows: the paddler drives the kayak through the water where its bow points and the rudder turns it,
	 * and the water carries the kayak with it, at the speed and in the direction the water's shader shows
	 * (`riverEddies`, around stones `sideFlow`). Where bow and stern meet different water the kayak turns.
	 * `input`: `axis` (steering), `paddling` (switched on and off by a tap on Faster or W), `brake`
	 * (held: the paddler back paddles to stop the kayak over the ground, against the current if need be).
	 * `water(x, z)` gives the nearest metre of the river with the lateral offset and the drop per metre,
	 * `rocks` the stones near the kayak.
	 */
	update(dt, input, water, rocks) {
		const here = water(this.x, this.z);
		const { sample, lateral: offset } = here;
		const heading = sample.heading;
		const gradient = here.slope;
		const current = riverCurrent(gradient, sample.half - sample.island);
		// A frame without time (a paused or hand stepped river) leaves the kayak where it is.
		if (!(dt > 0)) return { slope: gradient, current };
		this.time += dt;
		const rapids = sample.kind === 'chute' ? 1 : 0;
		const rough = clamp(rapids + max(0, gradient - 0.03) * 8, 0, 1);
		const down = { x: sin(heading), z: cos(heading) };
		const across = { x: cos(heading), z: -sin(heading) };
		// The water's velocity over the ground at a point near the kayak, m/s.
		const waterAt = (px, pz) => {
			const dx = px - this.x;
			const dz = pz - this.z;
			const eddy = riverEddies(sample.s + dx * down.x + dz * down.z, offset + dx * across.x + dz * across.z, sample.half, current, rough);
			const aside = eddy.across + sideFlow(px, pz, heading, current, rocks, rough, this.time);
			return { x: down.x * eddy.along + across.x * aside, z: down.z * eddy.along + across.z * aside };
		};
		const flow = waterAt(this.x, this.z);
		this.flow = flow.x * across.x + flow.z * across.z;
		const brake = input.brake === true;
		const paddling = input.paddling !== false;
		this.drifting = !paddling && !brake;
		this.steer = damp(this.steer, input.axis, 9, dt);
		const bow = { x: sin(this.yaw), z: cos(this.yaw) };
		// Sierra's lake paddling: towards cruising speed through the water with two thrust peaks per
		// stroke. Not paddling, the kayak slowly loses its way through the water. Braking, the paddler back
		// paddles until the kayak stands over the ground, or as near as the current lets him.
		const stroke = paddling || brake ? -cos(this.phase * 2) : 0;
		const along = flow.x * bow.x + flow.z * bow.z;
		const target = brake ? clamp(-along, -BACK_PADDLE, CRUISE) : paddling ? CRUISE : 0;
		const rate = brake ? 3.4 : paddling ? 1.85 : 0.45;
		this.speed = damp(this.speed, target, rate, dt) + dt * stroke * min(1, abs(this.speed) * 0.42);
		// Sierra's rudder, and the water: where it pushes bow and stern differently, the kayak turns.
		const side = { x: cos(this.yaw), z: -sin(this.yaw) };
		const atBow = waterAt(this.x + bow.x * BOW, this.z + bow.z * BOW);
		const atStern = waterAt(this.x - bow.x * BOW, this.z - bow.z * BOW);
		// A loaded kayak resists turning: the water's grip on the long hull takes about half the twist.
		const swing = (0.5 * ((atBow.x - atStern.x) * side.x + (atBow.z - atStern.z) * side.z)) / (2 * BOW);
		this.twist = wrap(this.yaw - heading);
		// Like Sierra's kayak by the lake shore, it sweeps back into open water near a bank or island.
		const ground = { x: flow.x + bow.x * this.speed, z: flow.z + bow.z * this.speed };
		const look = { x: this.x + ground.x * 0.9 + bow.x * 2.2, z: this.z + ground.z * 0.9 + bow.z * 2.2 };
		const ahead = water(look.x, look.z);
		const aheadRoom = ahead.sample.half * ROOM;
		const aheadIsland = ahead.sample.island > 0.4 ? ahead.sample.island + 0.8 : 0;
		const clearance = min(aheadRoom - abs(ahead.lateral), aheadIsland ? abs(ahead.lateral) - aheadIsland : Infinity);
		// The player's own steering always wins: the river is narrower than the lake, and turning round
		// would otherwise always meet the sweep.
		const assist = clamp((1.7 - clearance) / 3.2, 0, 1) * (1 - smooth(0.15, 0.5, abs(this.steer)));
		const middle = aheadIsland ? Math.sign(ahead.lateral || 1) * (aheadIsland + aheadRoom) * 0.5 : 0;
		const aim = { x: look.x - cos(ahead.sample.heading) * (ahead.lateral - middle), z: look.z + sin(ahead.sample.heading) * (ahead.lateral - middle) };
		const inward = wrap(Math.atan2(aim.x - this.x, aim.z - this.z) - this.yaw);
		// Steering while paddling, the paddler works the paddle longer on the side he turns to (to go left
		// he paddles more on the left, the blade drawing the bow round like a rudder), so the kayak turns in
		// pulses with his strokes.
		const sweep = paddling || brake ? 0.8 + 0.5 * max(0, Math.sign(this.steer) * sin(this.phase)) : 1;
		// A real sea kayak turns about 30 to 45 degrees a second at most under hard sweep strokes, and its
		// long hull needs a moment before it starts turning and before it stops.
		const rudder = -this.steer * (0.55 + 0.03 * abs(this.speed)) * sweep;
		this.turn = damp(this.turn, (rudder + swing) * (1 - assist) + clamp(inward * 0.9, -0.8, 0.8) * assist, 2.2, dt);
		this.yaw = wrap(this.yaw + this.turn * dt);
		// The kayak moves with the water and through it. On the curtain of a waterfall most of the way
		// goes down.
		// The kayak's mass: it takes about a second to pick up a change in the water around it, so eddies
		// and boils nudge it instead of shoving it sideways at once.
		const carry = this.carry ?? { x: flow.x, z: flow.z };
		this.carry = { x: damp(carry.x, flow.x, 1.2, dt), z: damp(carry.z, flow.z, 1.2, dt) };
		const forward = { x: this.carry.x + sin(this.yaw) * this.speed, z: this.carry.z + cos(this.yaw) * this.speed };
		const fall = this.onCurtain ? cos(this.pitch) : 1;
		const over = forward.x * down.x + forward.z * down.z;
		const onward = this.onCurtain ? (max(over, 2) - over) * fall : 0;
		this.x += (forward.x * fall + down.x * onward) * dt;
		this.z += (forward.z * fall + down.z * onward) * dt;
		this.ground = Math.hypot(forward.x, forward.z);
		this.lateral = forward.x * across.x + forward.z * across.z;
		// Banks and islands: the kayak slides along them and loses its way through the water.
		const after = water(this.x, this.z);
		const sideways = { x: cos(after.sample.heading), z: -sin(after.sample.heading) };
		const room = after.sample.half * ROOM;
		const island = after.sample.island > 0.4 ? after.sample.island + 0.8 : 0;
		const outside = abs(after.lateral) > room ? abs(after.lateral) - room : island && abs(after.lateral) < island ? -(island - abs(after.lateral)) : 0;
		if (outside !== 0) {
			const direction = Math.sign(after.lateral);
			this.x -= sideways.x * direction * outside;
			this.z -= sideways.z * direction * outside;
			this.speed *= Math.exp(-2.7 * dt);
		}
		// Sierra's glancing hit: slide along the stone and lose way.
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
			this.speed *= Math.exp(-min(10 * dt, impulse * 1.5));
			this.bump = 1;
		}
		this.bump = damp(this.bump, 0, 3, dt);
		const drag = brake ? -1 : 0;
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
				this.speed *= 0.6;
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
		// Sierra's lake pace: one cycle holds a left and a right stroke. Drifting, the paddle rests.
		// Steering, the stroke on the side of the turn takes longer and the other one is quick: the rhythm
		// shifts at once and smoothly, the paddle never jumps to a side.
		const favour = 1 - 0.6 * this.steer * sin(this.phase);
		if (paddling || brake) this.phase += dt * (3.04 + 0.125 * abs(this.speed) + 0.39 * drag) * clamp(0.18 + 0.31 * abs(this.speed) + (brake ? 0.4 : 0), 0.23, 1) * favour * (1 - 0.033 * cos(2 * this.phase + 0.42));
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
