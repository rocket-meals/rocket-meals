/**
 * endless-falls.js – Sierra's own waterfall on every waterfall of the endless river.
 *
 * Sierra draws its 12 m falls not with the river surface but with a set of falling jets
 * ('Granite spillways' in `falls.js`: the glassy 'Plunging water' core, the 'Aerated fringe' and the
 * 'Sheet breakup' droplets). They tear apart into ropes and lace, gather air on the way down and
 * splash back at the foot. This file reuses those meshes, their geometry, materials and uniforms,
 * and places a copy at the lip of each endless waterfall: moved, turned along the river and scaled
 * to its width and height. The only change to Sierra's shaders: they take the copy's placement
 * (`modelMatrix`) into account, Sierra's own jets need none because they sit where they were made.
 */
import * as THREE from 'three';
import { LIP, TOE, level, center, width } from '../../../sierra-water/src/world.js';

/** Sierra's falls: the lip it is shaped for, its height and half width there. */
const SIERRA_LIP = { x: center(LIP), y: level(LIP), z: LIP };
const SIERRA_DROP = level(LIP) - level(TOE);
const SIERRA_HALF = width(LIP);

/** Text replacements of Sierra's shaders. Each must match, or no falls are made. */
const JET_EDITS = [
	['p=jet(flow);\n    vP=p;', 'p=jet(flow);\n    p=(modelMatrix*vec4(p,1.)).xyz;\n    vP=p;'],
	['vN=n;', 'vN=normalize(mat3(modelMatrix)*n);'],
];
const BREAKUP_EDITS = [
	['vec4 mvPosition=viewMatrix*vec4(p,1.);', 'p=(modelMatrix*vec4(p,1.)).xyz;\n        vec4 mvPosition=viewMatrix*vec4(p,1.);'],
	['vec3 v=mat3(viewMatrix)*vel;', 'vec3 v=mat3(viewMatrix)*(mat3(modelMatrix)*vel);'],
]

function edit(text, [find, replace]) {
	const parts = text.split(find);
	if (parts.length < 2) throw new Error(`Endless falls: Sierra shader changed, missing "${find}"`);
	return parts.join(replace);
}

/** A copy of one of Sierra's materials that places its mesh by its model matrix. Shares Sierra's uniforms. */
function placed(material, edits) {
	const copy = new THREE.ShaderMaterial({
		name: `Endless ${material.name}`,
		uniforms: material.uniforms,
		defines: { ...material.defines },
		vertexShader: edits.reduce(edit, material.vertexShader),
		fragmentShader: material.fragmentShader,
		lights: material.lights,
		fog: material.fog,
		transparent: material.transparent,
		depthWrite: material.depthWrite,
	});
	['blending', 'blendSrc', 'blendDst', 'blendSrcAlpha', 'blendDstAlpha', 'side'].forEach((key) => {
		copy[key] = material[key];
	});
	copy.extensions = { ...material.extensions };
	return copy;
}

export class EndlessFalls {
	/** Sierra's jet meshes with the placing materials, once found. */
	static parts = null;

	static find(ctx) {
		if (EndlessFalls.parts) return EndlessFalls.parts;
		const jets = ctx.water.group.children.find((child) => child.name === 'Granite spillways');
		if (!jets) return null;
		EndlessFalls.parts = jets.children.map((mesh) => {
			const name = mesh.material.name;
			const edits = name === 'Sheet breakup' ? BREAKUP_EDITS : JET_EDITS;
			return { geometry: mesh.geometry, material: placed(mesh.material, edits), renderOrder: mesh.renderOrder };
		});
		return EndlessFalls.parts;
	}

	/**
	 * Sierra's falls at a lip of the endless river, in Sierra's coordinates: `lip` is the last metre
	 * above the drop (x, z, level, heading, half), `drop` the height of the fall.
	 */
	static create(ctx, lip, drop, origin) {
		const parts = EndlessFalls.find(ctx);
		if (!parts) return null;
		const group = new THREE.Group();
		group.name = 'Endless falls';
		const high = drop / SIERRA_DROP;
		// A jet's reach grows with the square root of its height.
		const reach = Math.sqrt(high);
		const across = lip.half / SIERRA_HALF;
		group.position.set(lip.x - origin.x, lip.level - origin.y, lip.z - origin.z);
		group.rotation.set(0, lip.heading, 0);
		const inner = new THREE.Group();
		inner.scale.set(across, high, reach);
		inner.position.set(-SIERRA_LIP.x * across, -SIERRA_LIP.y * high, -SIERRA_LIP.z * reach);
		group.add(inner);
		parts.forEach(({ geometry, material, renderOrder }) => {
			const mesh = new THREE.Mesh(geometry, material);
			mesh.renderOrder = renderOrder;
			mesh.receiveShadow = true;
			inner.add(mesh);
		});
		group.updateMatrixWorld(true);
		return group;
	}
}
