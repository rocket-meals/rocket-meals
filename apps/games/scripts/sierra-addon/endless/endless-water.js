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
import { makeWake } from '../../../sierra-water/src/wake.js';
import { lakeModes } from '../../../sierra-water/src/lake-swell.js';
import { riverCurrent, riverEddies } from './endless-kayak.js';

/** Water reaches this far under the banks, the terrain hides its edge. */
const OVERLAP = 1.3;
/** Fine enough for the lake's short waves: about 35 cm across, 50 cm along. */
const COLUMNS = 36;
const ROWS_PER_METRE = 2;
/** The depth of the water is looked up on every fourth column and blended in between. */
const DEPTH_STEP = 4;
/** A drop of more than this between two metres is a waterfall: the water falls as a curtain. */
const FALL_DROP = 1;
/** The surface above a waterfall reaches this far past the last metre before the drop. */
const LIP_REACH = 0.45;
/** Speed of the water over the lip, it sets how far the falling water reaches out (for the camera). */
const FALL_SPEED = 3.4;
/** How far the curtain of a waterfall of `drop` metres reaches out from the lip, in metres. */
export const curtainRun = (drop) => FALL_SPEED * Math.sqrt((2 * drop) / 9.81);
/** Sierra's rapids: standing waves up to about 20 cm, a few metres apart. */
const WAVE_HEIGHT = 0.2;
const WAVE_LENGTH = 2.7;
/** Foam load and turbulence of calm water, like the quiet stretches of Sierra's river. */
const CALM_FOAM = 0.05;
const CALM_TURBULENCE = 0.16;
/** The lake's waves are plane waves: the endless river gets them as if it lay this far out on the lake. */
const LAKE_SHIFT = 5000;
/** The stretch of Sierra's water the endless river is shaded like: the open lake. */
const ZONE = 200;

/** Text replacements of Sierra's shader. Each must match, or the material is not made. */
const VERTEX_EDITS = [
	['vec4 hydro = flowAt(uv);', 'vec4 hydro = endlessFlow;\n    vEndlessRest = position.y;\n    vEndlessLoad = endlessLoad;'],
	// Foam and depth of the endless water instead of the load of Sierra's solver (foam, depth, turbidity).
	['if(moving)vLoad=loadAt(uv).rgb;', 'if(moving)vLoad=vec3(endlessLoad,loadAt(uv).b);'],
	['float z = mix(ends.x, ends.y, uv.y);', 'float z = ENDLESS_ZONE;'],
	['vec2 hydraulic=flowSlope(uv,deltaGrid);', 'vec2 hydraulic=vec2(0.);'],
	// The lake's travelling wave packets everywhere on the endless river.
	['if(st.y>160.){\n        vec3 packet=lakePacket(st);', `if(true){\n        vec3 packet=lakePacket(st+vec2(0.,${LAKE_SHIFT}.));`],
];
const FRAGMENT_EDITS = [
	['float z = mix(ends.x, ends.y, vGrid.y);', 'float z = ENDLESS_ZONE;'],
	['vec3 load = loadAt(vGrid).rgb;', 'vec3 load = vec3(vEndlessLoad,loadAt(vGrid).b);'],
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
			VERTEX_EDITS.reduce(edit, 'attribute vec4 endlessFlow;\nattribute vec2 endlessLoad;\nvarying float vEndlessRest;\nvarying vec2 vEndlessLoad;\n' + source.vertexShader),
			'world\\.z',
		);
		const fragmentShader = zoned(
			FRAGMENT_EDITS.reduce(edit, 'varying float vEndlessRest;\nvarying vec2 vEndlessLoad;\n' + source.fragmentShader).split(film).join('ENDLESS_FILM'),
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
		// Sierra's kayak wake: its own wave simulation around the hull and the blade, here over open
		// water carried by the endless current.
		const wake = makeWake(ctx.renderer, ctx.low, {
			grid: {},
			sample: (x, z, out) => Object.assign(out, EndlessWater.current(x, z)),
		});
		EndlessWater.wake = wake;
		const uniforms = {
			...source.uniforms,
			hullPose: { value: new THREE.Vector4(1e5, 0, 0, 1) },
			wakeMap: wake.map,
			wakeRegion: wake.region,
			wakeResidual: wake.residual,
			wakeDrift: wake.drift,
			wakeAdvection: wake.advection,
			wakeSurface: { value: null },
			wakeResolved: { value: false },
		};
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
		EndlessWater.shoal = ctx.water.shoal ?? null;
		return material;
	}

	static wake = null;
	static shoal = null;
	static probe = new Float64Array(4);
	static delays = new Float64Array(8);

	/**
	 * Height of the lake's waves on the endless river at a point of Sierra's world, the same sum the
	 * shader draws (`lakePacket`), with Sierra's phases, weights, wind and the shoal's delays.
	 */
	static waveHeight(x, z) {
		const uniforms = EndlessWater.material?.uniforms;
		const phase = uniforms?.lakePhase?.value;
		const weight = uniforms?.lakeWeight?.value;
		if (!phase || !weight) return 0;
		const lakeZ = z + LAKE_SHIFT;
		const delays = EndlessWater.delays;
		EndlessWater.shoal?.sample?.(x, lakeZ, EndlessWater.probe, 0.5, delays);
		const height = lakeModes.reduce((sum, wave, i) => {
			const angle = wave.x * x + wave.z * lakeZ;
			return sum + weight[0] * wave.a * Math.cos(angle + wave.f - phase[i] + delays[i]) + weight[1] * wave.a * Math.cos(angle + wave.r + phase[i] + delays[i + 4]);
		}, 0);
		return height * (uniforms.windForce?.value ?? 1);
	}
	static elapsed = 0;
	/** The current of the endless river at a point of Sierra's world, set by the scene. */
	static current = () => ({ vx: 0, vz: 0 });

	/**
	 * Where the kayak floats, for Sierra's hull shading and Sierra's wake simulation. `kayak` is the
	 * endless kayak, or null to let the wake rest.
	 */
	static setWake(kayak, dt, pixels) {
		const material = EndlessWater.material;
		const wake = EndlessWater.wake;
		if (!material || !wake) return;
		const pose = material.uniforms.hullPose.value;
		if (!kayak) {
			pose.set(1e5, 0, 0, 1);
			wake.update(dt, null);
			EndlessWater.elapsed = 0;
			return;
		}
		const { position, rotation } = kayak.boat;
		pose.set(position.x, position.z, Math.sin(rotation.y), Math.cos(rotation.y));
		EndlessWater.elapsed += dt;
		wake.update(dt, {
			active: true,
			boat: kayak.boat,
			blade: kayak.kayak.blade,
			elapsed: EndlessWater.elapsed,
			speed: kayak.speed,
			throttle: 0,
			finished: false,
			launch: false,
		});
		material.uniforms.wakeSurface.value = wake.surface(pixels);
		material.uniforms.wakeResolved.value = material.uniforms.wakeSurface.value !== wake.map.value;
	}

	/**
	 * A ribbon of water over `samples` (consecutive metres of one channel), in Sierra's coordinates
	 * (`origin` is subtracted). `foamAt(index)` gives the whitewater load of a metre, 0 to 1, and
	 * `depthAt(x, z, level)` the depth of the water there (course coordinates).
	 * The attributes are the ones Sierra's water mesh carries, filled for the endless channel.
	 */
	static buildRibbon(metres, origin, foamAt, offsetY, depthAt = () => 6) {
		// Half metres between the metres of the course. Over a waterfall the surface stops at the lip and
		// starts again in the pool: like on Sierra's own falls, the falling water is drawn by its jets
		// (endless-falls.js), not by the river surface.
		const samples = metres.flatMap((sample, index) => {
			const next = metres[index + 1];
			if (!next) return [{ ...sample, foamIndex: index }];
			if (sample.level - next.level > FALL_DROP) {
				const lip = { ...sample, foamIndex: index };
				const edge = { ...sample, x: sample.x + Math.sin(sample.heading) * LIP_REACH, z: sample.z + Math.cos(sample.heading) * LIP_REACH, s: sample.s + LIP_REACH, foamIndex: index + LIP_REACH, gapAfter: true };
				return [lip, edge];
			}
			const turn = Math.atan2(Math.sin(next.heading - sample.heading), Math.cos(next.heading - sample.heading));
			return Array.from({ length: ROWS_PER_METRE }, (_, step) => {
				const t = step / ROWS_PER_METRE;
				const mix = (a, b) => a + (b - a) * t;
				return {
					s: mix(sample.s, next.s),
					x: mix(sample.x, next.x),
					z: mix(sample.z, next.z),
					level: mix(sample.level, next.level),
					half: mix(sample.half, next.half),
					island: sample.island,
					heading: sample.heading + turn * t,
					foamIndex: index + t,
				};
			});
		});
		const rows = samples.length;
		const stride = COLUMNS + 1;
		const count = rows * stride;
		const positions = new Float32Array(count * 3);
		const uvs = new Float32Array(count * 2);
		const profile = new Float32Array(count * 4);
		const section = new Uint8Array(count * 3);
		const flow = new Float32Array(count * 4);
		const load = new Float32Array(count * 2);
		const row = (ZONE - ZMIN) / (ZMAX - ZMIN);
		samples.forEach((sample, index) => {
			const next = samples[Math.min(rows - 1, index + 1)];
			const previous = samples[Math.max(0, index - 1)];
			const slope = (previous.level - next.level) / Math.max(1, next.s - previous.s);
			// Faster where the water drops, a waterfall is fastest.
			const speed = riverCurrent(slope, sample.half - (sample.island ?? 0));
			const dirX = Math.sin(sample.heading);
			const dirZ = Math.cos(sample.heading);
			const half = sample.half + OVERLAP;
			const low = Math.floor(sample.foamIndex);
			const foam = foamAt(low) + (foamAt(Math.min(metres.length - 1, low + 1)) - foamAt(low)) * (sample.foamIndex - low);
			// The depth on every DEPTH_STEP-th column, the field is too costly for every vertex.
			const depths = Array.from({ length: COLUMNS / DEPTH_STEP + 1 }, (_, step) => {
				const across = -half + (2 * half * step * DEPTH_STEP) / COLUMNS;
				return Math.max(0, depthAt(sample.x + dirZ * across, sample.z - dirX * across, sample.level));
			});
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
				// What Sierra's solver hands its shader in a rapid: standing waves on the surface, turbulence,
				// and a foam load, here grown from the whitewater of the course.
				const wave = zone * WAVE_HEIGHT * Math.sin((2 * Math.PI * sample.s) / WAVE_LENGTH + 0.9 * Math.sin(across * 0.8 + sample.s * 0.31)) * (1 - THREE.MathUtils.smoothstep(edge, 0.8, 1));
				const turbulence = Math.min(1, CALM_TURBULENCE + 0.82 * zone);
				// The same uneven water the kayak feels: fast in the middle, slow by the banks, and eddies
				// that swirl the foam, as Sierra's solver does in its own river.
				const eddy = riverEddies(sample.s, across, sample.half, speed, zone);
				flow.set([dirX * eddy.along + dirZ * eddy.across, dirZ * eddy.along - dirX * eddy.across, wave, turbulence], k * 4);
				const step = Math.min(depths.length - 2, Math.floor(col / DEPTH_STEP));
				const depth = depths[step] + (depths[step + 1] - depths[step]) * (col / DEPTH_STEP - step);
				load.set([Math.min(1, CALM_FOAM + 1.05 * zone), depth], k * 2);
			});
		});
		const indices = Array.from({ length: rows - 1 }, (_, index) => index).flatMap((index) =>
			samples[index].gapAfter ? [] : Array.from({ length: COLUMNS }, (_, col) => col).flatMap((col) => {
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
		geometry.setAttribute('endlessLoad', new THREE.BufferAttribute(load, 2));
		geometry.setIndex(indices);
		geometry.computeBoundingSphere();
		const mesh = new THREE.Mesh(geometry, EndlessWater.material);
		mesh.name = 'Endless river water';
		mesh.receiveShadow = true;
		return mesh;
	}
}
