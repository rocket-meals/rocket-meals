/**
 * endless-forest.js – trees and boulders along the endless river, with Sierra's own materials:
 * - the conifers are Sierra's single plane trees from its tree atlas (`forest.js`, `Patch.foliage`),
 *   which turn around their trunks towards the camera, drawn with Sierra's canopy material,
 * - the boulders are lumpy icosahedra like Sierra's, drawn with Sierra's granite material, wet at the
 *   waterline, mossy on top.
 * Everything for one chunk of ground is decided by the seed and the chunk, so it never changes when a
 * chunk is built again.
 */
import * as THREE from 'three';
import { noise, rand, smooth } from '../../../sierra-water/src/world.js';

const { cos, sin, PI, abs } = Math;

// Sierra's tree atlas: five conifers and an aspen, crown outlines as height and width pairs.
const TREE_TILES = Array.from({ length: 6 }, (_, i) => [(i * 320 + 5) / 2048, 1 - (1024 - 5) / 2560, 310 / 2048, 1014 / 2560]);
const OUTLINES = [
	[[0, 0.55], [0.13, 1], [0.53, 0.88], [1, 0.11]],
	[[0, 0.55], [0.22, 1], [0.62, 0.8], [1, 0.15]],
	[[0, 0.37], [0.47, 0.98], [0.79, 0.77], [1, 0.21]],
	[[0, 0.55], [0.13, 1], [0.53, 0.88], [1, 0.11]],
	[[0, 0.37], [0.47, 0.98], [0.79, 0.77], [1, 0.21]],
	[[0, 0.19], [0.257, 1], [0.78, 1], [1, 0.54]],
];
// Fir, pine, cottonwood, aspen: Sierra's tints and crown widths.
const HUES = [
	[0.58, 0.82, 1.06],
	[0.92, 0.97, 0.76],
	[0.52, 0.79, 0.78],
	[1.03, 1.02, 0.65],
];
const WIDTHS = [0.35, 0.51, 0.88, 0.52];
const TREE_STEP = 3.6;

/** Vertices of Sierra's single plane trees, in the layout of Sierra's canopy material. */
class TreeBatch {
	constructor() {
		this.position = [];
		this.normal = [];
		this.color = [];
		this.flutter = [];
		this.uv = [];
		this.billboard = [];
		this.indices = [];
	}

	get count() {
		return this.flutter.length;
	}

	point(x, y, z, nx, ny, nz, tile, u, v, tint, light, movement, offset) {
		this.position.push(x, y, z);
		this.normal.push(nx, ny, nz);
		this.color.push(tint[0] * light, tint[1] * light, tint[2] * light);
		this.flutter.push(movement);
		this.uv.push(tile[0] + tile[2] * u, tile[1] + tile[3] * v);
		this.billboard.push(offset);
	}

	/** Sierra's `Patch.foliage` for a single tree: a plane that keeps facing the camera. */
	tree(x, y, z, w, h, angle, tileIndex, tint, leanX, leanZ, strength) {
		const tile = TREE_TILES[tileIndex];
		const dx = cos(angle);
		const dz = sin(angle);
		OUTLINES[tileIndex].forEach(([t, fraction], row) => {
			[-1, 1].forEach((side) => {
				const s = side * fraction * 0.5;
				const a = s * w;
				this.point(x + dx * a + leanX * t, y + h * t, z + dz * a + leanZ * t, dx * s, 1, dz * s, tile, 0.5 + s * (dx < 0 ? -1 : 1), t, tint, 0.44 + 0.57 * t, strength * t, a);
			});
			if (row > 0) {
				const i = this.count - 4;
				this.indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
			}
		});
	}

	mesh(material) {
		if (this.count === 0) return null;
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
		geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
		geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
		geometry.setAttribute('flutter', new THREE.Float32BufferAttribute(this.flutter, 1));
		geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
		geometry.setAttribute('billboard', new THREE.Float32BufferAttribute(this.billboard, 1));
		geometry.setIndex(this.indices);
		geometry.computeBoundingSphere();
		const mesh = new THREE.Mesh(geometry, material);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		// Like Sierra: half coverage decides the needle shadows.
		mesh.onBeforeShadow = (_renderer, _mesh, _view, _shadow, _geometry, depth) => {
			depth.alphaTest = 0.5;
		};
		mesh.name = 'Endless mixed conifer';
		return mesh;
	}
}

/** One shared, smooth icosphere, its corners merged so every boulder gets round normals. */
class Icosphere {
	static shape = null;

	static get() {
		if (Icosphere.shape) return Icosphere.shape;
		const source = new THREE.IcosahedronGeometry(1, 2);
		const position = source.attributes.position;
		const keys = new Map();
		const vertices = [];
		const indices = Array.from({ length: position.count }, (_, i) => {
			const key = [position.getX(i), position.getY(i), position.getZ(i)].map((value) => Math.round(value * 1e4)).join(',');
			if (!keys.has(key)) {
				keys.set(key, vertices.length / 3);
				vertices.push(position.getX(i), position.getY(i), position.getZ(i));
			}
			return keys.get(key);
		});
		source.dispose();
		Icosphere.shape = { vertices, indices };
		return Icosphere.shape;
	}
}

/** Boulders of one chunk, with the `site` values Sierra's granite shader reads. */
class RockBatch {
	constructor() {
		this.position = [];
		this.site = [];
		this.indices = [];
		/** Footprints in course coordinates, for the kayak to bump into. */
		this.footprints = [];
	}

	rock(x, y, z, rx, ry, rz, angle, level, seed) {
		const { vertices, indices } = Icosphere.get();
		const start = this.position.length / 3;
		const c = cos(angle);
		const s = sin(angle);
		const tint = 0.3 + 0.6 * ((seed * 7.31) % 1);
		const moss = noise(x * 0.3 + 11, z * 0.3) + 0.25;
		Array.from({ length: vertices.length / 3 }, (_, i) => i).forEach((i) => {
			const vx = vertices[3 * i];
			const vy = vertices[3 * i + 1];
			const vz = vertices[3 * i + 2];
			// Lumps and a flattened base, like a weathered granite block.
			const lump = 1 + 0.17 * noise(vx * 2.1 + seed, vz * 2.1 + vy * 1.7) + 0.08 * noise(vx * 5.3 - seed, vy * 4.9);
			const flat = vy < -0.35 ? 0.65 + 0.35 * (vy + 1) : 1;
			const lx = vx * rx * lump;
			const ly = vy * ry * lump * flat;
			const lz = vz * rz * lump;
			const wx = x + lx * c - lz * s;
			const wz = z + lx * s + lz * c;
			const wy = y + ly;
			this.position.push(wx, wy, wz);
			this.site.push(wy - level, tint, 0.62 + 0.38 * smooth(-0.6, 0.8, vy), moss);
		});
		indices.forEach((index) => this.indices.push(start + index));
	}

	mesh(material) {
		if (this.position.length === 0) return null;
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
		geometry.setAttribute('site', new THREE.Float32BufferAttribute(this.site, 4));
		geometry.setIndex(this.indices);
		geometry.computeVertexNormals();
		geometry.computeBoundingSphere();
		const mesh = new THREE.Mesh(geometry, material);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		mesh.name = 'Endless granite boulders';
		return mesh;
	}
}

export class EndlessForest {
	static canopy = null;
	static granite = null;

	/** Sierra's canopy and granite materials, taken from its own forest and valley. */
	static findMaterials(ctx) {
		const conifer = ctx.forest.group.getObjectByName('Sierra mixed conifer');
		const boulders = ctx.landscape.group.getObjectByName('Granite erratics and cobble bars');
		EndlessForest.canopy = conifer?.material ?? null;
		EndlessForest.granite = boulders?.material ?? null;
	}

	/**
	 * Trees and boulders for the ground between z0 and z1 (course coordinates), moved by `origin`.
	 * Returns the meshes to add to the scene and the boulders the kayak can hit.
	 */
	static build(field, seed, index, z0, z1, xs, origin) {
		const random = rand(seed * 7919 + index * 104729 + 17);
		const trees = new TreeBatch();
		const rocks = new RockBatch();
		const xLow = xs[0];
		const xHigh = xs[xs.length - 1];
		const columns = Math.floor((xHigh - xLow) / TREE_STEP);
		const rows = Math.floor((z1 - z0) / TREE_STEP);
		// Trees: a jittered grid, thinned by stands and clearings, none in the water or on cliffs.
		Array.from({ length: rows * columns }, (_, cell) => cell).forEach((cell) => {
			const x = xLow + ((cell % columns) + random()) * TREE_STEP;
			const z = z0 + (Math.floor(cell / columns) + random()) * TREE_STEP;
			const pick = random();
			const size = random();
			const spin = random();
			const lean = [random(), random()];
			const ground = field.sample(x, z);
			if (ground.edge < 1.6 || ground.edge > 190) return;
			const stand = noise(x * 0.021 + seed, z * 0.021) * 0.8 + noise(x * 0.07, z * 0.07 - seed) * 0.35;
			const nearWater = 1 - smooth(3, 9, ground.edge);
			const density = smooth(-0.35, 0.25, stand) * (0.6 + 0.7 * nearWater) * (1 - smooth(90, 190, ground.edge)) - 0.12;
			if (pick > density) return;
			// Not on steep rock: compare with the ground a little further out.
			const slope = abs(field.sample(x + 1.5, z).y - ground.y) + abs(field.sample(x, z + 1.5).y - ground.y);
			if (slope > 2.1) return;
			const kind = stand > 0.15 ? (pick < 0.7 * density ? 0 : 1) : pick < 0.25 ? 3 : pick < 0.55 ? 2 : 1;
			const tile = kind === 0 ? (spin < 0.61 ? 0 : 3) : kind === 1 ? [1, 2, 4][Math.floor(spin * 3)] : 5;
			const h = (kind < 2 ? 9 : 6) + size * (kind < 2 ? 15 : 8);
			const w = h * WIDTHS[kind] * (0.83 + 0.42 * spin);
			const shade = 0.74 + 0.44 * size;
			const tint = HUES[kind].map((value) => value * shade);
			trees.tree(x - origin.x, ground.y - origin.y - h * 0.044, z - origin.z, w, h, spin * PI, tile, tint, (lean[0] - 0.5) * h * 0.15, (lean[1] - 0.5) * h * 0.09, 0.048);
		});
		// Riverside thicket: low broadleaf bushes and young trees close to the water on both banks.
		const thicket = Math.floor((z1 - z0) * 18);
		Array.from({ length: thicket }, (_, i) => i).forEach(() => {
			const x = xLow + random() * (xHigh - xLow);
			const z = z0 + random() * (z1 - z0);
			const pick = random();
			const size = random();
			const spin = random();
			const ground = field.sample(x, z);
			if (ground.edge < 0.7 || ground.edge > 11) return;
			const patch = noise(x * 0.09 - seed, z * 0.09 + 5) * 0.5 + 0.5;
			if (pick > 0.35 + 0.55 * patch) return;
			const kind = spin < 0.7 ? 3 : 2;
			const h = 2.2 + 3.6 * size * smooth(0.7, 6, ground.edge + 2);
			const w = h * WIDTHS[kind] * (1 + 0.5 * spin);
			const tint = HUES[kind].map((value) => value * (0.7 + 0.45 * size));
			trees.tree(x - origin.x, ground.y - origin.y - h * 0.06, z - origin.z, w, h, spin * PI * 2, 5, tint, (random() - 0.5) * h * 0.12, (random() - 0.5) * h * 0.08, 0.06);
		});
		// Boulders: along the banks, more of them in chutes and beside falls, some in the current.
		// The banks over the whole chunk, then many more tries for the stones in the water, which covers
		// only a small part of it.
		const banks = Math.floor((z1 - z0) * 1.1);
		const streamTries = Math.floor((z1 - z0) * 26);
		Array.from({ length: banks + streamTries }, (_, i) => i).forEach((i) => {
			const inStream = i >= banks;
			const x = xLow + random() * (xHigh - xLow);
			const z = z0 + random() * (z1 - z0);
			const size = random();
			const angle = random() * PI * 2;
			const keep = random();
			const ground = field.sample(x, z);
			const rough = ground.rapid + Math.min(1, ground.pool);
			if (inStream && ground.edge > -1.2) return;
			const bank = inStream ? 0 : ground.edge > -1.2 && ground.edge < 7 ? 0.55 : ground.edge >= 7 && ground.edge < 40 ? 0.05 : 0;
			// In the current like in Sierra's river: blocks near the banks, scattered stones in the stream,
			// a field of them in chutes and rapids. A line through stays open for the kayak.
			const lane = Math.abs(noise(x * 0.11 + seed, z * 0.11)) < 0.12;
			const stream = inStream && !lane ? (ground.edge > -2.6 ? 0.1 : 0.03) + 0.5 * rough : 0;
			if (keep > bank + stream) return;
			if (ground.edge >= 0) {
				// Big blocks stand back from the water, the ones at the edge stay small enough to paddle past.
				const r = (0.5 + 2.2 * size ** 1.8 * smooth(0.5, 4, ground.edge)) * (1 + 0.5 * rough);
				if (ground.edge < r) rocks.footprints.push({ x, z, r: r * 0.85 });
				rocks.rock(x - origin.x, ground.y - origin.y + r * 0.18, z - origin.z, r, r * (0.55 + 0.35 * keep), r * (0.8 + 0.3 * size), angle, ground.level - origin.y, size * 13 + keep);
				return;
			}
			// In the water: a small stone breaking the surface, on a boulder that reaches down into the deep.
			const r = (0.28 + 0.4 * size ** 2) * (1 + 0.2 * rough);
			const ry = r * (0.55 + 0.25 * keep);
			const top = 0.12 + 0.25 * size;
			const level = ground.level - origin.y;
			rocks.footprints.push({ x, z, r: r * 0.85, rapid: ground.rapid });
			rocks.rock(x - origin.x, level + top - ry, z - origin.z, r, ry, r * (0.8 + 0.3 * size), angle, level, size * 13 + keep);
			const depth = Math.max(0, ground.level - ground.y);
			if (depth > 2 * ry - top) {
				const base = r * 1.7;
				rocks.rock(x - origin.x, ground.y - origin.y, z - origin.z, base, (depth - 2 * ry + top) + 0.3, base * 0.9, angle + 1.3, level, size * 7 + keep);
			}
		});
		// Like the granite of Sierra's valley: big blocks piled up where bank and water meet, two to four
		// together, more of them along rapids and below falls.
		const piles = Math.floor((z1 - z0) * 60);
		Array.from({ length: piles }).forEach(() => {
			const x = xLow + random() * (xHigh - xLow);
			const z = z0 + random() * (z1 - z0);
			const ground = field.sample(x, z);
			const chance = random();
			if (ground.edge < 0.3 || ground.edge > 3.2) return;
			const rough = ground.rapid + Math.min(1, ground.pool);
			if (chance > 0.09 * (1 + rough)) return;
			const big = 1.3 + 1.9 * random() ** 0.7;
			const count = 2 + Math.floor(random() * 3);
			Array.from({ length: count }).forEach((_, k) => {
				const turn = random() * PI * 2;
				const away = k === 0 ? 0 : big * (0.7 + 0.6 * random());
				const bx = x + Math.cos(turn) * away;
				const bz = z + Math.sin(turn) * away;
				const spot = field.sample(bx, bz);
				const r = (k === 0 ? big : big * (0.35 + 0.4 * random())) * (0.85 + 0.3 * random());
				const keep = random();
				if (spot.edge < r * 0.6) rocks.footprints.push({ x: bx, z: bz, r: r * 0.85 });
				rocks.rock(bx - origin.x, Math.max(spot.y, spot.level - r * 0.5) - origin.y + r * 0.15, bz - origin.z, r, r * (0.6 + 0.3 * keep), r * (0.75 + 0.35 * random()), random() * PI * 2, spot.level - origin.y, r * 5 + keep);
			});
		});
		return { meshes: [trees.mesh(EndlessForest.canopy), rocks.mesh(EndlessForest.granite)].filter(Boolean), rocks: rocks.footprints };
	}
}

