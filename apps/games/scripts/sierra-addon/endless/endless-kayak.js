/**
 * endless-kayak.js – the kayak on the endless river: Sierra's own creek kayak with its paddler
 * (`paddler.js`, `buildBoat`), steered with Sierra's controls (`nav.axis` left and right,
 * `nav.accelerate` paddle harder or brake). The current carries it downstream, faster in chutes, it
 * drops over waterfalls, bumps off banks and boulders, and at a Y it goes down the arm it steers into.
 *
 * Positions here are course coordinates. The scene moves the boat into Sierra's world.
 */
import { buildBoat } from '../../../sierra-water/src/paddler.js';

const { sin, cos, atan2, abs, min, max } = Math;
const clamp = (value, low, high) => max(low, min(high, value));
const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const wrap = (angle) => atan2(sin(angle), cos(angle));

/** Paddling speed through the water, and how much harder or softer the controls make it, m/s. */
const PADDLE = 2.3;
const PUSH = 1.6;
const TURN_RATE = 1.7;
/** The kayak keeps this far from the waterline. */
const HULL = 0.8;
const GRAVITY = 9.8;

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
		this.phase = 0;
		this.bump = 0;
		this.travelled = 0;
	}

	place(sample) {
		this.x = sample.x;
		this.z = sample.z;
		this.y = sample.level;
		this.fall = 0;
		this.yaw = sample.heading;
		this.speed = PADDLE;
		this.travelled = sample.s;
	}

	/**
	 * One step. `water(x, z)` gives the nearest metre of the river the kayak may be in, with its
	 * lateral offset, `rocks` the boulders near the kayak in course coordinates.
	 */
	update(dt, input, water, rocks) {
		const here = water(this.x, this.z);
		const { sample, lateral } = here;
		const flowDir = sample.heading;
		const slope = here.slope;
		const current = 1.6 + min(6, slope * 9);
		this.steer = damp(this.steer, input.axis, 9, dt);
		// Like Sierra's rudder: a positive axis (right) turns towards -x, which is right seen from behind.
		this.yaw = wrap(this.yaw - this.steer * TURN_RATE * dt);
		// The current turns the kayak along with it, gently.
		this.yaw = wrap(this.yaw + wrap(flowDir - this.yaw) * min(1, dt * (0.35 + 0.08 * current)));
		this.speed = damp(this.speed, PADDLE + PUSH * input.accelerate, 2.2, dt);
		const vx = sin(this.yaw) * this.speed + sin(flowDir) * current;
		const vz = cos(this.yaw) * this.speed + cos(flowDir) * current;
		this.x += vx * dt;
		this.z += vz * dt;
		// Banks and islands push the kayak back into the water.
		const after = water(this.x, this.z);
		const room = after.sample.half - HULL;
		const across = after.lateral;
		const island = after.sample.island > 0.4 ? after.sample.island + HULL : 0;
		const side = { x: cos(after.sample.heading), z: -sin(after.sample.heading) };
		const push = abs(across) > room ? abs(across) - room : island && abs(across) < island ? -(island - abs(across)) : 0;
		if (push !== 0) {
			const direction = Math.sign(across);
			this.x -= side.x * direction * push;
			this.z -= side.z * direction * push;
			this.yaw = wrap(this.yaw + wrap(after.sample.heading - this.yaw) * 0.35);
			this.speed *= 0.7;
			this.bump = 1;
		}
		rocks.forEach((rock) => {
			const dx = this.x - rock.x;
			const dz = this.z - rock.z;
			const distance = Math.hypot(dx, dz);
			const reach = rock.r + 0.55;
			if (distance >= reach || distance < 1e-4) return;
			this.x += (dx / distance) * (reach - distance);
			this.z += (dz / distance) * (reach - distance);
			this.speed *= 0.75;
			this.bump = 1;
		});
		this.bump = damp(this.bump, 0, 3, dt);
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
		this.phase += dt * (4.22 + 0.15 * this.speed + 0.6 * max(0, input.accelerate));
		return { slope, current };
	}

	/** Puts Sierra's boat where the kayak is, and lets the paddler paddle. */
	pose(origin, dt, slope, surfaceAt) {
		const boat = this.boat;
		const pitch = clamp(this.fall > 0.5 ? 0.5 : slope * 0.6, -0.1, 0.55);
		boat.position.set(this.x - origin.x, this.y - origin.y + 0.012 * sin(this.phase * 2), this.z - origin.z);
		boat.rotation.set(damp(boat.rotation.x, pitch, 8, dt), this.yaw, damp(boat.rotation.z, clamp(0.12 * this.steer + 0.02 * sin(this.phase) + 0.1 * this.bump * sin(this.phase * 7), -0.25, 0.25), 9, dt), 'YXZ');
		boat.updateMatrixWorld();
		this.kayak.animate(this.phase, this.steer, (x, z) => surfaceAt(x, z), dt, null, 1);
	}
}
