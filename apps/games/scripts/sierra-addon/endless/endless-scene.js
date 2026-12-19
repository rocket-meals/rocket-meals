/**
 * endless-scene.js – the endless river inside Sierra's stage. Sierra keeps doing what makes it look like
 * Sierra: its renderer, sky, sun and shadows, fog, lens and its terrain material with the PBR textures
 * of `public/terrain`. This module swaps Sierra's fixed valley for ground that is built piece by piece
 * along `RiverCourse`, while the camera travels downstream.
 *
 * Coordinates: the course runs from z = 0 downstream to +z. In Sierra's world it is moved far up the
 * valley (z around -4000), where none of Sierra's shaders paints anything tied to a place (the lake,
 * the falls and the inlet all lie between z = -200 and 260). After a few kilometres everything is
 * moved back by the same amount at once.
 */
import * as THREE from 'three';
import { RiverCourse } from '../../../frontend/games/lake/endless/RiverCourse.ts';
import { RiverField } from './river-field.js';
import { EndlessWater, curtainRun } from './endless-water.js';
import { EndlessForest } from './endless-forest.js';
import { EndlessKayak, riverCurrent } from './endless-kayak.js';
import { EndlessSpray } from './endless-spray.js';
import { EndlessFalls } from './endless-falls.js';
import { noise } from '../../../sierra-water/src/world.js';

/** Grid spacing near the water, in metres. Rows run across the valley at a fixed z. */
const ROW = 0.7;
const ROWS = 34;
const CHUNK = ROW * ROWS;
/** Fine columns reach this far beside the outermost water of a chunk. */
const FINE_MARGIN = 42;
/** Coarse columns further out, distances beyond the fine ones. */
const COARSE = [2.1, 3.5, 5.6, 8.4, 11.9, 16.1, 21, 28, 37.1, 48.3, 61.6, 77, 95.9, 119, 147, 182, 224, 273, 329];
const AHEAD = 330;
const BEHIND = 70;
/** The course starts this far up Sierra's valley, and moves back by STRETCH when it reaches LIMIT. */
const START = -4300;
const LIMIT = -500;
/** Time per frame for building ground, in milliseconds. */
const BUILD_BUDGET_MS = 6;
/** Metres per second of the camera until the kayak paddles itself (stage 5). */
const SPEED = 5.5;
/** Water is built in pieces of this many metres of a channel. */
const WATER_PIECE = 48;
/** A step of the surface between two metres larger than this is a waterfall, not a slope. */
const FALL_STEP = 1;
/** The chase camera: metres behind the kayak, above the water, the point it looks at ahead. */
const CHASE_BACK = 5.6;
const CHASE_HEIGHT = 2.4;
const CHASE_AHEAD = 7;
/** How quickly the camera's height follows the river, per second: slow enough to glide over steps. */
const CHASE_RISE = 2.6;
/** How fast the gaze of the chase view follows, a stiffer spring than its height. */
const GAZE_RISE = 4.2;

const range = (count) => Array.from({ length: count }, (_, index) => index);

export class EndlessScene {
	static stage = null;
	static active = false;
	static course = null;
	static field = null;
	static spray = null;
	static group = null;
	static material = null;
	static chunks = new Map();
	static origin = { x: 0, y: 0, z: 0 };
	static distance = 0;
	static hidden = [];
	static seed = 1;
	/** The kayak, when the river is played. Without it the camera glides down the river (checks, previews). */
	static kayak = null;
	static play = false;
	/** For checks: the kayak stays where it was put. */
	static hold = false;
	/** For checks: the river only moves on `step`, not with Sierra's frames. */
	static manual = false;
	static chase = null;
	static pending = null;
	static water = new Map();
	/** Sierra's falls at the waterfalls near the camera, by channel and metre of the lip. */
	static falls = new Map();
	static time = 0;
	/** The burst of mist where the kayak last plunged into a pool. */
	static splash = null;
	/** Switched by a tap on Faster: the paddler paddles, or lets the kayak drift. */
	static paddling = true;
	/** The app's view button: the camera looks up the river instead of down it. */
	static upstream = false;
	static speed = SPEED;
	/** Channels the camera has travelled through, the river's own one first, then each chosen fork arm. */
	static route = [0];

	static setOrigin(x, y, z) {
		EndlessScene.origin = { x, y, z };
		// Sierra's shadow camera and mirror follow the camera, here in the endless valley.
		globalThis.gamesShadowAt = (camera) => ({ x: camera.x, z: camera.z });
		globalThis.gamesMirrorLevel = (camera) => EndlessScene.levelAt(camera.x, camera.z);
	}

	/** Water level of the course below a point in Sierra's coordinates, smooth over the slope of a rapid. */
	static levelAt(x, z) {
		const { origin } = EndlessScene;
		return EndlessScene.waterAt(x + origin.x, z + origin.z).level - origin.y;
	}

	static enable(stage, seed, options = {}) {
		if (EndlessScene.active) return;
		const ctx = stage.ctx;
		const bed = ctx.landscape.group.children.find((mesh) => mesh.isMesh && mesh.name === 'Mobile channel bed and riparian terraces');
		if (!bed) return;
		EndlessScene.stage = stage;
		EndlessScene.material = bed.material;
		EndlessScene.seed = seed;
		EndlessScene.course = new RiverCourse(seed);
		EndlessScene.field = new RiverField(EndlessScene.course);
		EndlessScene.distance = options.distance ?? 8;
		EndlessScene.speed = options.speed ?? SPEED;
		EndlessScene.route = [0];
		EndlessScene.play = options.play === true;
		EndlessScene.hold = options.hold === true;
		EndlessScene.manual = options.manual === true;
		EndlessScene.paddling = true;
		EndlessScene.chase = null;
		EndlessScene.setOrigin(0, 0, -START);
		// Sierra's own valley, water, trees, fish, spray and boats step aside.
		const groups = [ctx.landscape.group, ctx.forest.group, ctx.water.group, ctx.effects.group, ctx.game.group];
		EndlessScene.hidden = groups.flatMap((group) => group.children.filter((child) => child.visible));
		EndlessScene.hidden.forEach((child) => {
			child.visible = false;
		});
		EndlessScene.group = new THREE.Group();
		EndlessScene.group.name = 'Endless river valley';
		ctx.landscape.group.add(EndlessScene.group);
		// The water is drawn with Sierra's water, after the terrain pass it refracts.
		if (!EndlessWater.material) EndlessWater.createMaterial(ctx);
		// Sierra's wake drifts with the endless current, in Sierra's coordinates.
		EndlessWater.current = (x, z) => {
			const { sample, slope } = EndlessScene.waterAt(x + EndlessScene.origin.x, z + EndlessScene.origin.z);
			const speed = riverCurrent(slope, sample.half - sample.island);
			return { vx: Math.sin(sample.heading) * speed, vz: Math.cos(sample.heading) * speed };
		};
		EndlessForest.findMaterials(ctx);
		// Sierra's spray meshes, for the rapids of the endless river.
		EndlessScene.spray = EndlessScene.spray ?? EndlessSpray.create(ctx);
		EndlessScene.spray.forEach((mesh) => ctx.effects.group.add(mesh));
		EndlessScene.waterGroup = new THREE.Group();
		EndlessScene.waterGroup.name = 'Endless river water';
		ctx.water.group.add(EndlessScene.waterGroup);
		if (EndlessScene.play) {
			EndlessScene.kayak = EndlessScene.kayak ?? new EndlessKayak(ctx.sunDir);
			EndlessScene.course.extend(EndlessScene.distance + 20);
			EndlessScene.kayak.place(EndlessScene.pointAt(EndlessScene.distance));
			EndlessScene.waterGroup.add(EndlessScene.kayak.boat);
		}
		EndlessScene.active = true;
		EndlessScene.update(0, true);
		ctx.invalidate(true);
	}

	static disable() {
		if (!EndlessScene.active) return;
		const ctx = EndlessScene.stage.ctx;
		EndlessScene.chunks.forEach((chunk) => EndlessScene.dispose(chunk));
		EndlessScene.chunks.clear();
		EndlessScene.pending = null;
		EndlessScene.clearWater();
		if (EndlessScene.kayak) EndlessScene.waterGroup.remove(EndlessScene.kayak.boat);
		EndlessWater.setWake(null, 0, 0);
		ctx.water.group.remove(EndlessScene.waterGroup);
		(EndlessScene.spray ?? []).forEach((mesh) => ctx.effects.group.remove(mesh));
		ctx.landscape.group.remove(EndlessScene.group);
		EndlessScene.hidden.forEach((child) => {
			child.visible = true;
		});
		EndlessScene.hidden = [];
		delete globalThis.gamesShadowAt;
		delete globalThis.gamesMirrorLevel;
		EndlessScene.active = false;
		ctx.invalidate(true);
	}

	/** Sierra's frame: moves the river on. A check steps it by hand, then the frame only puts the camera back. */
	static frame(dt) {
		EndlessScene.update(EndlessScene.manual ? 0 : dt);
	}

	/** For checks: `count` steps of `dt` seconds, and what the kayak, the water and the camera did. */
	static step(dt, count) {
		return Array.from({ length: count }, () => {
			EndlessScene.update(dt);
			return EndlessScene.probe();
		});
	}

	/** For checks: the kayak, the water and the camera now, in course coordinates. */
	static probe() {
		const { kayak, origin, course, field } = EndlessScene;
		if (!EndlessScene.active || !kayak) return null;
		const water = EndlessScene.waterAt(kayak.x, kayak.z);
		const camera = EndlessScene.stage.ctx.camera.position;
		const samples = course.channels[water.channel].samples;
		const piece = Math.floor((water.sample.s - samples[0].s) / WATER_PIECE);
		return {
			travelled: kayak.travelled,
			kind: water.sample.kind,
			y: kayak.y,
			speed: kayak.ground,
			through: kayak.speed,
			slope: water.slope,
			flow: kayak.flow,
			twist: kayak.twist,
			drifting: kayak.drifting,
			phase: kayak.phase,
			blade: kayak.kayak.blade.side,
			yaw: kayak.yaw,
			heading: water.sample.heading,
			falling: kayak.y > water.level + 0.3,
			level: water.level,
			top: water.top,
			bed: field.sample(kayak.x, kayak.z).y,
			lateral: water.lateral,
			half: water.sample.half,
			covered: EndlessScene.water.has(`${water.channel}:${piece}`),
			camera: camera.y + origin.y,
			cameraTop: EndlessScene.waterAt(camera.x + origin.x, camera.z + origin.z).top,
			chunks: EndlessScene.chunks.size,
			falls: EndlessScene.falls.size,
		};
	}

	/** Called every frame after Sierra moved its own camera, before it draws. */
	static update(dt, all = false) {
		if (!EndlessScene.active) return;
		const { course } = EndlessScene;
		EndlessScene.time += dt;
		if (EndlessScene.play && !EndlessScene.hold) EndlessScene.paddle(dt);
		else EndlessScene.distance += dt * EndlessScene.speed;
		course.extend(EndlessScene.distance + AHEAD + 120);
		const fork = course.openFork;
		if (fork && !EndlessScene.play) {
			// Without a kayak the camera keeps to the first arm of every fork.
			course.choose(fork.arms[0]);
			EndlessScene.route.push(fork.arms[0]);
			course.extend(EndlessScene.distance + AHEAD + 120);
		}
		EndlessScene.field.refresh();
		const eye = EndlessScene.pointAt(EndlessScene.distance);
		if (eye.z - EndlessScene.origin.z > LIMIT) EndlessScene.rebase(eye);
		if (EndlessScene.play) EndlessScene.followKayak(dt);
		else EndlessScene.placeCamera();
		EndlessScene.buildChunks(eye, all);
		EndlessScene.buildWater(eye);
		EndlessScene.sprayUpdate(dt);
	}

	/** Sierra's spray at the stones and rollers of the rapids near the camera. */
	static sprayUpdate(dt) {
		const { origin, field } = EndlessScene;
		const camera = EndlessScene.stage.ctx.camera.position;
		const eye = { x: camera.x + origin.x, z: camera.z + origin.z };
		const stones = [...EndlessScene.chunks.values()]
			.flatMap((chunk) => chunk.userData.rocks ?? [])
			.filter((rock) => rock.rapid > 0.3 && Math.abs(rock.x - eye.x) < 60 && Math.abs(rock.z - eye.z) < 60);
		const roller = () => {
			const sample = EndlessScene.pointAt(EndlessScene.distance - 10 + Math.random() * 65);
			const across = (Math.random() - 0.5) * 1.5 * sample.half;
			const point = { x: sample.x + Math.cos(sample.heading) * across, z: sample.z - Math.sin(sample.heading) * across };
			return field.sample(point.x, point.z).rapid > 0.35 ? point : null;
		};
		const waterAt = (x, z) => {
			const found = EndlessScene.waterAt(x, z);
			return { sample: found.sample, current: riverCurrent(found.slope, found.sample.half - found.sample.island), rapid: field.sample(x, z).rapid };
		};
		const surface = (x, z) => EndlessScene.waterAt(x, z).level + EndlessWater.waveHeight(x - origin.x, z - origin.z);
		// Where the water of each waterfall near the camera strikes its pool.
		const toes = [...EndlessScene.falls.values()].map((falls) => falls.userData.toe);
		// Where the kayak plunged into a pool, Sierra's mist bursts up around it for a moment.
		const kayak = EndlessScene.kayak;
		if (kayak?.splash) {
			EndlessScene.splash = { ...kayak.splash, half: 1.4, until: EndlessScene.time + 0.8 };
			kayak.splash = null;
		}
		if (EndlessScene.splash && EndlessScene.time < EndlessScene.splash.until) toes.push(...Array.from({ length: 3 }, () => EndlessScene.splash));
		const wind = EndlessScene.stage.ctx.params?.wind ?? 1;
		EndlessSpray.update(dt, { origin, eye, stones, roller, waterAt, surface, toes, wind });
	}

	/** Frees the geometry of a chunk: ground, trees and boulders. */
	static dispose(chunk) {
		chunk.traverse((object) => object.geometry?.dispose());
	}

	static clearWater() {
		EndlessScene.water.forEach((mesh) => {
			EndlessScene.waterGroup.remove(mesh);
			mesh.geometry.dispose();
		});
		EndlessScene.water.clear();
		EndlessScene.falls.forEach((falls) => EndlessScene.waterGroup.remove(falls));
		EndlessScene.falls.clear();
	}

	/** Pieces of water for every channel near the camera, dropped again behind it. */
	static buildWater(eye) {
		const { course, field, origin } = EndlessScene;
		const low = eye.z - BEHIND;
		const high = eye.z + AHEAD;
		const wanted = new Set(
			course.channels.flatMap((channel) =>
				Array.from({ length: Math.ceil(channel.samples.length / WATER_PIECE) }, (_, piece) => piece)
					.filter((piece) => {
						const first = channel.samples[piece * WATER_PIECE];
						const last = channel.samples[Math.min(channel.samples.length - 1, (piece + 1) * WATER_PIECE)];
						return last.z >= low && first.z <= high;
					})
					.map((piece) => `${channel.id}:${piece}`),
			),
		);
		[...EndlessScene.water.keys()]
			.filter((id) => !wanted.has(id))
			.forEach((id) => {
				const mesh = EndlessScene.water.get(id);
				EndlessScene.waterGroup.remove(mesh);
				mesh.geometry.dispose();
				EndlessScene.water.delete(id);
			});
		[...wanted]
			.filter((id) => !EndlessScene.water.has(id))
			.forEach((id) => {
				const [channelId, piece] = id.split(':').map(Number);
				const channel = course.channels[channelId];
				const from = piece * WATER_PIECE;
				// One metre of overlap with the next piece, so no gap opens between them.
				const samples = channel.samples.slice(from, from + WATER_PIECE + 1);
				if (samples.length < 2) return;
				const info = field.infos.get(channelId);
				// Arms of a fork lie on top of each other where they part: the river's own arm stays on top.
				const offsetY = EndlessScene.route.includes(channelId) ? 0 : -0.03;
				const depthAt = (x, z, level) => level - field.sample(x, z).y;
				const mesh = EndlessWater.buildRibbon(samples, origin, (row) => info?.foam[from + row] ?? 0, offsetY, depthAt);
				EndlessScene.water.set(id, mesh);
				EndlessScene.waterGroup.add(mesh);
			});
		// Sierra's falls at every waterfall of the pieces in reach.
		const lips = [...wanted].flatMap((id) => {
			const [channelId, piece] = id.split(':').map(Number);
			const samples = course.channels[channelId].samples;
			const from = piece * WATER_PIECE;
			return samples
				.slice(from, from + WATER_PIECE)
				.flatMap((sample, offset) => {
					const next = samples[from + offset + 1];
					return next && sample.level - next.level > FALL_STEP ? [{ key: `${channelId}:${from + offset}`, sample, drop: sample.level - next.level }] : [];
				});
		});
		const keys = new Set(lips.map((lip) => lip.key));
		[...EndlessScene.falls.keys()]
			.filter((key) => !keys.has(key))
			.forEach((key) => {
				EndlessScene.waterGroup.remove(EndlessScene.falls.get(key));
				EndlessScene.falls.delete(key);
			});
		lips
			.filter((lip) => !EndlessScene.falls.has(lip.key))
			.forEach((lip) => {
				const falls = EndlessFalls.create(EndlessScene.stage.ctx, lip.sample, lip.drop, origin);
				if (!falls) return;
				// Where the falling water strikes the pool, a little past the lip.
				const run = curtainRun(lip.drop);
				const { sample } = lip;
				falls.userData.toe = { x: sample.x + Math.sin(sample.heading) * run, z: sample.z + Math.cos(sample.heading) * run, y: sample.level - lip.drop, half: sample.half, heading: sample.heading, strength: Math.min(1, lip.drop / 6) };
				EndlessScene.falls.set(lip.key, falls);
				EndlessScene.waterGroup.add(falls);
			});
	}

	/** A metre of the main channel, by distance along it. */
	static pointAt(distance) {
		const { course, route } = EndlessScene;
		const id = [...route].reverse().find((channel) => course.channels[channel].samples[0].s <= distance) ?? route[0];
		const samples = course.channels[id].samples;
		return samples[Math.max(0, Math.min(samples.length - 1, Math.round(distance - samples[0].s)))];
	}

	/** The channels the kayak can be in: the one it is in, the one before, and both arms of an open fork. */
	static waterAt(x, z) {
		const { course, route } = EndlessScene;
		const fork = course.openFork;
		const ids = [...new Set([...route.slice(-2), ...(fork ? fork.arms : [])])];
		const candidates = ids.map((id) => ({ id, ...course.nearest(course.channels[id], x, z) }));
		const found = candidates.reduce((best, candidate) => (candidate.distance < best.distance ? candidate : best));
		const samples = course.channels[found.id].samples;
		const index = found.sample.s - samples[0].s;
		const before = samples[Math.max(0, index - 2)];
		const after = samples[Math.min(samples.length - 1, index + 2)];
		const sample = found.sample;
		const lateral = (x - sample.x) * Math.cos(sample.heading) - (z - sample.z) * Math.sin(sample.heading);
		// The surface between whole metres, so a chute is a smooth slope and not a flight of steps.
		// Over a waterfall it stays a step: the water falls there.
		const along = (x - sample.x) * Math.sin(sample.heading) + (z - sample.z) * Math.cos(sample.heading);
		const neighbour = samples[Math.max(0, Math.min(samples.length - 1, index + Math.sign(along)))];
		const step = neighbour.level - sample.level;
		const level = Math.abs(step) > FALL_STEP ? sample.level : sample.level + step * Math.min(1, Math.abs(along));
		// Below the lip of a waterfall the curtain arcs out over the pool: the top of the water there. The
		// lip may lie on the channel before a fork, so every channel near the point is asked.
		const curtain = Math.max(
			...candidates.filter((candidate) => candidate.distance < candidate.sample.half + 3).map((candidate) => EndlessScene.curtainAt(candidate, x, z)),
		);
		return { sample, level, top: Math.max(level, curtain), lateral, slope: (before.level - after.level) / Math.max(1, after.s - before.s), channel: found.id };
	}

	/** Height of a waterfall's curtain over a point near a channel (`found`: its nearest metre), or -Infinity. */
	static curtainAt(found, x, z) {
		const samples = EndlessScene.course.channels[found.id].samples;
		const sample = found.sample;
		const position = sample.s - samples[0].s + (x - sample.x) * Math.sin(sample.heading) + (z - sample.z) * Math.cos(sample.heading);
		const lip = [0, 1, 2, 3, 4, 5]
			.map((back) => Math.floor(position) - back)
			.filter((at) => at >= 1 && at < samples.length)
			.find((at) => samples[at - 1].level - samples[at].level > FALL_STEP);
		if (lip === undefined) return -Infinity;
		const top = samples[lip - 1];
		const drop = top.level - samples[lip].level;
		const u = (position - (lip - 1)) / curtainRun(drop);
		return u >= 0 && u <= 1 ? top.level - drop * u * u : -Infinity;
	}

	/** The kayak's step: Sierra's controls in, the river's current, banks, boulders and drops. */
	static paddle(dt) {
		const { kayak, course, stage } = EndlessScene;
		const nav = stage.ctx.nav;
		const input = { axis: nav.axis(), paddling: EndlessScene.paddling, brake: nav.accelerate() < 0 };
		const rocks = [...EndlessScene.chunks.values()].flatMap((chunk) => chunk.userData.rocks ?? []).filter((rock) => Math.abs(rock.x - kayak.x) < 8 && Math.abs(rock.z - kayak.z) < 8);
		const { slope } = kayak.update(dt, input, EndlessScene.waterAt, rocks);
		// At a Y the kayak's own line decides the arm.
		const arm = course.follow(kayak.x, kayak.z);
		if (arm !== null) EndlessScene.route.push(arm);
		EndlessScene.distance = kayak.travelled;
		EndlessScene.slope = slope;
	}

	/**
	 * Sierra's chase view: behind and above the kayak, looking ahead down the river. The camera rides on
	 * the river's smoothed surface, not on the kayak: waves, the bob of the hull and the steps of a rapid
	 * do not shake it, and over a waterfall it follows the kayak down without a jolt.
	 */
	static followKayak(dt) {
		const { kayak, origin } = EndlessScene;
		const camera = EndlessScene.stage.ctx.camera;
		kayak.pose(origin, dt, EndlessScene.slope ?? 0, (x, z) => EndlessScene.waterAt(x + origin.x, z + origin.z).level - origin.y + EndlessWater.waveHeight(x, z));
		const screen = EndlessScene.stage.ctx.renderer.domElement;
		EndlessWater.setWake(kayak, dt, screen ? screen.width * screen.height : 0);
		// The camera does not turn with the kayak: it looks down the river, or up it when the app's view
		// button asks for it, so the player sees the kayak turn. The direction eases over, never jumps.
		const river = EndlessScene.waterAt(kayak.x, kayak.z).sample.heading;
		const wanted = EndlessScene.upstream ? river + Math.PI : river;
		const before = EndlessScene.chase?.facing ?? wanted;
		const facing = before + Math.atan2(Math.sin(wanted - before), Math.cos(wanted - before)) * (dt > 0 ? 1 - Math.exp(-3 * dt) : 0);
		const back = { x: kayak.x - Math.sin(facing) * CHASE_BACK, z: kayak.z - Math.cos(facing) * CHASE_BACK };
		const ahead = { x: kayak.x + Math.sin(facing) * CHASE_AHEAD, z: kayak.z + Math.cos(facing) * CHASE_AHEAD };
		// The surface under the kayak, or the kayak itself while it flies over a waterfall.
		const surface = EndlessScene.waterAt(kayak.x, kayak.z).level;
		const under = kayak.y > surface + 0.05 ? kayak.y : surface;
		const look = EndlessScene.waterAt(ahead.x, ahead.z).level;
		const last = EndlessScene.chase ?? { x: back.x, z: back.z, y: under + CHASE_HEIGHT, rise: 0, look, sink: 0 };
		const follow = (from, to, rate) => from + (to - from) * (dt > 0 ? 1 - Math.exp(-rate * dt) : 1);
		const x = follow(last.x, back.x, 5);
		const z = follow(last.z, back.z, 5);
		// Height and gaze follow like a critically damped spring: no sudden change of speed at a step.
		const spring = (value, speed, target, rate = CHASE_RISE) => {
			const pull = rate * rate * (target - value) - 2 * rate * speed;
			const next = speed + pull * dt;
			return [value + next * dt, next];
		};
		// Above the curtain of a waterfall the camera glides over it, not through it.
		// The goal itself eases in first, so the moment the camera passes the lip and the water under it
		// falls away by metres does not tug at it.
		const goal = follow(last.goal ?? last.y, Math.max(under + CHASE_HEIGHT, EndlessScene.waterAt(x, z).top + 1.4), 6);
		const [y, rise] = spring(last.y, last.rise, goal);
		// Over the lip the view tips down after the kayak, along the falling water into the pool, like
		// Sierra's camera at its falls.
		const [gaze, sink] = spring(last.look, last.sink, kayak.onCurtain ? kayak.y - 1.6 : Math.min(look, under), GAZE_RISE);
		const chase = { x, z, y, rise, look: gaze, sink, goal, facing };
		EndlessScene.chase = chase;
		// Never below the kayak's head and never inside a curtain, also when the spring lags behind.
		const height = Math.max(chase.y, kayak.y + 1.1, EndlessScene.waterAt(x, z).top + 0.9);
		camera.position.set(chase.x - origin.x, height - origin.y, chase.z - origin.z);
		camera.lookAt(ahead.x - origin.x, chase.look + 0.5 - origin.y, ahead.z - origin.z);
		camera.updateMatrixWorld();
	}

	/** Where the camera rides across a metre of the river: in the middle, or beside an island. */
	static riding(sample) {
		const aside = sample.island > 0.4 ? (sample.island + sample.half) / 2 : 0;
		return { x: sample.x + Math.cos(sample.heading) * aside, z: sample.z - Math.sin(sample.heading) * aside, level: sample.level };
	}

	static placeCamera() {
		const { origin, distance } = EndlessScene;
		const camera = EndlessScene.stage.ctx.camera;
		const eye = EndlessScene.riding(EndlessScene.pointAt(distance));
		const target = EndlessScene.riding(EndlessScene.pointAt(distance + 16));
		camera.position.set(eye.x - origin.x, eye.level - origin.y + 2.3, eye.z - origin.z);
		camera.lookAt(target.x - origin.x, target.level - origin.y + 0.4, target.z - origin.z);
		camera.updateMatrixWorld();
	}

	/** Moves the whole valley back towards the start, so the numbers stay small. */
	static rebase(eye) {
		EndlessScene.chunks.forEach((chunk) => {
			EndlessScene.group.remove(chunk);
			EndlessScene.dispose(chunk);
		});
		EndlessScene.chunks.clear();
		EndlessScene.clearWater();
		EndlessScene.setOrigin(EndlessScene.origin.x, eye.level, eye.z - START);
		EndlessScene.stage.ctx.invalidate(true);
	}

	static buildChunks(eye, all) {
		const first = Math.floor((eye.z - BEHIND) / CHUNK);
		const last = Math.floor((eye.z + AHEAD) / CHUNK);
		[...EndlessScene.chunks.keys()]
			.filter((index) => index < first - 1 || index > last + 1)
			.forEach((index) => {
				const chunk = EndlessScene.chunks.get(index);
				EndlessScene.group.remove(chunk);
				EndlessScene.dispose(chunk);
				EndlessScene.chunks.delete(index);
			});
		const pending = EndlessScene.pending;
		if (pending && (pending.index < first - 1 || pending.index > last + 1 || pending.origin !== EndlessScene.origin)) EndlessScene.pending = null;
		const started = performance.now();
		const budget = { left: true };
		while (budget.left) {
			if (!EndlessScene.pending) {
				const next = range(last - first + 1)
					.map((offset) => first + offset)
					.filter((index) => !EndlessScene.chunks.has(index))
					// The nearest chunk first.
					.sort((a, b) => Math.abs(a * CHUNK - eye.z) - Math.abs(b * CHUNK - eye.z))[0];
				if (next === undefined) return;
				EndlessScene.pending = new ChunkBuilder(next);
			}
			const builder = EndlessScene.pending;
			builder.addRow();
			if (builder.done) {
				const mesh = builder.finish();
				EndlessScene.chunks.set(builder.index, mesh);
				EndlessScene.group.add(mesh);
				EndlessScene.pending = null;
				EndlessScene.stage.ctx.invalidate(true);
			}
			budget.left = all || performance.now() - started < BUILD_BUDGET_MS;
		}
	}

	/** The columns of a chunk: fine across the water and its banks, coarse towards the mountains. */
	static columns(z0, z1) {
		const samples = EndlessScene.course.channels.flatMap((channel) => channel.samples.filter((sample) => sample.z >= z0 - 12 && sample.z <= z1 + 12));
		const reach = samples.reduce(
			(span, sample) => ({ low: Math.min(span.low, sample.x - sample.half), high: Math.max(span.high, sample.x + sample.half) }),
			{ low: Infinity, high: -Infinity },
		);
		const low = Number.isFinite(reach.low) ? reach.low : -20;
		const high = Number.isFinite(reach.high) ? reach.high : 20;
		const firstFine = Math.floor((low - FINE_MARGIN) / ROW);
		const lastFine = Math.ceil((high + FINE_MARGIN) / ROW);
		const fine = range(lastFine - firstFine + 1).map((offset) => (firstFine + offset) * ROW);
		const left = COARSE.map((step) => fine[0] - step).reverse();
		const right = COARSE.map((step) => fine[fine.length - 1] + step);
		return [...left, ...fine, ...right];
	}
}

/** Builds the ground of one chunk a row at a time, so a frame never waits for a whole chunk. */
class ChunkBuilder {
	constructor(index) {
		this.index = index;
		this.origin = EndlessScene.origin;
		this.z0 = index * CHUNK;
		this.xs = EndlessScene.columns(this.z0, this.z0 + CHUNK);
		this.cols = this.xs.length;
		this.rows = ROWS + 1;
		this.row = 0;
		this.positions = new Float32Array(this.rows * this.cols * 3);
		this.site = new Float32Array(this.rows * this.cols * 4);
		this.grain = new Float32Array(this.rows * this.cols * 4);
	}

	get done() {
		return this.forest !== undefined;
	}

	/** One row of ground per call, and once all rows stand, the trees and boulders in one more call. */
	addRow() {
		if (this.row >= this.rows) {
			this.forest = EndlessForest.build(EndlessScene.field, EndlessScene.seed, this.index, this.z0, this.z0 + CHUNK, this.xs, this.origin);
			return;
		}
		const { field } = EndlessScene;
		const { origin, row, cols } = this;
		const z = this.z0 + row * ROW;
		this.xs.forEach((x, col) => {
			const k = row * cols + col;
			const ground = field.sample(x, z);
			this.positions.set([x - origin.x, ground.y - origin.y, z - origin.z], k * 3);
			this.site.set([ground.y - ground.level, ground.edge, 1, noise(x * 0.11, z * 0.11) + noise(x * 0.47, z * 0.47) * 0.26], k * 4);
			// Sand, gravel, silt and scour: Sierra's resting bed, coarser in chutes, finer in plunge pools.
			this.grain.set([0.37 - 0.15 * ground.rapid, 0.56 + 0.3 * ground.rapid, 0.07 + 0.12 * Math.min(1, ground.pool), 0], k * 4);
		});
		this.row += 1;
	}

	finish() {
		const { rows, cols } = this;
		const indices = range(rows - 1).flatMap((row) =>
			range(cols - 1).flatMap((col) => {
				const k = (row + 1) * cols + col + 1;
				return [k - cols - 1, k - 1, k - cols, k - cols, k - 1, k];
			}),
		);
		const surface = new THREE.BufferGeometry();
		surface.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
		surface.setIndex(indices);
		surface.computeVertexNormals();
		// Skirts hang from the first and last row: neighbouring chunks have other columns far out, the
		// skirt closes the slits between them.
		const count = rows * cols;
		const edges = [0, rows - 1].map((row) => range(cols).map((col) => row * cols + col));
		const skirt = edges.flat();
		const extend = (array, size, change) => {
			const grown = new Float32Array(array.length + skirt.length * size);
			grown.set(array);
			skirt.forEach((vertex, i) => {
				const values = Array.from(array.subarray(vertex * size, vertex * size + size));
				grown.set(change ? change(values) : values, (count + i) * size);
			});
			return grown;
		};
		const skirtIndices = edges.flatMap((edge, side) =>
			range(cols - 1).flatMap((col) => {
				const a = edge[col];
				const b = edge[col + 1];
				const c = count + side * cols + col;
				const d = c + 1;
				// Both windings, the slit can be seen from either side.
				return [a, c, b, b, c, d, a, b, c, b, d, c];
			}),
		);
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.BufferAttribute(extend(this.positions, 3, ([x, y, z]) => [x, y - 6, z]), 3));
		geometry.setAttribute('normal', new THREE.BufferAttribute(extend(surface.attributes.normal.array, 3), 3));
		geometry.setAttribute('site', new THREE.BufferAttribute(extend(this.site, 4), 4));
		geometry.setAttribute('grain', new THREE.BufferAttribute(extend(this.grain, 4), 4));
		geometry.setIndex(new THREE.BufferAttribute(new Uint32Array([...indices, ...skirtIndices]), 1));
		surface.dispose();
		geometry.computeBoundingBox();
		geometry.computeBoundingSphere();
		const mesh = new THREE.Mesh(geometry, EndlessScene.material);
		mesh.name = `Endless valley ${this.index}`;
		mesh.receiveShadow = true;
		mesh.castShadow = true;
		const chunk = new THREE.Group();
		chunk.name = `Endless chunk ${this.index}`;
		chunk.add(mesh, ...this.forest.meshes);
		chunk.userData.rocks = this.forest.rocks;
		return chunk;
	}
}
