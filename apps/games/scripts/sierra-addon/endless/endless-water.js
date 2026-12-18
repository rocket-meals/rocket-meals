/**
 * endless-water.js – the water of the endless river. Sierra's own water surface is tied to its solver
 * over the fixed valley, so this is a surface of its own, built from Sierra's ingredients:
 * - the planar mirror and the terrain pass Sierra renders every frame (reflection, refraction and its
 *   depth), so the bed shows through the water and the banks and sky reflect in it,
 * - Sierra's river water optics (the extinction of the river water, the green scatter of the column),
 * - Sierra's surface atlas (wave slopes, swell, foam cells) and its froth texture,
 * - Sierra's sun, fog and lens.
 * The surface flows along the channel: the textures are carried downstream in channel coordinates, so
 * streaks follow every bend. Chutes and falls turn white.
 */
import * as THREE from 'three';

/** Water reaches this far under the banks, the terrain hides its edge. */
const OVERLAP = 1.3;
const COLUMNS = 18;

const vertexShader = /* glsl */ `
	attribute vec4 flow;
	attribute vec2 channel;
	varying vec3 vWorld;
	varying vec4 vClip;
	varying vec4 vFlow;
	varying vec2 vChannel;
	#include <fog_pars_vertex>
	void main() {
		vec4 world = modelMatrix * vec4(position, 1.);
		vWorld = world.xyz;
		vFlow = flow;
		vChannel = channel;
		vec4 mvPosition = viewMatrix * world;
		gl_Position = projectionMatrix * mvPosition;
		vClip = gl_Position;
		#include <fog_vertex>
	}
`;

const fragmentShader = /* glsl */ `
	#include <packing>
	#include <fog_pars_fragment>
	uniform sampler2D atlas, froth, reflection, sceneColor, sceneDepth;
	uniform mat4 mirrorMatrix;
	uniform vec2 clipPlanes;
	uniform float terrainScale, clock;
	uniform vec3 sunDir, sunColor, skyColor;
	// The kayak: position x and z, heading, speed over the water. Speed 0 without a kayak.
	uniform vec4 wake;
	varying vec3 vWorld;
	varying vec4 vClip;
	varying vec4 vFlow;
	varying vec2 vChannel;

	vec2 terrainUV(vec2 uv) { return vec2(uv.x, 1. + (uv.y - 1.) * terrainScale); }
	float viewDepth(vec2 uv) {
		return -perspectiveDepthToViewZ(textureLod(sceneDepth, terrainUV(uv), 0.).r, clipPlanes.x, clipPlanes.y);
	}

	// Two phases of the same texture carried downstream, half a period apart, so a stretch never tears.
	vec4 carried(sampler2D tex, vec2 q, float speed, float period, float scale) {
		float t = clock / period;
		float a = fract(t), b = fract(t + .5);
		vec4 one = texture2D(tex, (q - vec2(0., speed * period * a)) * scale);
		vec4 two = texture2D(tex, (q - vec2(0., speed * period * b) + vec2(.37, .19) / scale) * scale);
		float w = abs(1. - 2. * a);
		return mix(one, two, w);
	}

	void main() {
		vec2 dir = vFlow.xy;
		float speed = vFlow.z;
		float foamLoad = vFlow.w;
		// Channel coordinates: across in metres, along in metres.
		vec2 q = vec2(vChannel.y, vChannel.x);
		vec4 swell = carried(atlas, q, speed, 3.1, .043);
		vec4 ripple = carried(atlas, q * mat2(.9, .43, -.43, .9), speed * 1.15, 2.3, .11);
		vec2 slopeChannel = (swell.rg - .5) * (.55 + .9 * foamLoad) + (ripple.rg - .5) * .42;
		// From channel space (across, along) to world xz.
		vec2 across = vec2(dir.y, -dir.x);
		vec2 slope = across * slopeChannel.x + dir * slopeChannel.y;
		vec3 N = normalize(vec3(-slope.x, 1., -slope.y));
		vec3 V = normalize(cameraPosition - vWorld);

		vec2 screen = vClip.xy / vClip.w * .5 + .5;
		float surfaceDepth = vClip.w;
		vec2 bend = N.xz * .045 * (1. - .5 * foamLoad);
		float thick0 = max(0., viewDepth(screen) - surfaceDepth);
		vec2 refracted = screen + bend * smoothstep(0., 1.2, thick0);
		float thick = viewDepth(refracted) - surfaceDepth;
		// Never show what lies in front of the water through it.
		if (thick < 0.) { refracted = screen; thick = thick0; }
		vec3 bottom = texture2D(sceneColor, terrainUV(refracted)).rgb;
		// Sierra's river water: dissolved colour and silt attenuate, the column scatters green.
		float path = thick * (.55 + .45 * clamp(dot(V, N), 0., 1.));
		vec3 extinction = vec3(.91, .65, .747);
		vec3 transmission = exp(-extinction * path * 1.15);
		vec3 green = vec3(.0015, .0098, .0068) + vec3(.009, .026, .017) * exp(-.88 * path);
		float sunUp = clamp(sunDir.y * 2.4, 0., 1.);
		vec3 source = green * mix(vec3(.145, .231, .297), vec3(1., 1.06, .99), sunUp) * 6.5;
		vec3 water = source * (1. - transmission) + bottom * vec3(1.02, 1.015, .951) * transmission;

		// The planar mirror, bent by the waves.
		vec4 mirror = mirrorMatrix * vec4(vWorld.x, vWorld.y, vWorld.z, 1.);
		vec2 mirrorUV = mirror.xy / mirror.w + N.xz * .06;
		vec3 reflected = texture2D(reflection, clamp(mirrorUV, vec2(.002), vec2(.998))).rgb;
		// At the waterline the film thins out: the mirror fades, the bed shows, no hard edge.
		float film = smoothstep(.02, .35, thick0);
		float fresnel = (.02 + .98 * pow(1. - clamp(dot(V, N), 0., 1.), 5.)) * film;
		water = mix(water, reflected, fresnel);

		// Sun glints.
		vec3 R = reflect(-V, N);
		float glint = pow(max(0., dot(R, sunDir)), 420.) * 26. + pow(max(0., dot(R, sunDir)), 60.) * .9;
		water += sunColor * glint * fresnel * 4.;
		// Glitter: tiny facets of short ripples catch the sun one by one, like on Sierra's lake.
		vec4 sparkle = carried(atlas, q * mat2(.8, -.6, .6, .8) + vec2(5.3, 1.9), speed * 1.3, 1.1, .9);
		vec3 facet = normalize(N + vec3(sparkle.r - .5, 0., sparkle.g - .5) * 1.6);
		float flash = pow(max(0., dot(reflect(-V, facet), sunDir)), 900.) * smoothstep(.55, .8, sparkle.b);
		water += sunColor * flash * 60. * film;

		// Whitewater: Sierra's foam cells and froth, carried with the current.
		// Sierra's foam cells, stretched along the current into streaks, their rims make the lace.
		vec4 cells = carried(atlas, q * vec2(1., .3), speed * 1.1, 1.7, .42);
		vec4 fine = carried(atlas, q * vec2(1., .45) + vec2(3.1, 7.7), speed * 1.25, 1.3, 1.1);
		vec3 grains = carried(froth, q, speed, 1.9, .35).rgb;
		float lace = 1. - smoothstep(.0, .3, cells.a);
		float specks = 1. - smoothstep(.0, .22, fine.a);
		float body = foamLoad * (.38 + .55 * lace + .3 * specks + .45 * (grains.r - .35)) + .35 * (swell.b - .5);
		float cover = smoothstep(.3, .72, body) * smoothstep(.04, .2, foamLoad);
		// Flecks of foam drift on all of the river and show the current, denser where it runs fast.
		vec4 drift = carried(froth, q * vec2(1., .7) + vec2(11.3, 4.1), speed, 2.2, .55);
		float flecks = smoothstep(.66 - .08 * min(1., speed / 4.), .8, drift.r) * smoothstep(.35, .7, swell.b + .25 * lace);
		cover = max(cover, .85 * flecks * film);
		// The kayak's wake: a V of white water spreading behind it, and churn right at the stern.
		if (wake.w > .05) {
			vec2 heading = vec2(sin(wake.z), cos(wake.z));
			vec2 rel = vWorld.xz - wake.xy;
			float behind = -dot(rel, heading);
			float side = abs(dot(rel, vec2(heading.y, -heading.x)));
			float strength = smoothstep(.3, 2.5, wake.w);
			float spread = abs(side - .28 - behind * .3);
			float arms = (1. - smoothstep(.04, .2 + .025 * behind, spread)) * smoothstep(-.4, .6, behind) * (1. - smoothstep(1., 9., behind));
			float churn = (1. - smoothstep(.15, .55, side)) * smoothstep(-1.2, -.6, behind) * (1. - smoothstep(.5, 3.5, behind));
			float bow = (1. - smoothstep(.2, .5, side)) * smoothstep(-1.6, -1.3, behind) * (1. - smoothstep(-1.3, -1.0, behind));
			// Broken up by Sierra's foam cells, so the wake reads as flecks and lace, not a painted line.
			float broken = .25 + .9 * max(specks, lace * .7) + .35 * (grains.r - .4);
			float wakeFoam = max(arms * broken, max(churn * (.35 + .6 * specks), bow * .5)) * strength;
			cover = max(cover, smoothstep(.35, .85, wakeFoam));
		}
		// Foam is a rough white surface lit by the sun and the sky, like Sierra's whitewater.
		float lit = max(0., dot(normalize(N + vec3(0., 1.5, 0.)), sunDir));
		vec3 albedo = mix(vec3(.7, .75, .75), vec3(.93, .95, .94), grains.g * cover);
		vec3 foamColor = albedo * (sunColor * 4.3 * lit + skyColor * 1.25) * (1. / 3.14159);
		water = mix(water, foamColor, cover * mix(.35, 1., film));

		gl_FragColor = vec4(water, 1.);
		#include <fog_fragment>
	}
`;

export class EndlessWater {
	static material = null;

	/** One material for every piece of water, made from Sierra's own textures and render targets. */
	static createMaterial(ctx) {
		const sierraWater = [];
		ctx.water.group.traverse((object) => {
			if (object.material?.uniforms?.atlas && object.material.uniforms.frothMap) sierraWater.push(object.material);
		});
		const source = sierraWater[0]?.uniforms;
		const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
		Object.assign(uniforms, {
			atlas: { value: source?.atlas.value ?? null },
			froth: { value: source?.frothMap.value ?? null },
			reflection: { value: ctx.reflection.texture },
			mirrorMatrix: { value: ctx.reflection.matrix },
			sceneColor: { value: ctx.refraction.texture },
			sceneDepth: { value: ctx.refraction.depthTexture },
			terrainScale: ctx.refraction.terrainScale,
			clipPlanes: { value: new THREE.Vector2(ctx.camera.near, ctx.camera.far) },
			clock: { value: 0 },
			sunDir: { value: ctx.sunDir },
			sunColor: { value: new THREE.Color(1, 0.94, 0.8) },
			skyColor: { value: new THREE.Color(0.77, 0.85, 0.92) },
			wake: { value: new THREE.Vector4(0, 0, 0, 0) },
		});
		EndlessWater.material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, fog: true });
		EndlessWater.material.name = 'Endless river water';
		return EndlessWater.material;
	}

	/** Time for the current, and Sierra's sun and sky of the moment (morning, noon, dusk, storm). */
	/** Where the kayak is, in Sierra's coordinates, for its wake. Speed 0 hides the wake. */
	static setWake(x, z, heading, speed) {
		EndlessWater.material?.uniforms.wake.value.set(x, z, heading, speed);
	}

	static update(time, scene) {
		const material = EndlessWater.material;
		if (!material) return;
		material.uniforms.clock.value = time;
		scene.children.forEach((light) => {
			if (light.isDirectionalLight) material.uniforms.sunColor.value.copy(light.color).multiplyScalar(light.intensity / 4.3);
			if (light.isHemisphereLight) material.uniforms.skyColor.value.copy(light.color).multiplyScalar(light.intensity / 1.2);
		});
	}

	/**
	 * A ribbon of water over `samples` (consecutive metres of one channel), in Sierra's coordinates
	 * (`origin` is subtracted). `foamAt(index)` gives the whitewater load of a metre, 0 to 1.
	 */
	static buildRibbon(samples, origin, foamAt, offsetY) {
		const rows = samples.length;
		const stride = COLUMNS + 1;
		const positions = new Float32Array(rows * stride * 3);
		const flow = new Float32Array(rows * stride * 4);
		const channel = new Float32Array(rows * stride * 2);
		samples.forEach((sample, row) => {
			const next = samples[Math.min(rows - 1, row + 1)];
			const previous = samples[Math.max(0, row - 1)];
			const slope = (previous.level - next.level) / Math.max(1, next.s - previous.s);
			// Faster where the water drops, a waterfall is fastest.
			const speed = 1.6 + Math.min(6, slope * 9);
			const dirX = Math.sin(sample.heading);
			const dirZ = Math.cos(sample.heading);
			const half = sample.half + OVERLAP;
			const foam = foamAt(row);
			Array.from({ length: stride }, (_, col) => col).forEach((col) => {
				const k = row * stride + col;
				const across = -half + (2 * half * col) / COLUMNS;
				positions.set([sample.x + dirZ * across - origin.x, sample.level - origin.y + offsetY, sample.z - dirX * across - origin.z], k * 3);
				// Whiter towards the banks in rapids, where the current breaks on the edge.
				const edge = Math.abs(across) / Math.max(1, sample.half);
				flow.set([dirX, dirZ, speed, Math.min(1, foam + 0.25 * Math.max(0, edge - 0.82) * (0.4 + foam))], k * 4);
				channel.set([sample.s, across], k * 2);
			});
		});
		const indices = Array.from({ length: rows - 1 }, (_, row) => row).flatMap((row) =>
			Array.from({ length: COLUMNS }, (_, col) => col).flatMap((col) => {
				const a = row * stride + col;
				const b = a + stride;
				return [a, b, a + 1, a + 1, b, b + 1];
			}),
		);
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
		geometry.setAttribute('flow', new THREE.BufferAttribute(flow, 4));
		geometry.setAttribute('channel', new THREE.BufferAttribute(channel, 2));
		geometry.setIndex(indices);
		geometry.computeBoundingSphere();
		const mesh = new THREE.Mesh(geometry, EndlessWater.material);
		mesh.name = 'Endless river water';
		return mesh;
	}
}
