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
	return (3.2 + min(5, max(0, slope) * 14)) * clamp(8.5 / max(1, half), 0.7, 1.5);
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
		const rapids = sample.kind === 'chute' ? 1 : 0;
		const drag = input.accelerate;
		this.steer = damp(this.steer, input.axis, 9, dt);
		const stroke = -cos(this.phase * 2);
		// Sierra's race: two thrust peaks per stroke, gravity assisting in the chutes.
		const target = clamp(3.38 + current * 0.68 + rapids * 0.3 + drag * 2.35, 2.4, 10.8);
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
		this.lateral = damp(this.lateral, -this.steer * FERRY - clamp((offset - line) * pull, -3.5, 3.5), 5, dt);
		const across = { x: cos(heading), z: -sin(heading) };
		this.x += (sin(heading) * this.speed + across.x * this.lateral) * dt;
		this.z += (cos(heading) * this.speed + across.z * this.lateral) * dt;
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
		this.yaw = wrap(this.yaw + wrap(heading + atan(this.lateral * 0.121) - this.yaw) * (1 - Math.exp(-6 * dt)));
		// Over a waterfall the kayak falls freely and lands in the pool below.
		const surface = water(this.x, this.z).sample.level;
		if (this.y > surface + 0.05) {
			this.fall += GRAVITY * dt;
			this.y = max(surface, this.y - this.fall * dt);
		} else {
			this.fall = 0;
			this.y = damp(this.y, surface, 14, dt);
		}
		this.travelled = water(this.x, this.z).sample.s;
		// Sierra's descent pace.
		this.phase += dt * (4.22 + 0.15 * this.speed + 0.27 * drag) * (1 - 0.033 * cos(2 * this.phase + 0.42));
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
		const falling = this.fall > 0.5;
		this.heave = falling ? 0 : dt ? damp(this.heave, lift, 10.6, dt) : lift;
		const waveRoll = 0.61 * atan((port - starboard) / (2 * BEAM));
		const roll = clamp(waveRoll + 0.113 * this.steer + 0.017 * sin(this.phase) + 0.1 * this.bump * sin(this.phase * 7), -0.23, 0.23);
		const tilt = falling ? 0.5 : max(pitch, clamp(slope * 0.6, -0.1, 0.55));
		boat.position.set(x, datum + this.heave - 0.016, z);
		boat.rotation.set(damp(boat.rotation.x, tilt, 9.5, dt), this.yaw, damp(boat.rotation.z, roll, 8, dt), 'YXZ');
		boat.updateMatrixWorld();
		this.kayak.animate(this.phase, this.steer, (px, pz) => surfaceAt(px, pz), dt, null, 1);
	}
}
