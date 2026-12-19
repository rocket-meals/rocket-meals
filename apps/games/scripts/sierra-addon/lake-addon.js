/**
 * lake-addon.js – extras of the Games app for "Sierra Water" (MIT / CC BY 4.0, @rehan,
 * https://patch.gg/rehan/sierra-water). `build-sierra.mjs` bundles this module together with Sierra,
 * the Sierra source itself stays unchanged.
 *
 * - Shore ride: an autopilot for the motor boat and the kayak. It drives a loop along the shore of
 *   Mirror Lake and only takes the helm while nobody holds a steering arrow.
 * - Map: a top down map of the lake with the water, the area a boat may drive in, the shore route
 *   and the own boat.
 * - River run with gates: Sierra's own whitewater course with its pylons, from the top of the valley
 *   over the 12 m falls, again and again.
 * - Endless river run: a river without end for the kayak, generated while it paddles (`endless/`):
 *   bends, tight L bends, steep chutes, waterfalls, islands and Y forks, with Sierra's terrain
 *   material, its water optics, forest and light.
 *
 * The app switches both through the `games-host` channel:
 *   { type: 'pilot', enabled }               shore ride on or off
 *   { type: 'map', visible, texts }          show or hide the map, texts come translated from the app
 *   { type: 'river', enabled }               endless river run on or off (the app sets Sierra's scene to kayak)
 *   { type: 'rapids', enabled }              Sierra's river run with gates on or off (kayak scene as well)
 *   { type: 'riverView', upstream }          on the river the camera looks downstream, or upstream
 *   { type: 'endless', enabled, seed, distance, speed, play }   the endless river for checks: a
 *                                            camera that glides down it, or with play the kayak
 * and hears back { type: 'map', visible: false } when the map was closed inside the scene.
 */
import { level, ground, rocks, islets, clamp } from '../../sierra-water/src/world.js';
import { lakeBounds, lakeStart, lakeEnd } from '../../sierra-water/src/kayak.js';
import { EndlessScene } from './endless/endless-scene.js';

const CHANNEL = 'games-host';

/** How far the route keeps off the drivable edge, in metres. The boat needs more room to turn. */
const ROUTE_INSET = { launch: 6, kayak: 3 };
/** The point the autopilot aims for lies this far ahead on the route, in metres. */
const LOOK_AHEAD = { launch: 15, kayak: 8 };
const ROUTE_STEP = 2;
const STEER_GAIN = 1.7;

/** The map shows the lake and a strip of the shore around it, in world metres. */
const MAP_AREA = { left: -104, right: 86, near: 150, far: 274 };
const MAP_RESOLUTION = 1;

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);

/** Moves every point towards the average of its neighbours, the loop stays closed. */
function smoothLoop(points, passes) {
	return range(1, passes, 1).reduce(
		(current) =>
			current.map((point, index) => {
				const before = current[(index - 1 + current.length) % current.length];
				const after = current[(index + 1) % current.length];
				return { x: (before.x + 2 * point.x + after.x) / 4, z: (before.z + 2 * point.z + after.z) / 4 };
			}),
		points,
	);
}

/** Points between two points, without the first one. */
const between = (from, to, step) => {
	const count = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.z - from.z) / step));
	return range(1, count, 1).map((index) => ({ x: from.x + ((to.x - from.x) * index) / count, z: from.z + ((to.z - from.z) * index) / count }));
};

/**
 * The shore route: up the right shore, across the far end, down the left shore and back across the
 * mouth of the river. It keeps an inset off the edge Sierra itself allows the boat to drive in.
 */
export function shoreRoute(launch) {
	const inset = launch ? ROUTE_INSET.launch : ROUTE_INSET.kayak;
	const near = lakeStart + inset + 2;
	const far = lakeEnd - inset;
	const side = (z, sign) => {
		const bounds = lakeBounds(z, launch);
		const middle = (bounds.left + bounds.right) / 2;
		const room = Math.max(0, (bounds.right - bounds.left) / 2 - inset);
		return { x: middle + sign * room, z };
	};
	const right = range(near, far, ROUTE_STEP).map((z) => side(z, 1));
	const left = range(near, far, ROUTE_STEP)
		.reverse()
		.map((z) => side(z, -1));
	const loop = [...right, ...between(right[right.length - 1], left[0], 4).slice(0, -1), ...left, ...between(left[left.length - 1], right[0], 4).slice(0, -1)];
	const smooth = smoothLoop(loop, 6);
	const lengths = smooth.map((point, index) => {
		const next = smooth[(index + 1) % smooth.length];
		return Math.hypot(next.x - point.x, next.z - point.z);
	});
	return { points: smooth, lengths };
}

/** Steering for one game step: -1 (left) to 1 (right), like Sierra's own `axis`. */
export function pilotAxis(route, state, x, z, yaw, lookAhead) {
	const count = route.points.length;
	const distance = (index) => Math.hypot(route.points[index % count].x - x, route.points[index % count].z - z);
	// After a restart the boat is somewhere else: search the whole loop again.
	if (state.index !== null && distance(state.index) > 25) state.index = null;
	// Search the whole loop once, afterwards only a bit ahead, so the boat never jumps to the other shore.
	const candidates = state.index === null ? range(0, count - 1, 1) : range(state.index, state.index + 24, 1);
	const nearest = candidates.reduce((best, index) => (distance(index) < distance(best) ? index : best), candidates[0]) % count;
	state.index = nearest;
	const ahead = range(0, count - 1, 1).reduce(
		(walk, step) => {
			if (walk.done) return walk;
			const travelled = walk.travelled + route.lengths[(nearest + step) % count];
			return travelled >= lookAhead ? { index: (nearest + step + 1) % count, travelled, done: true } : { index: walk.index, travelled, done: false };
		},
		{ index: nearest, travelled: 0, done: false },
	);
	const target = route.points[ahead.index];
	const wanted = Math.atan2(target.x - x, target.z - z);
	// Sierra turns the boat to a smaller yaw for a positive axis.
	return clamp(-wrap(wanted - yaw) * STEER_GAIN, -1, 1);
}

class Pilot {
	static enabled = false;
	static routes = { launch: null, kayak: null };
	static state = { index: null, launch: null };

	static route(launch) {
		const key = launch ? 'launch' : 'kayak';
		if (!Pilot.routes[key]) Pilot.routes[key] = shoreRoute(launch);
		return Pilot.routes[key];
	}

	/** Wraps Sierra's input, so the pilot only steers while nobody holds an arrow. */
	static attach(stage) {
		const nav = stage.ctx.nav;
		const game = stage.ctx.game;
		const manual = nav.axis;
		nav.axis = () => {
			const own = manual();
			// On the endless river the kayak is steered by hand only, Sierra's hidden lake boat does not count.
			if (own !== 0 || !Pilot.enabled || !game.active || !game.lake || game.moored || EndlessScene.active) {
				Pilot.state.index = null;
				return own;
			}
			if (Pilot.state.launch !== game.launch) {
				Pilot.state.launch = game.launch;
				Pilot.state.index = null;
			}
			const lookAhead = game.launch ? LOOK_AHEAD.launch : LOOK_AHEAD.kayak;
			return pilotAxis(Pilot.route(game.launch), Pilot.state, game.boat.position.x, game.boat.position.z, game.boat.rotation.y, lookAhead);
		};
	}
}

/**
 * Endless river run: the endless engine (`endless/`), a river that is generated while the kayak
 * paddles down it, with Sierra's terrain, water, forest and light. No finish, no restart. A counter
 * shows the metres paddled.
 */
class River {
	static enabled = false;
	static ui = null;

	static set(enabled) {
		River.enabled = enabled;
		EndlessScene.paddling = true;
		EndlessScene.upstream = false;
		document.documentElement.classList.toggle('games-river', enabled);
		Endless.set(enabled, undefined, { play: true });
	}

	static build() {
		const ui = document.createElement('div');
		ui.id = 'games-river-ui';
		ui.innerHTML = '<div class="games-river-distance"><span class="games-river-metres">0</span> m</div>';
		document.body.appendChild(ui);
		return ui;
	}

	/**
	 * On the endless river a tap on Faster (or W) switches paddling on and off, like a paddler who
	 * paddles or lets the kayak drift. Brake (or S) stays a held button: the paddler back paddles.
	 */
	static listen() {
		const toggle = () => {
			if (!EndlessScene.active || !EndlessScene.play) return;
			EndlessScene.paddling = !EndlessScene.paddling;
		};
		document.addEventListener('pointerup', (event) => {
			const button = event.target instanceof Element ? event.target.closest('[data-hold]') : null;
			if (button?.dataset.hold === 'up') toggle();
		});
		window.addEventListener('keydown', (event) => {
			if (event.repeat) return;
			const key = event.key.toLowerCase();
			if (key === 'w' || key === 'arrowup') toggle();
		});
	}

	/** Shows on the Faster button whether the kayak paddles. */
	static label() {
		const endless = EndlessScene.active && EndlessScene.play;
		const label = document.getElementById('throttle');
		const paddling = endless && EndlessScene.paddling;
		if (endless && label) {
			const wanted = paddling ? 'Paddling' : 'Paddle';
			if (label.textContent !== wanted) label.textContent = wanted;
		} else if (label && (label.textContent === 'Paddling' || label.textContent === 'Paddle')) label.textContent = 'Faster';
		const button = document.querySelector('[data-hold="up"]');
		if (button && endless) button.setAttribute('aria-pressed', String(paddling));
		document.documentElement.classList.toggle('games-paddling', paddling);
	}

	/** Keeps the metre counter up to date. */
	static watch() {
		River.label();
		if (River.enabled && EndlessScene.active && EndlessScene.kayak) {
			if (!River.ui) River.ui = River.build();
			const metres = String(Math.max(0, Math.floor(EndlessScene.kayak.travelled)));
			const label = River.ui.querySelector('.games-river-metres');
			if (label.textContent !== metres) label.textContent = metres;
		}
		window.setTimeout(River.watch, 100);
	}
}

/** The run with gates cuts back to the top a little before the river opens into the lake. */
const RAPIDS_END = 150;
const RAPIDS_FADE_MS = 450;

/**
 * River run with gates: Sierra's own whitewater course with its pylons (`game.start()`, which no
 * activity of Sierra's own starts), over Sierra's whole river from the top of the valley
 * (`gamesRiverStart`, set by the head script) down the upper rapids, over the 12 m falls and through
 * the lower rapids. Just before the lake a short fade takes the kayak back to the top, so the run
 * never ends. A counter shows the metres paddled over all laps.
 */
class Rapids {
	static enabled = false;
	static fading = false;
	static laps = 0;
	static ui = null;

	static top() {
		return globalThis.gamesRiverStart ?? -6;
	}

	static set(enabled) {
		Rapids.enabled = enabled;
		Rapids.laps = 0;
		document.documentElement.classList.toggle('games-rapids', enabled);
		const stage = window.sierra;
		const game = stage?.ctx?.game;
		// Back to paddling on the lake, if the kayak is still on the river.
		if (!enabled && stage?.scene === 'kayak' && game?.active && !game.lake) stage.recenter();
	}

	static build() {
		const ui = document.createElement('div');
		ui.id = 'games-rapids-ui';
		ui.innerHTML = '<div class="games-river-distance"><span class="games-river-metres">0</span> m</div><div class="games-river-fade"></div>';
		document.body.appendChild(ui);
		return ui;
	}

	static begin(game, stage) {
		game.fitChase(false);
		game.start();
		stage.ctx.invalidate(true);
	}

	/** Keeps the kayak on the river: starts the run, and takes it back to the top before the lake. */
	static watch() {
		const stage = window.sierra;
		const game = stage?.ctx?.game;
		if (Rapids.enabled && !Rapids.fading && stage?.scene === 'kayak' && game?.active) {
			if (game.lake) {
				Rapids.laps = 0;
				Rapids.begin(game, stage);
			} else if (game.boat.position.z > RAPIDS_END || game.finished) {
				// Fade out, back to the top, fade in. The fade hides the cut.
				Rapids.fading = true;
				Rapids.ui?.classList.add('fading');
				window.setTimeout(() => {
					Rapids.laps += 1;
					Rapids.begin(game, stage);
					window.setTimeout(() => {
						Rapids.ui?.classList.remove('fading');
						Rapids.fading = false;
					}, 150);
				}, RAPIDS_FADE_MS);
			}
		}
		if (Rapids.enabled && game?.active && !game.lake) {
			if (!Rapids.ui) Rapids.ui = Rapids.build();
			const metres = String(Math.max(0, Math.floor(Rapids.laps * (RAPIDS_END - Rapids.top()) + game.boat.position.z - Rapids.top())));
			const label = Rapids.ui.querySelector('.games-river-metres');
			if (label.textContent !== metres) label.textContent = metres;
		}
		window.setTimeout(Rapids.watch, 100);
	}
}

/** The map: drawn once into a picture, only the boat moves on top of it. */
class LakeMap {
	static root = null;
	static pictures = { launch: null, kayak: null };
	static picture = null;
	static frame = 0;
	/** On a portrait screen the map is turned a quarter, so the wide lake uses the height. */
	static portrait = false;
	static texts = { title: 'Map', drivable: 'Drivable', route: 'Shore route', you: 'You' };

	static toScreen(x, z, box, portrait = false) {
		// Looking from the start along +z, +x lies on the left. The map shows it the same way.
		const u = (MAP_AREA.right - x) / (MAP_AREA.right - MAP_AREA.left);
		const v = (MAP_AREA.far - z) / (MAP_AREA.far - MAP_AREA.near);
		// Turned a quarter to the left: the far end of the lake is on the left.
		return portrait ? { x: box.x + v * box.width, y: box.y + (1 - u) * box.height } : { x: box.x + u * box.width, y: box.y + v * box.height };
	}

	/** The drivable area and the route differ a bit between the boat and the kayak. */
	static drawPicture(launch) {
		const columns = Math.round((MAP_AREA.right - MAP_AREA.left) / MAP_RESOLUTION);
		const rows = Math.round((MAP_AREA.far - MAP_AREA.near) / MAP_RESOLUTION);
		const scale = 4;
		const canvas = document.createElement('canvas');
		canvas.width = columns * scale;
		canvas.height = rows * scale;
		const context = canvas.getContext('2d');
		const box = { x: 0, y: 0, width: canvas.width, height: canvas.height };
		const pixels = context.createImageData(columns, rows);
		range(0, rows - 1, 1).forEach((row) => {
			const z = MAP_AREA.far - (row + 0.5) * MAP_RESOLUTION;
			const water = level(z);
			range(0, columns - 1, 1).forEach((column) => {
				const x = MAP_AREA.right - (column + 0.5) * MAP_RESOLUTION;
				const depth = water - ground(x, z);
				const offset = (row * columns + column) * 4;
				const shade = clamp(depth / 9, 0, 1);
				const color = depth > 0 ? [70 - 40 * shade, 150 - 60 * shade, 190 - 30 * shade] : [58 + 20 * clamp(-depth / 30, 0, 1), 74 + 14 * clamp(-depth / 30, 0, 1), 60];
				pixels.data[offset] = color[0];
				pixels.data[offset + 1] = color[1];
				pixels.data[offset + 2] = color[2];
				pixels.data[offset + 3] = 255;
			});
		});
		const raw = document.createElement('canvas');
		raw.width = columns;
		raw.height = rows;
		raw.getContext('2d').putImageData(pixels, 0, 0);
		context.imageSmoothingEnabled = true;
		context.drawImage(raw, 0, 0, canvas.width, canvas.height);

		// Rocks and islets above the water.
		context.fillStyle = 'rgba(150, 150, 140, 0.9)';
		rocks
			.filter((rock) => rock.z > MAP_AREA.near && rock.y + rock.ry > level(rock.z))
			.forEach((rock) => {
				const point = LakeMap.toScreen(rock.x, rock.z, box);
				context.beginPath();
				context.ellipse(point.x, point.y, (rock.rx * box.width) / (MAP_AREA.right - MAP_AREA.left), (rock.rz * box.height) / (MAP_AREA.far - MAP_AREA.near), -rock.rot, 0, Math.PI * 2);
				context.fill();
			});
		context.fillStyle = 'rgba(70, 92, 62, 1)';
		islets.forEach(([x, z, rx, rz]) => {
			const point = LakeMap.toScreen(x, z, box);
			context.beginPath();
			context.ellipse(point.x, point.y, (rx * box.width) / (MAP_AREA.right - MAP_AREA.left), (rz * box.height) / (MAP_AREA.far - MAP_AREA.near), 0, 0, Math.PI * 2);
			context.fill();
		});

		// The area Sierra lets the boat drive in.
		const zs = range(lakeStart, lakeEnd, 1);
		const outline = [...zs.map((z) => ({ x: lakeBounds(z, launch).right, z })), ...[...zs].reverse().map((z) => ({ x: lakeBounds(z, launch).left, z }))];
		context.beginPath();
		outline.forEach((point, index) => {
			const screen = LakeMap.toScreen(point.x, point.z, box);
			if (index === 0) context.moveTo(screen.x, screen.y);
			else context.lineTo(screen.x, screen.y);
		});
		context.closePath();
		context.fillStyle = 'rgba(255, 255, 255, 0.12)';
		context.fill();
		context.strokeStyle = 'rgba(255, 255, 255, 0.75)';
		context.lineWidth = 3;
		context.setLineDash([]);
		context.stroke();

		// The shore route.
		const route = Pilot.route(launch).points;
		context.beginPath();
		route.forEach((point, index) => {
			const screen = LakeMap.toScreen(point.x, point.z, box);
			if (index === 0) context.moveTo(screen.x, screen.y);
			else context.lineTo(screen.x, screen.y);
		});
		context.closePath();
		context.strokeStyle = '#ffd36b';
		context.lineWidth = 5;
		context.setLineDash([18, 12]);
		context.stroke();
		return canvas;
	}

	static build() {
		const root = document.createElement('div');
		root.id = 'games-map';
		root.innerHTML = `
			<div class="games-map-card" role="dialog" aria-modal="true">
				<div class="games-map-head"><strong class="games-map-title"></strong><button class="games-map-close" type="button">×</button></div>
				<div class="games-map-stage"><canvas class="games-map-picture"></canvas><canvas class="games-map-boat"></canvas></div>
				<div class="games-map-legend">
					<span><i class="games-map-key drivable"></i><span class="games-map-drivable"></span></span>
					<span><i class="games-map-key route"></i><span class="games-map-route"></span></span>
					<span><i class="games-map-key you"></i><span class="games-map-you"></span></span>
				</div>
			</div>`;
		const close = () => {
			LakeMap.hide();
			if (window.parent !== window) window.parent.postMessage({ channel: CHANNEL, type: 'map', visible: false }, '*');
		};
		root.addEventListener('pointerdown', (event) => {
			if (event.target === root) close();
		});
		root.querySelector('.games-map-close').addEventListener('click', close);
		document.body.appendChild(root);
		return root;
	}

	static layout() {
		LakeMap.portrait = window.innerHeight > window.innerWidth;
		const wide = (MAP_AREA.right - MAP_AREA.left) / (MAP_AREA.far - MAP_AREA.near);
		const ratio = LakeMap.portrait ? 1 / wide : wide;
		const width = Math.min(window.innerWidth - 44, (window.innerHeight - 190) * ratio);
		const height = width / ratio;
		const dpr = Math.min(window.devicePixelRatio || 1, 3);
		LakeMap.root.querySelectorAll('.games-map-stage canvas').forEach((canvas) => {
			canvas.style.width = `${width}px`;
			canvas.style.height = `${height}px`;
			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
		});
		const picture = LakeMap.root.querySelector('.games-map-picture');
		const context = picture.getContext('2d');
		if (LakeMap.portrait) {
			context.save();
			context.translate(0, picture.height);
			context.rotate(-Math.PI / 2);
			context.drawImage(LakeMap.picture, 0, 0, picture.height, picture.width);
			context.restore();
		} else {
			context.drawImage(LakeMap.picture, 0, 0, picture.width, picture.height);
		}
	}

	static drawBoat() {
		const canvas = LakeMap.root.querySelector('.games-map-boat');
		const context = canvas.getContext('2d');
		context.clearRect(0, 0, canvas.width, canvas.height);
		const game = window.sierra?.ctx?.game;
		if (game?.active && game.lake) {
			const box = { x: 0, y: 0, width: canvas.width, height: canvas.height };
			const point = LakeMap.toScreen(game.boat.position.x, game.boat.position.z, box, LakeMap.portrait);
			const size = Math.max(canvas.width, canvas.height) / 34;
			context.save();
			context.translate(point.x, point.y);
			// Yaw 0 points to +z (up on the map), a larger yaw turns towards +x (left on the map).
			context.rotate(-game.boat.rotation.y - (LakeMap.portrait ? Math.PI / 2 : 0));
			context.beginPath();
			context.moveTo(0, -size);
			context.lineTo(size * 0.62, size * 0.75);
			context.lineTo(0, size * 0.4);
			context.lineTo(-size * 0.62, size * 0.75);
			context.closePath();
			context.fillStyle = '#ff5a4f';
			context.strokeStyle = '#ffffff';
			context.lineWidth = size / 6;
			context.fill();
			context.stroke();
			context.restore();
		}
		LakeMap.frame = requestAnimationFrame(LakeMap.drawBoat);
	}

	static show(texts) {
		LakeMap.texts = { ...LakeMap.texts, ...texts };
		if (!LakeMap.root) LakeMap.root = LakeMap.build();
		const game = window.sierra?.ctx?.game;
		const key = game?.active && game.lake && !game.launch ? 'kayak' : 'launch';
		if (!LakeMap.pictures[key]) LakeMap.pictures[key] = LakeMap.drawPicture(key === 'launch');
		LakeMap.picture = LakeMap.pictures[key];
		LakeMap.root.querySelector('.games-map-title').textContent = LakeMap.texts.title;
		LakeMap.root.querySelector('.games-map-drivable').textContent = LakeMap.texts.drivable;
		LakeMap.root.querySelector('.games-map-route').textContent = LakeMap.texts.route;
		LakeMap.root.querySelector('.games-map-you').textContent = LakeMap.texts.you;
		LakeMap.root.querySelector('.games-map-close').setAttribute('aria-label', LakeMap.texts.close ?? 'Close');
		LakeMap.root.classList.add('open');
		LakeMap.layout();
		cancelAnimationFrame(LakeMap.frame);
		LakeMap.drawBoat();
	}

	static hide() {
		cancelAnimationFrame(LakeMap.frame);
		LakeMap.root?.classList.remove('open');
	}
}

/** Switches the endless river on and off and runs it once per frame, after Sierra moved its camera. */
class Endless {
	static wanted = null;

	static attach(stage) {
		const forest = stage.ctx.forest;
		const update = forest.update;
		forest.update = (dt, time) => {
			update(dt, time);
			EndlessScene.frame(dt);
		};
		if (Endless.wanted) EndlessScene.enable(stage, Endless.wanted.seed, Endless.wanted);
	}

	/**
	 * `options`: `play` puts the kayak on the river. For checks: `distance` (metres to start at), `speed`
	 * (of the gliding camera), `hold` (the kayak stays where it was put, the camera still follows it) and
	 * `manual` (the river only moves through `window.gamesEndlessStep`).
	 */
	static set(enabled, seed, options = {}) {
		const valid = (value) => (Number.isFinite(value) ? value : undefined);
		Endless.wanted = enabled
			? { seed: valid(seed) ?? Math.floor(Math.random() * 100000), distance: valid(options.distance), speed: valid(options.speed), play: options.play === true, hold: options.hold === true, manual: options.manual === true }
			: null;
		if (!window.sierra) return;
		EndlessScene.disable();
		if (enabled) EndlessScene.enable(window.sierra, Endless.wanted.seed, Endless.wanted);
		else EndlessScene.disable();
	}
}

const STYLE = `
#games-river-ui{display:none}
html.games-river #games-river-ui{display:block}
#games-rapids-ui{display:none}
html.games-rapids #games-rapids-ui{display:block}
.games-river-fade{position:fixed;inset:0;z-index:40;background:#0d1d22;opacity:0;pointer-events:none;transition:opacity .4s ease}
#games-rapids-ui.fading .games-river-fade{opacity:1}
.games-river-distance{position:fixed;z-index:30;left:50%;transform:translateX(-50%);top:calc(var(--games-top, 0px) + 18px);padding:8px 14px;border-radius:18px;background:rgba(8,16,30,.55);color:#fff;font:600 15px/1 system-ui,-apple-system,sans-serif;transition:opacity .35s ease}
html.games-ui-hidden .games-river-distance{opacity:0}
html.games-paddling [data-hold="up"]{background:#f6c96b;color:#14212b}
#games-map{position:fixed;inset:0;z-index:50;display:none;align-items:center;justify-content:center;background:rgba(6,12,22,.62);font:14px/1.3 system-ui,-apple-system,sans-serif;color:#fff}
#games-map.open{display:flex}
.games-map-card{background:rgba(14,24,38,.94);border-radius:18px;padding:12px;max-width:calc(100vw - 20px);box-shadow:0 10px 40px rgba(0,0,0,.4)}
.games-map-head{display:flex;align-items:center;justify-content:space-between;padding:0 2px 10px 6px;font-size:16px}
.games-map-close{width:36px;height:36px;border-radius:18px;border:0;background:rgba(255,255,255,.14);color:#fff;font-size:24px;line-height:1;cursor:pointer}
.games-map-stage{position:relative;border-radius:12px;overflow:hidden}
.games-map-stage canvas{display:block}
.games-map-boat{position:absolute;left:0;top:0}
.games-map-legend{display:flex;flex-wrap:wrap;gap:6px 16px;padding:10px 6px 2px;font-size:13px;opacity:.9}
.games-map-legend>span{display:flex;align-items:center;gap:6px}
.games-map-key{display:inline-block;width:18px;height:10px;border-radius:3px}
.games-map-key.drivable{background:rgba(255,255,255,.2);border:1.5px solid rgba(255,255,255,.75)}
.games-map-key.route{height:0;border-top:3px dashed #ffd36b;border-radius:0}
.games-map-key.you{width:12px;height:12px;border-radius:6px;background:#ff5a4f;border:1.5px solid #fff}
`;

function start() {
	// For the browser check (check-in-browser.mjs): what the endless river is doing.
	Object.defineProperty(window, 'gamesEndless', {
		get: () => ({ active: EndlessScene.active, play: EndlessScene.play, upstream: EndlessScene.upstream, metres: EndlessScene.kayak?.travelled ?? 0, chunks: EndlessScene.chunks.size, water: EndlessScene.water.size, probe: EndlessScene.probe() }),
	});
	// For check-endless-river.mjs: steps the endless river by hand (`manual`) and reports every step.
	window.gamesEndlessStep = (dt, count) => EndlessScene.step(dt, count);
	const style = document.createElement('style');
	style.textContent = STYLE;
	document.head.appendChild(style);
	window.addEventListener('message', (event) => {
		const message = event.data;
		if (!message || message.channel !== CHANNEL) return;
		if (message.type === 'pilot') Pilot.enabled = message.enabled === true;
		if (message.type === 'river') River.set(message.enabled === true);
		if (message.type === 'riverView') EndlessScene.upstream = message.upstream === true;
		if (message.type === 'rapids') Rapids.set(message.enabled === true);
		if (message.type === 'endless') Endless.set(message.enabled === true, message.seed, message);
		if (message.type === 'map') {
			if (message.visible) LakeMap.show(message.texts ?? {});
			else LakeMap.hide();
		}
	});
	window.addEventListener('resize', () => {
		if (LakeMap.root?.classList.contains('open')) LakeMap.layout();
	});
	// demo.js hands the stage over once it is ready, also after a restart with lighter graphics.
	window.addEventListener('games-sierra-ready', () => {
		if (window.sierra) Pilot.attach(window.sierra);
		if (window.sierra) Endless.attach(window.sierra);
	});
	River.listen();
	River.watch();
	Rapids.watch();
}

start();
