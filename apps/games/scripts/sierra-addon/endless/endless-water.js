/**
 * endless-water.js – the water of the endless river is Sierra's own water surface.
 *
 * The ribbons are drawn with Sierra's water shader 'Advected river', the same program that draws its
 * river and lake: the spectral wind waves, the swell and ripple atlas, the roller trains of a rapid,
 * the reflections, the refraction of the bed, the glitter of the sun and the foam all come from it, and
 * they share Sierra's uniforms, so wind, light, weather and time stay Sierra's.
 *
 * Only the inputs tied to Sierra's fixed valley are replaced:
 * - the solver's current (`flowAt`) becomes the current of the endless channel (`endlessFlow`),
 * - the solver's foam history and rock wakes, which belong to Sierra's own stones, stay off,
 * - the places where the shader asks "where along Sierra's valley am I" get one fixed answer,
 *   `ENDLESS_ZONE`: the open lake, so the whole endless river has the waves and light of Sierra's lake,
 * - heights over the lake's level become heights over the rest level of the endless water.
 */
import * as THREE from 'three';
import { ZMIN, ZMAX } from '../../../sierra-water/src/world.js';

/** Water reaches this far under the banks, the terrain hides its edge. */
const OVERLAP = 1.3;
const COLUMNS = 18;
/** The stretch of Sierra's water the endless river is shaded like: the open lake. */
const ZONE = 200;

/** Text replacements of Sierra's shader. Each must match, or the material is not made. */
const VERTEX_EDITS = [
	['vec4 hydro = flowAt(uv);', 'vec4 hydro = endlessFlow;\n    vEndlessRest = position.y;'],
	['float z = mix(ends.x, ends.y, uv.y);', 'float z = ENDLESS_ZONE;'],
	['vec2 hydraulic=flowSlope(uv,deltaGrid);', 'vec2 hydraulic=vec2(0.);'],
];
const FRAGMENT_EDITS = [
	['float z = mix(ends.x, ends.y, vGrid.y);', 'float z = ENDLESS_ZONE;'],
	['flowAt(vGrid)', 'vHydro'],
	['flowAt(centerUV)', 'vHydro'],
	['textureLod(channel,vec3(vGrid-stepUV,0.),0.)', 'vec4(velocity.xy,velocity.xy)'],
];

/** Replaces every occurrence of `find` in `text`, and fails when there is none. */
function edit(text, [find, replace]) {
	const parts = text.split(find);
	if (parts.length < 2) throw new Error(`Endless water: Sierra shader changed, missing "${find}"`);
	return parts.join(replace);
}

/** Sierra's valley position in comparisons and blends becomes the fixed zone. */
function zoned(text, name) {
	return text
		.split(new RegExp(`${name}(?=\\s*(?:<=|>=|<|>))`))
		.join('ENDLESS_ZONE')
		.split(new RegExp(`(?<=smoothstep\\([-.\\d]+,\\s*[-.\\d]+,\\s*)${name}(?=\\))`))
		.join('ENDLESS_ZONE');
}

export class EndlessWater {
	static material = null;

	/** Sierra's water material, made again with the endless current. Shares Sierra's uniforms. */
	static createMaterial(ctx) {
		const found = [];
		ctx.water.group.traverse((object) => {
			if (object.material?.isShaderMaterial && /river/i.test(object.material.name) && object.material.uniforms?.windMap) found.push(object.material);
		});
		const source = found.find((material) => material.name === 'Advected river') ?? found[0];
		if (!source) throw new Error('Endless water: no Sierra water material');
		const defines = { ...source.defines, ENDLESS_ZONE: ZONE.toFixed(1) };
		delete defines.STARTER_WATER;
		// The film position is a place, not a zone: keep it out of the zone edit.
		const film = 'vec3(vWorld.x,.67*churn.b+filmRim,vWorld.z)';
		const vertexShader = zoned(
			VERTEX_EDITS.reduce(edit, 'attribute vec4 endlessFlow;\nvarying float vEndlessRest;\n' + source.vertexShader),
			'world\\.z',
		);
		const fragmentShader = zoned(
			FRAGMENT_EDITS.reduce(edit, 'varying float vEndlessRest;\n' + source.fragmentShader).split(film).join('ENDLESS_FILM'),
			'vWorld\\.z',
		)
			.split('vWorld.z-21.')
			.join('ENDLESS_ZONE-21.')
			// Swash and shore heights are measured from the rest level of this water, not Sierra's lake.
			.split(/vWorld\.y-\([-.\d]+\)/)
			.join('vWorld.y-vEndlessRest')
			.split('ENDLESS_FILM')
			.join(film)
			// The advected foam history of Sierra's own river does not exist here.
			.split('vec4 detail(vec2 uv0){')
			.join('vec4 detail(vec2 uv0){\n    return vec4(0.);')
			// Wakes behind Sierra's own stones do not exist here either.
			.split('textureGrad(wakeMask,rockUV,rockX,rockY)')
			.join('vec4(0.)');
		const uniforms = { ...source.uniforms, hullPose: { value: new THREE.Vector4(1e5, 0, 0, 1) } };
		const material = new THREE.ShaderMaterial({
			name: 'Endless river water',
			uniforms,
			defines,
			vertexShader,
			fragmentShader,
			fog: true,
			lights: true,
			side: THREE.DoubleSide,
		});
		material.extensions = { ...source.extensions };
		EndlessWater.material = material;
		return material;
	}

	/** Where the kayak floats, for Sierra's hull shading of the water around it. */
	static setWake(x, z, heading) {
		EndlessWater.material?.uniforms.hullPose.value.set(x, z, Math.sin(heading), Math.cos(heading));
	}

	/**
	 * A ribbon of water over `samples` (consecutive metres of one channel), in Sierra's coordinates
	 * (`origin` is subtracted). `foamAt(index)` gives the whitewater load of a metre, 0 to 1.
	 * The attributes are the ones Sierra's water mesh carries, filled for the endless channel.
	 */
	static buildRibbon(samples, origin, foamAt, offsetY) {
		const rows = samples.length;
		const stride = COLUMNS + 1;
		const count = rows * stride;
		const positions = new Float32Array(count * 3);
		const uvs = new Float32Array(count * 2);
		const profile = new Float32Array(count * 4);
		const section = new Uint8Array(count * 3);
		const flow = new Float32Array(count * 4);
		const row = (ZONE - ZMIN) / (ZMAX - ZMIN);
		samples.forEach((sample, index) => {
			const next = samples[Math.min(rows - 1, index + 1)];
			const previous = samples[Math.max(0, index - 1)];
			const slope = (previous.level - next.level) / Math.max(1, next.s - previous.s);
			// Faster where the water drops, a waterfall is fastest.
			const speed = 1.6 + Math.min(6, slope * 9);
			const dirX = Math.sin(sample.heading);
			const dirZ = Math.cos(sample.heading);
			const half = sample.half + OVERLAP;
			const foam = foamAt(index);
			Array.from({ length: stride }, (_, col) => col).forEach((col) => {
				const k = index * stride + col;
				const across = -half + (2 * half * col) / COLUMNS;
				positions.set([sample.x + dirZ * across - origin.x, sample.level - origin.y + offsetY, sample.z - dirX * across - origin.z], k * 3);
				uvs.set([0.5 + (0.5 * across) / sample.half, row], k * 2);
				// Across, wind exposure (open), no fall jet, the grade of the surface along Sierra's z.
				const r = Math.abs(across) / sample.half; profile.set([across, 1, 1 - THREE.MathUtils.smoothstep(r, 0.87, 1.02), slope * dirZ], k * 4);
				section.set([255, Math.min(255, Math.round((255 * 6) / sample.half)), 128], k * 3);
				// Whiter towards the banks in rapids, where the current breaks on the edge.
				const edge = Math.abs(across) / Math.max(1, sample.half);
				const zone = Math.min(1, foam + 0.25 * Math.max(0, edge - 0.82) * (0.4 + foam));
				flow.set([dirX * speed, dirZ * speed, 0, zone], k * 4);
			});
		});
		const indices = Array.from({ length: rows - 1 }, (_, index) => index).flatMap((index) =>
			Array.from({ length: COLUMNS }, (_, col) => col).flatMap((col) => {
				const a = index * stride + col;
				const b = a + stride;
				return [a, b, a + 1, a + 1, b, b + 1];
			}),
		);
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
		geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
		geometry.setAttribute('profile', new THREE.BufferAttribute(profile, 4));
		geometry.setAttribute('sectionData', new THREE.BufferAttribute(section, 3, true));
		geometry.setAttribute('endlessFlow', new THREE.BufferAttribute(flow, 4));
		geometry.setIndex(indices);
		geometry.computeBoundingSphere();
		const mesh = new THREE.Mesh(geometry, EndlessWater.material);
		mesh.name = 'Endless river water';
		mesh.receiveShadow = true;
		return mesh;
	}
}
