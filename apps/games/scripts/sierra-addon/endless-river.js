/**
 * endless-river.js – the endless river of the Games app ("Endloser Fluss").
 *
 * Sierra Water's valley is built once for a fixed stretch (terrain, precomputed flow), it cannot go on
 * forever. This module builds its own river that is generated piece by piece while the kayak paddles
 * downstream: the course bends, gets wider and narrower, and every now and then the water drops over a
 * step or a waterfall. It reuses Sierra's kayak with the paddler (`paddler.js`) and Sierra's sky
 * (`sky.js`), everything else (terrain, water, trees, rocks) is generated here.
 *
 * The course itself (centre line, width, drops, ground) is in `endless-course.js`.
 */
import * as T from 'three';
import { buildBoat } from '../../sierra-water/src/paddler.js';
import { atmosphere } from '../../sierra-water/src/sky.js';
import { FALL_SPACING, churn, clamp, fallOf, groundHeight, hash, noise2, range, riverWidth, riverX, smoothstep, waterLevel, waterSlope } from './endless-course.js';

const CHUNK = 40;
const AHEAD = 9;
const BEHIND = 2;
const BANK = 80;
const ROWS = 20;
const COLUMNS = 56;

const SKY_LIGHT = {
	morning: { sun: new T.Vector3(-0.55, 0.32, 0.77), warm: 0.15, color: 0xffe2bf, intensity: 3.4, fog: 0xb9c9d6 },
	noon: { sun: new T.Vector3(0.18, 0.9, 0.4), warm: 0, color: 0xfff5e6, intensity: 4.2, fog: 0xc3d6e6 },
	dusk: { sun: new T.Vector3(0.1, 0.13, 0.99), warm: 1, color: 0xffb27a, intensity: 2.6, fog: 0xd7b8a3 },
};

const WATER_VERTEX = /* glsl */ `
	attribute float slope;
	attribute float churn;
	varying vec3 worldPos;
	varying float vSlope;
	varying float vChurn;
	varying vec2 vUv;
	void main() {
		vec4 world = modelMatrix * vec4(position, 1.);
		worldPos = world.xyz;
		vSlope = slope;
		vChurn = churn;
		vUv = uv;
		gl_Position = projectionMatrix * viewMatrix * world;
	}
`;

const WATER_FRAGMENT = /* glsl */ `
	uniform float time;
	uniform vec3 sunDir, sunColor, skyColor, deepColor, shallowColor, fogColor;
	uniform float fogDensity;
	varying vec3 worldPos;
	varying float vSlope;
	varying float vChurn;
	varying vec2 vUv;
	float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
	float n(vec2 p) {
		vec2 i = floor(p), f = fract(p);
		vec2 u = f * f * (3. - 2. * f);
		return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y);
	}
	float waves(vec2 p) {
		float flow = time * (1.4 + 6. * vSlope);
		return n(p * .9 + vec2(0., -flow)) * .5 + n(p * 2.3 + vec2(.3, -flow * 1.6)) * .3 + n(p * 5.1 + vec2(-flow * .2, -flow * 2.2)) * .2;
	}
	void main() {
		vec2 p = worldPos.xz;
		float e = .08;
		float c = waves(p);
		float rough = .9 + 2. * vSlope + 3. * vChurn;
		vec3 normal = normalize(vec3((c - waves(p + vec2(e, 0.))) * rough, 1., (c - waves(p + vec2(0., e))) * rough));
		vec3 view = normalize(cameraPosition - worldPos);
		float fresnel = .03 + .97 * pow(1. - max(dot(view, normal), 0.), 5.);
		float edge = smoothstep(.72, 1., abs(vUv.x * 2. - 1.));
		vec3 body = mix(deepColor, shallowColor, edge * .8);
		vec3 reflected = skyColor * (.75 + .25 * normal.y);
		vec3 color = mix(body, reflected, clamp(fresnel, 0., .85));
		vec3 halfway = normalize(view + sunDir);
		color += sunColor * pow(max(dot(normal, halfway), 0.), 220.) * 2.2;
		float foam = clamp(vSlope * 1.6 + edge * .35 + vChurn * 1.3, 0., 1.) * smoothstep(.45, .75, n(p * 3. + vec2(0., -time * (2. + 8. * vSlope))) + vSlope * .5 + vChurn * .45);
		color = mix(color, vec3(.92, .95, .97), foam * .85);
		float fog = 1. - exp(-fogDensity * fogDensity * dot(cameraPosition - worldPos, cameraPosition - worldPos));
		gl_FragColor = vec4(mix(color, fogColor, fog), 1.);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;

/** One piece of the world, CHUNK metres long: terrain, water, trees and rocks. */
function buildChunk(index, materials) {
	const group = new T.Group();
	const z0 = index * CHUNK;
	const random = (n) => hash(index * 1000 + n);

	// Terrain: a grid along the river, its columns follow the centre line.
	const terrain = new T.PlaneGeometry(1, 1, COLUMNS, ROWS);
	const position = terrain.attributes.position;
	const colors = new Float32Array(position.count * 3);
	const grass = new T.Color(0x52663a);
	const forest = new T.Color(0x34462b);
	const rock = new T.Color(0x7d7a70);
	const wet = new T.Color(0x4c4a43);
	const color = new T.Color();
	range(0, position.count - 1).forEach((vertex) => {
		const column = vertex % (COLUMNS + 1);
		const row = Math.floor(vertex / (COLUMNS + 1));
		const z = z0 + (row / ROWS) * CHUNK;
		const u = (column / COLUMNS) * 2 - 1;
		// More columns near the water, where the shape matters.
		const lateral = Math.sign(u) * (Math.abs(u) ** 1.8) * BANK;
		const x = riverX(z) + lateral;
		const y = groundHeight(x, z);
		position.setXYZ(vertex, x, y, z);
		const bank = Math.abs(lateral) - riverWidth(z);
		const steep = Math.abs(groundHeight(x + 0.6, z) - groundHeight(x - 0.6, z)) + Math.abs(groundHeight(x, z + 0.6) - groundHeight(x, z - 0.6));
		color.copy(grass).lerp(forest, smoothstep(6, 22, bank) * noise2(x * 0.05, z * 0.05, 21));
		color.lerp(rock, clamp(steep * 0.55 - 0.15, 0, 1));
		color.lerp(wet, smoothstep(2.5, 0, bank));
		const shade = 0.85 + 0.3 * noise2(x * 0.4, z * 0.4, 22);
		colors[vertex * 3] = color.r * shade;
		colors[vertex * 3 + 1] = color.g * shade;
		colors[vertex * 3 + 2] = color.b * shade;
	});
	terrain.setAttribute('color', new T.BufferAttribute(colors, 3));
	// Columns run along +x and rows along +z: the faces already look up.
	terrain.computeVertexNormals();
	const ground = new T.Mesh(terrain, materials.terrain);
	ground.receiveShadow = true;
	group.add(ground);

	// Water: a ribbon a little wider than the river bed, so the banks cut its edge.
	const water = new T.PlaneGeometry(1, 1, 10, ROWS * 2);
	const waterPosition = water.attributes.position;
	const slopes = new Float32Array(waterPosition.count);
	const churns = new Float32Array(waterPosition.count);
	const uvs = water.attributes.uv;
	range(0, waterPosition.count - 1).forEach((vertex) => {
		const column = vertex % 11;
		const row = Math.floor(vertex / 11);
		const z = z0 + (row / (ROWS * 2)) * CHUNK;
		const u = column / 10;
		const x = riverX(z) + (u * 2 - 1) * (riverWidth(z) + 1.2);
		waterPosition.setXYZ(vertex, x, waterLevel(z), z);
		uvs.setXY(vertex, u, z / 10);
		slopes[vertex] = waterSlope(z);
		churns[vertex] = churn(z);
	});
	water.setAttribute('slope', new T.BufferAttribute(slopes, 1));
	water.setAttribute('churn', new T.BufferAttribute(churns, 1));
	group.add(new T.Mesh(water, materials.water));

	// Trees on both banks, a few rocks at the water and in the river.
	const trees = range(0, 89)
		.map((n) => {
			const z = z0 + random(n) * CHUNK;
			const side = random(n + 200) < 0.5 ? -1 : 1;
			const bank = 5 + random(n + 400) ** 1.3 * (BANK - 12);
			const x = riverX(z) + side * (riverWidth(z) + bank);
			return { x, z, y: groundHeight(x, z), size: 0.7 + random(n + 600) * 0.7, keep: noise2(x * 0.04, z * 0.04, 31) > 0.3 };
		})
		.filter((tree) => tree.keep);
	const trunkMesh = new T.InstancedMesh(materials.trunkGeometry, materials.trunk, trees.length);
	const crownMesh = new T.InstancedMesh(materials.crownGeometry, materials.crown, trees.length);
	const matrix = new T.Matrix4();
	const tint = new T.Color();
	trees.forEach((tree, i) => {
		matrix.makeScale(tree.size, tree.size * (0.9 + 0.4 * hash(tree.x)), tree.size).setPosition(tree.x, tree.y - 0.2, tree.z);
		trunkMesh.setMatrixAt(i, matrix);
		crownMesh.setMatrixAt(i, matrix);
		crownMesh.setColorAt(i, tint.setHSL(0.28 + 0.06 * hash(tree.z), 0.35, 0.16 + 0.08 * hash(tree.x + tree.z)));
	});
	trunkMesh.castShadow = crownMesh.castShadow = true;
	group.add(trunkMesh, crownMesh);

	const rocks = range(0, 13).map((n) => {
		const z = z0 + random(n + 800) * CHUNK;
		const inRiver = random(n + 900) < 0.35;
		const half = riverWidth(z);
		const lateral = inRiver ? (random(n + 1000) * 2 - 1) * half * 0.8 : (random(n + 1000) < 0.5 ? -1 : 1) * (half + random(n + 1100) * 3);
		const x = riverX(z) + lateral;
		const radius = inRiver ? 0.5 + random(n + 1200) * 0.9 : 0.8 + random(n + 1200) * 1.8;
		return { x, z, y: inRiver ? waterLevel(z) - radius * 0.45 : groundHeight(x, z) - radius * 0.3, radius, inRiver };
	});
	// Boulders frame every drop at both banks, spray rises below it.
	const fallHere = [Math.floor(z0 / FALL_SPACING), Math.floor((z0 + CHUNK) / FALL_SPACING)].map(fallOf).find((fall) => fall && fall.z >= z0 && fall.z < z0 + CHUNK) ?? null;
	if (fallHere) {
		range(0, 5).forEach((n) => {
			const side = n % 2 === 0 ? -1 : 1;
			const half = riverWidth(fallHere.z);
			const z = fallHere.z + (random(n + 1300) - 0.5) * 2;
			const x = riverX(z) + side * (half * (0.75 + 0.35 * random(n + 1400)));
			const radius = 1 + random(n + 1500) * (0.6 + fallHere.height * 0.3);
			rocks.push({ x, z, y: waterLevel(fallHere.z + 1) + radius * 0.2, radius, inRiver: Math.abs(x - riverX(z)) < half - 0.5 });
		});
		group.add(buildSpray(fallHere, materials.spray, random));
	}
	const rockMesh = new T.InstancedMesh(materials.rockGeometry, materials.rock, rocks.length);
	rocks.forEach((stone, i) => {
		matrix.makeRotationY(hash(stone.x) * 6.28).scale(new T.Vector3(stone.radius * 1.2, stone.radius * 0.8, stone.radius)).setPosition(stone.x, stone.y, stone.z);
		rockMesh.setMatrixAt(i, matrix);
	});
	rockMesh.castShadow = true;
	group.add(rockMesh);

	return { index, group, rocks: rocks.filter((stone) => stone.inRiver) };
}

const SPRAY_VERTEX = /* glsl */ `
	uniform float time;
	attribute float seed;
	attribute float rise;
	varying float vAlpha;
	void main() {
		float t = fract(time * (.35 + .25 * seed) + seed * 7.);
		vec3 p = position + vec3(sin(seed * 40. + time) * .3, rise * t, 1.5 * t);
		vAlpha = sin(t * 3.14159) * .55;
		vec4 view = modelViewMatrix * vec4(p, 1.);
		gl_PointSize = (2.2 + 3. * t) * 60. / -view.z;
		gl_Position = projectionMatrix * view;
	}
`;

const SPRAY_FRAGMENT = /* glsl */ `
	varying float vAlpha;
	void main() {
		float d = length(gl_PointCoord - .5);
		gl_FragColor = vec4(vec3(.95), vAlpha * smoothstep(.5, .1, d));
	}
`;

/** Mist and spray below a drop: points that rise and fade, moved by the shader. */
function buildSpray(fall, material, random) {
	const count = Math.round(140 + fall.height * 50);
	const positions = new Float32Array(count * 3);
	const seeds = new Float32Array(count);
	const rises = new Float32Array(count);
	const half = riverWidth(fall.z);
	const bottom = waterLevel(fall.z + fall.length);
	range(0, count - 1).forEach((n) => {
		const z = fall.z + fall.length * 0.4 + random(n + 2000) * 2;
		positions[n * 3] = riverX(z) + (random(n + 3000) * 2 - 1) * half * 0.95;
		positions[n * 3 + 1] = bottom;
		positions[n * 3 + 2] = z;
		seeds[n] = random(n + 4000);
		rises[n] = fall.height * (0.5 + random(n + 5000));
	});
	const geometry = new T.BufferGeometry();
	geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
	geometry.setAttribute('seed', new T.BufferAttribute(seeds, 1));
	geometry.setAttribute('rise', new T.BufferAttribute(rises, 1));
	const points = new T.Points(geometry, material);
	points.frustumCulled = false;
	return points;
}

/**
 * Starts the endless river on its own canvas. Returns controls for the host: `setLight`, `setQuality`,
 * `setVisible`, `restart` and `dispose`.
 */
export function createEndlessRiver(canvas, options = {}) {
	const quality = options.quality ?? 'sharp';
	const renderer = new T.WebGLRenderer({ canvas, antialias: quality !== 'smooth', powerPreference: 'high-performance' });
	renderer.toneMapping = T.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	renderer.shadowMap.enabled = quality !== 'smooth';
	renderer.shadowMap.type = T.PCFSoftShadowMap;
	const pixelLimit = { smooth: 1.25, sharp: 2, max: 3 }[quality] ?? 2;

	const scene = new T.Scene();
	const camera = new T.PerspectiveCamera(62, 1, 0.1, 1500);
	const sunDir = new T.Vector3();
	const sky = atmosphere(sunDir, quality === 'smooth');
	scene.add(sky);
	const sun = new T.DirectionalLight(0xffffff, 4);
	sun.castShadow = true;
	sun.shadow.mapSize.setScalar(quality === 'max' ? 2048 : 1024);
	Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 160 });
	sun.shadow.bias = -0.0005;
	const hemisphere = new T.HemisphereLight(0xc2d6ed, 0x6b5f4a, 1.3);
	scene.add(sun, sun.target, hemisphere);
	scene.fog = new T.FogExp2(0xc3d6e6, 0.006);

	const crown = new T.ConeGeometry(1.6, 6.5, 7);
	crown.translate(0, 5.2, 0);
	const crownTop = new T.ConeGeometry(1.1, 3.8, 7);
	crownTop.translate(0, 8.2, 0);
	const crownGeometry = mergeGeometries([crown, crownTop]);
	const trunkGeometry = new T.CylinderGeometry(0.18, 0.28, 2.6, 5);
	trunkGeometry.translate(0, 1.3, 0);
	const rockGeometry = new T.IcosahedronGeometry(1, 1);
	const rockPosition = rockGeometry.attributes.position;
	range(0, rockPosition.count - 1).forEach((i) => {
		const v = new T.Vector3().fromBufferAttribute(rockPosition, i);
		v.multiplyScalar(0.82 + 0.3 * hash(Math.round(v.x * 100) + Math.round(v.y * 1000) + Math.round(v.z * 10000)));
		rockPosition.setXYZ(i, v.x, v.y, v.z);
	});
	rockGeometry.computeVertexNormals();

	const waterUniforms = {
		time: { value: 0 },
		sunDir: { value: sunDir },
		sunColor: { value: new T.Color() },
		skyColor: { value: new T.Color(0x9fb8d0) },
		deepColor: { value: new T.Color(0x123c3f) },
		shallowColor: { value: new T.Color(0x3d6f63) },
		fogColor: { value: new T.Color() },
		fogDensity: { value: 0.006 },
	};
	const materials = {
		terrain: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
		water: new T.ShaderMaterial({ uniforms: waterUniforms, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT }),
		trunk: new T.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }),
		crown: new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
		rock: new T.MeshStandardMaterial({ color: 0x8a877d, roughness: 0.85, flatShading: true }),
		spray: new T.ShaderMaterial({ uniforms: { time: waterUniforms.time }, vertexShader: SPRAY_VERTEX, fragmentShader: SPRAY_FRAGMENT, transparent: true, depthWrite: false }),
		crownGeometry,
		trunkGeometry,
		rockGeometry,
	};

	const kayak = buildBoat(sunDir);
	kayak.boat.traverse((part) => {
		part.castShadow = true;
	});
	scene.add(kayak.boat);

	const chunks = new Map();
	const state = {
		z: 4,
		lateral: 0,
		heading: 0,
		speed: 3.5,
		phase: 0,
		steer: 0,
		time: 0,
		last: 0,
		frame: 0,
		visible: true,
		orbit: 0,
		pitch: 0,
		lift: 0,
		cameraPos: new T.Vector3(),
		distance: 0,
		falls: 0,
		lastFall: -1,
	};
	const input = { left: false, right: false, faster: false, brake: false, drag: null };

	function setLight(light) {
		const preset = SKY_LIGHT[light] ?? SKY_LIGHT.dusk;
		sunDir.copy(preset.sun).normalize();
		sky.material.uniforms.warm.value = preset.warm;
		sun.color.set(preset.color);
		sun.intensity = preset.intensity;
		scene.fog.color.set(preset.fog);
		waterUniforms.fogColor.value.set(preset.fog);
		waterUniforms.sunColor.value.set(preset.color);
		waterUniforms.skyColor.value.set(preset.fog).lerp(new T.Color(0x7fa6c9), 0.4);
	}
	setLight(options.light ?? 'dusk');

	function updateChunks() {
		const current = Math.floor(state.z / CHUNK);
		const wanted = new Set(range(current - BEHIND, current + AHEAD).filter((index) => index >= -1));
		[...chunks.keys()].forEach((index) => {
			if (wanted.has(index)) return;
			const chunk = chunks.get(index);
			scene.remove(chunk.group);
			chunk.group.traverse((part) => {
				if (part.geometry && part.geometry !== crownGeometry && part.geometry !== trunkGeometry && part.geometry !== rockGeometry) part.geometry.dispose();
				if (part.isInstancedMesh) part.dispose();
			});
			chunks.delete(index);
		});
		// At most one new chunk per frame, so building never stalls a frame for long.
		const missing = [...wanted].sort((a, b) => a - b).find((index) => !chunks.has(index));
		if (missing !== undefined) {
			const chunk = buildChunk(missing, materials);
			chunks.set(missing, chunk);
			scene.add(chunk.group);
		}
	}

	function resize() {
		const width = Math.max(2, canvas.clientWidth);
		const height = Math.max(2, canvas.clientHeight);
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelLimit));
		renderer.setSize(width, height, false);
		camera.aspect = width / height;
		camera.fov = camera.aspect < 1 ? 72 : 60;
		camera.updateProjectionMatrix();
	}

	function step(dt) {
		const steerTarget = Number(input.right) - Number(input.left);
		state.steer += (steerTarget - state.steer) * Math.min(1, dt * 6);
		const slope = waterSlope(state.z);
		const target = clamp(3.4 + (input.faster ? 2.2 : 0) - (input.brake ? 2.6 : 0) + slope * 6, 0.6, 12);
		state.speed += (target - state.speed) * Math.min(1, dt * (slope > 0.2 ? 3 : 1.2));
		// Heading relative to the river, the current turns the bow back downstream.
		state.heading = clamp(state.heading + (-state.steer * 1.25 - state.heading * 0.55) * dt, -0.9, 0.9);
		const half = riverWidth(state.z) - 1.1;
		state.lateral += (Math.sin(state.heading) * state.speed * 0.9 - state.lateral * 0.04) * dt;
		if (Math.abs(state.lateral) > half) {
			state.lateral = Math.sign(state.lateral) * half;
			state.heading *= 0.5;
			state.speed *= 1 - Math.min(0.6, dt * 2);
		}
		state.z += Math.cos(state.heading) * state.speed * dt;
		state.distance = Math.max(state.distance, state.z);

		// Rocks in the river push the kayak aside.
		const chunk = chunks.get(Math.floor(state.z / CHUNK));
		const x = riverX(state.z) + state.lateral;
		(chunk?.rocks ?? []).forEach((stone) => {
			const dx = x - stone.x;
			const dz = state.z - stone.z;
			const reach = stone.radius * 1.1 + 0.55;
			const d = Math.hypot(dx, dz);
			if (d >= reach || d === 0) return;
			state.lateral += (dx / d) * (reach - d);
			state.speed *= 1 - Math.min(0.5, dt * 3);
		});

		const fallIndex = Math.floor(state.z / FALL_SPACING);
		const fall = fallOf(fallIndex);
		if (fall && state.z > fall.z && state.lastFall !== fallIndex) {
			state.lastFall = fallIndex;
			state.falls += 1;
		}
		state.phase += dt * (3.2 + 0.18 * state.speed);
	}

	function place(dt) {
		const x = riverX(state.z) + state.lateral;
		const y = waterLevel(state.z);
		const ahead = waterLevel(state.z + 1.2);
		const behind = waterLevel(state.z - 1.2);
		const flowYaw = Math.atan2(riverX(state.z + 1) - riverX(state.z - 1), 2);
		const bob = 0.03 * Math.sin(state.time * 2.1) + 0.02 * Math.sin(state.time * 3.7 + 1);
		state.pitch += (Math.atan2(behind - ahead, 2.4) - state.pitch) * Math.min(1, dt * 6);
		kayak.boat.position.set(x, y - 0.03 + bob, state.z);
		kayak.boat.rotation.set(state.pitch, flowYaw - state.heading, -0.06 * state.steer + 0.03 * Math.sin(state.time * 1.7), 'YXZ');
		kayak.animate(state.phase, state.steer, (wx, wz) => waterLevel(wz) + 0.0 * wx, 0, null, 1);

		// Chase camera: behind the kayak, a drag turns it around the kayak and it eases back.
		if (!input.drag) state.orbit *= 1 - Math.min(1, dt * 0.8);
		const yaw = flowYaw - state.heading * 0.6 + state.orbit;
		const back = 6.2;
		const target = new T.Vector3(x - Math.sin(yaw) * back, y + 2.6, state.z - Math.cos(yaw) * back);
		// Behind a drop the camera stays above the upper pool and the banks.
		target.y = Math.max(target.y, waterLevel(target.z) + 1, groundHeight(target.x, target.z) + 1.2);
		if (state.cameraPos.lengthSq() === 0) state.cameraPos.copy(target);
		state.cameraPos.lerp(target, Math.min(1, dt * 4));
		state.cameraPos.y = Math.max(state.cameraPos.y, waterLevel(state.cameraPos.z) + 0.6);
		camera.position.copy(state.cameraPos);
		camera.lookAt(x + Math.sin(yaw) * 4, y + 0.9, state.z + Math.cos(yaw) * 4);

		sun.position.set(x, y, state.z).addScaledVector(sunDir, 80);
		sun.target.position.set(x, y, state.z);
	}

	function frame(now) {
		state.frame = 0;
		if (!state.visible) return;
		const dt = state.last ? Math.min(0.06, (now - state.last) / 1000) : 0.016;
		state.last = now;
		state.time += dt;
		waterUniforms.time.value = state.time;
		step(dt);
		updateChunks();
		place(dt);
		renderer.render(scene, camera);
		options.onFrame?.({ distance: state.distance, falls: state.falls, speed: state.speed });
		state.frame = requestAnimationFrame(frame);
	}

	const onPointerDown = (event) => {
		input.drag = { x: event.clientX, orbit: state.orbit };
	};
	const onPointerMove = (event) => {
		if (!input.drag) return;
		state.orbit = clamp(input.drag.orbit - (event.clientX - input.drag.x) * 0.006, -2.6, 2.6);
	};
	const onPointerUp = () => {
		input.drag = null;
	};
	const keys = { a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', w: 'faster', arrowup: 'faster', s: 'brake', arrowdown: 'brake' };
	const onKey = (down) => (event) => {
		const key = keys[event.key.toLowerCase()];
		if (key) input[key] = down;
	};
	const onKeyDown = onKey(true);
	const onKeyUp = onKey(false);
	canvas.addEventListener('pointerdown', onPointerDown);
	window.addEventListener('pointermove', onPointerMove);
	window.addEventListener('pointerup', onPointerUp);
	window.addEventListener('keydown', onKeyDown);
	window.addEventListener('keyup', onKeyUp);
	window.addEventListener('resize', resize);

	resize();
	// Build the first stretch before the first frame.
	range(0, AHEAD + BEHIND).forEach(() => updateChunks());
	state.frame = requestAnimationFrame(frame);

	return {
		input,
		setLight,
		setVisible(visible) {
			state.visible = visible;
			state.last = 0;
			if (visible && !state.frame) state.frame = requestAnimationFrame(frame);
		},
		restart() {
			Object.assign(state, { z: 4, lateral: 0, heading: 0, speed: 3.5, distance: 0, falls: 0, lastFall: -1, orbit: 0 });
			state.cameraPos.set(0, 0, 0);
		},
		get state() {
			return state;
		},
		dispose() {
			cancelAnimationFrame(state.frame);
			state.visible = false;
			canvas.removeEventListener('pointerdown', onPointerDown);
			window.removeEventListener('pointermove', onPointerMove);
			window.removeEventListener('pointerup', onPointerUp);
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('keyup', onKeyUp);
			window.removeEventListener('resize', resize);
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
}

/** Joins non indexed copies of geometries with the same attributes into one. */
function mergeGeometries(geometries) {
	const parts = geometries.map((geometry) => geometry.toNonIndexed());
	const merged = new T.BufferGeometry();
	['position', 'normal', 'uv'].forEach((name) => {
		const size = parts[0].attributes[name].itemSize;
		const data = new Float32Array(parts.reduce((sum, part) => sum + part.attributes[name].array.length, 0));
		parts.reduce((offset, part) => {
			data.set(part.attributes[name].array, offset);
			return offset + part.attributes[name].array.length;
		}, 0);
		merged.setAttribute(name, new T.BufferAttribute(data, size));
	});
	return merged;
}
