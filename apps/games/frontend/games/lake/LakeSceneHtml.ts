/**
 * LakeSceneHtml.ts – the 3D lake as one self contained HTML page with a WebGL fragment shader.
 *
 * The page runs inside a WebView (native) or an iframe (web). It owns the simulation (position,
 * heading and speed of the vehicle) and the rendering. The React Native screen only sends input:
 * `look` (drag deltas: horizontal steers, vertical tilts the camera) and `settings` (time of day,
 * vehicle, waves, speed level). Everything is drawn procedurally, so no assets or network are
 * needed: sky with sun, moon and stars by time of day, mountain ranges around the lake with their
 * reflection, animated waves, the wake behind the vehicle and the vehicle itself as signed distance
 * fields.
 */
import { LAKE_LOOK_SENSITIVITY, LAKE_PITCH_LIMITS, LAKE_VEHICLE_SPEEDS } from './LakeConstants';

const FRAGMENT_SHADER = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform vec3 uSunDir;
uniform vec3 uBoat;
uniform float uBoatYaw;
uniform float uBoatRoll;
uniform float uVehicle;
uniform float uWave;
uniform float uSpeed;
uniform float uPaddle;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
	float h = 0.0;
	float a = 0.5;
	for (int i = 0; i < 5; i++) { h += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
	return h;
}
float ridged(vec2 p) {
	float h = 0.0;
	float a = 0.55;
	for (int i = 0; i < 5; i++) { h += a * (1.0 - abs(noise(p) * 2.0 - 1.0)); p = p * 2.1 + 3.1; a *= 0.48; }
	return h;
}

float dayFactor() { return smoothstep(-0.12, 0.2, uSunDir.y); }
float sunsetFactor() { return exp(-abs(uSunDir.y - 0.04) * 9.0) * smoothstep(-0.2, 0.0, uSunDir.y); }
vec3 sunColor() { return mix(vec3(1.0, 0.45, 0.18), vec3(1.0, 0.95, 0.85), smoothstep(0.0, 0.35, uSunDir.y)); }
vec3 moonDir() { return normalize(vec3(-uSunDir.x, max(-uSunDir.y, 0.25), -uSunDir.z + 0.3)); }

vec3 skyColor(vec3 d) {
	float day = dayFactor();
	float sunset = sunsetFactor();
	vec3 zenith = mix(vec3(0.01, 0.02, 0.06), vec3(0.12, 0.35, 0.75), day);
	vec3 horizon = mix(vec3(0.05, 0.08, 0.16), vec3(0.62, 0.78, 0.94), day);
	float towardSun = pow(max(dot(normalize(d.xz + 0.0001), normalize(uSunDir.xz + 0.0001)), 0.0), 2.0);
	horizon = mix(horizon, vec3(1.0, 0.5, 0.25), sunset * (0.35 + 0.65 * towardSun));
	zenith = mix(zenith, vec3(0.2, 0.2, 0.45), sunset * 0.5);
	vec3 col = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.45));
	float s = max(dot(d, uSunDir), 0.0);
	float sunVisible = smoothstep(-0.06, 0.02, uSunDir.y);
	col += sunColor() * (pow(s, 6.0) * 0.25 + pow(s, 120.0) * 0.6) * sunVisible;
	col += sunColor() * smoothstep(0.9993, 0.9997, s) * 6.0 * sunVisible;
	float night = 1.0 - day;
	if (night > 0.01) {
		vec3 sd = d * 260.0;
		float star = hash(floor(sd.xy) + floor(sd.z) * 17.0);
		col += vec3(0.9, 0.95, 1.0) * smoothstep(0.9965, 1.0, star) * night * smoothstep(0.02, 0.25, d.y) * 1.5;
		float m = max(dot(d, moonDir()), 0.0);
		col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9990, 0.9994, m) * 2.0 + pow(m, 60.0) * 0.12) * night;
	}
	// a few soft clouds
	if (d.y > 0.0) {
		vec2 cp = d.xz / (d.y + 0.15) * 1.6 + vec2(uTime * 0.01, 0.0);
		float c = smoothstep(0.55, 0.85, fbm(cp));
		vec3 cloudCol = mix(vec3(0.05, 0.06, 0.1), mix(vec3(1.0), vec3(1.0, 0.65, 0.45), sunset), day * 0.95 + 0.05);
		col = mix(col, cloudCol, c * 0.7 * smoothstep(0.0, 0.15, d.y));
	}
	return col;
}

/** Mountains and the forest on the shore, as layers of silhouettes around the lake. Returns rgb and coverage. */
vec4 shoreColor(vec3 d) {
	float horizontal = length(d.xz);
	float e = d.y / max(horizontal, 0.0001);
	float az = atan(d.z, d.x);
	vec2 c = vec2(cos(az), sin(az));
	float day = dayFactor();
	float sunset = sunsetFactor();
	vec3 light = mix(vec3(0.12, 0.15, 0.24), sunColor(), day);
	vec3 haze = skyColor(normalize(vec3(d.x, 0.02, d.z)));
	float lit = 0.55 + 0.45 * max(dot(normalize(vec3(c.x, 0.6, c.y)), -normalize(vec3(uSunDir.x, -0.3, uSunDir.z))), 0.0);

	float far = 0.04 + 0.19 * ridged(c * 2.4 + 4.0);
	float mid = 0.025 + 0.085 * ridged(c * 3.0 + 9.0);
	float trees = 0.012 + 0.012 * fbm(c * 9.0) + 0.009 * noise(c * 120.0) + 0.006 * abs(sin(az * 260.0));
	if (e < trees) {
		vec3 col = mix(vec3(0.03, 0.08, 0.04), vec3(0.08, 0.16, 0.07), noise(c * 80.0 + e * 400.0)) * light * 1.4;
		return vec4(mix(col, haze, 0.18), 1.0);
	}
	if (e < mid) {
		vec3 col = mix(vec3(0.08, 0.14, 0.1), vec3(0.16, 0.2, 0.14), fbm(c * 20.0 + e * 60.0)) * light * lit * 1.5;
		return vec4(mix(col, haze, 0.38), 1.0);
	}
	if (e < far) {
		float rock = fbm(c * 30.0 + e * 90.0);
		vec3 col = mix(vec3(0.3, 0.3, 0.34), vec3(0.45, 0.44, 0.46), rock) * light * lit;
		float snow = smoothstep(0.14, 0.17, e + rock * 0.03) * smoothstep(far - 0.05, far - 0.01, e + 0.02);
		col = mix(col, vec3(0.95, 0.96, 1.0) * mix(light, vec3(1.0, 0.7, 0.6), sunset * 0.5) * lit * 1.1, snow);
		return vec4(mix(col, haze, 0.55), 1.0);
	}
	return vec4(0.0);
}

vec3 environment(vec3 d) {
	vec4 shore = shoreColor(d);
	return mix(skyColor(d), shore.rgb, shore.a);
}

/** Directional waves, derivative only (the normal is all the shading needs). */
vec2 waveSlope(vec2 p, float dist) {
	vec2 g = vec2(0.0);
	float fade = 1.0 / (1.0 + dist * 0.015);
	float amp = 0.11 * uWave;
	float w = 0.55;
	vec2 dir = normalize(vec2(1.0, 0.35));
	for (int i = 0; i < 7; i++) {
		float phase = dot(dir, p) * w + uTime * sqrt(9.81 * w) * 0.9;
		g += dir * (amp * w * cos(phase));
		dir = vec2(dir.x * 0.8 - dir.y * 0.6, dir.x * 0.6 + dir.y * 0.8);
		w *= 1.55;
		amp *= 0.62;
		fade *= 0.9;
	}
	vec2 rp = p * 3.0 + uTime * vec2(0.4, 0.25);
	g += (vec2(noise(rp), noise(rp + 5.2)) - 0.5) * 0.08 * uWave;
	return g * fade;
}

float sdEllipsoid(vec3 p, vec3 r) {
	float k0 = length(p / r);
	float k1 = length(p / (r * r));
	return k0 * (k0 - 1.0) / k1;
}
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
	vec3 pa = p - a;
	vec3 ba = b - a;
	float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
	return length(pa - ba * h) - r;
}
float sdBox(vec3 p, vec3 b, float r) {
	vec3 q = abs(p) - b;
	return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

/** Vehicle in local space (x right, y up, z forward). x: distance, y: material id. */
vec2 vehicle(vec3 p) {
	vec2 res = vec2(1e5, 0.0);
	float paddle = uPaddle;
	if (uVehicle < 1.5) {
		// kayak
		float hull = max(sdEllipsoid(p, vec3(0.36, 0.3, 2.5)), p.y - 0.12);
		hull = max(hull, -sdEllipsoid(p - vec3(0.0, 0.14, -0.1), vec3(0.26, 0.12, 0.45)));
		res = vec2(hull, 1.0);
		float body = sdCapsule(p, vec3(0.0, 0.05, -0.1), vec3(0.0, 0.62, -0.05), 0.17);
		if (body < res.x) res = vec2(body, 2.0);
		float head = length(p - vec3(0.0, 0.86, -0.02)) - 0.13;
		if (head < res.x) res = vec2(head, 3.0);
		vec3 a = vec3(-1.15, 0.55 + 0.25 * sin(paddle), 0.25 * cos(paddle));
		vec3 b = vec3(1.15, 0.55 - 0.25 * sin(paddle), -0.25 * cos(paddle));
		float shaft = sdCapsule(p, a, b, 0.025);
		float blades = min(length((p - a) * vec3(1.0, 1.0, 3.5)) - 0.16, length((p - b) * vec3(1.0, 1.0, 3.5)) - 0.16);
		float pad = min(shaft, blades * 0.5);
		if (pad < res.x) res = vec2(pad, 4.0);
	} else if (uVehicle < 2.5) {
		// rowing boat
		vec3 q = p;
		float hull = max(sdEllipsoid(q, vec3(0.75, 0.5, 1.9)), q.y - 0.28);
		hull = max(hull, -max(sdEllipsoid(q - vec3(0.0, 0.05, 0.0), vec3(0.66, 0.45, 1.8)), -q.y - 0.05));
		res = vec2(hull, 5.0);
		float bench = sdBox(q - vec3(0.0, 0.1, 0.1), vec3(0.62, 0.03, 0.14), 0.01);
		if (bench < res.x) res = vec2(bench, 6.0);
		float body = sdCapsule(q, vec3(0.0, 0.15, 0.1), vec3(0.0, 0.7, 0.05 + 0.08 * sin(paddle)), 0.18);
		if (body < res.x) res = vec2(body, 2.0);
		float head = length(q - vec3(0.0, 0.93, 0.08 + 0.08 * sin(paddle))) - 0.13;
		if (head < res.x) res = vec2(head, 3.0);
		vec3 mirror = vec3(abs(q.x), q.y, q.z);
		vec3 lock = vec3(0.7, 0.3, 0.2);
		vec3 blade = vec3(1.9, -0.05 + 0.2 * max(sin(paddle), 0.0), 0.2 - 0.6 * cos(paddle));
		float oar = sdCapsule(mirror, lock + (lock - blade) * 0.35, blade, 0.03);
		if (oar < res.x) res = vec2(oar, 6.0);
	} else {
		// motorboat: pointed bow, flat transom, open cockpit
		vec3 q = p;
		float bow = smoothstep(0.3, 3.0, q.z);
		vec3 r = vec3(1.1 * (1.0 - 0.8 * bow * bow), 0.62, 3.2);
		float hull = max(sdEllipsoid(q, r), q.y - 0.4);
		hull = max(hull, -(q.z + 2.7));
		hull = max(hull, -(q.y + 0.45));
		float cockpit = max(sdEllipsoid(q - vec3(0.0, 0.1, -0.6), vec3(0.85, 0.42, 1.9)), -q.y + 0.05);
		hull = max(hull, -cockpit);
		res = vec2(hull, 7.0);
		if (hull < 0.02 && abs(q.y - 0.12) < 0.07) res.y = 8.0;
		if (hull < 0.02 && q.y < 0.33 && sdEllipsoid(q - vec3(0.0, 0.1, -0.6), vec3(0.9, 0.47, 1.95)) < 0.0) res.y = 6.0;
		float shield = sdBox(q - vec3(0.0, 0.62, 0.75), vec3(0.72, 0.2, 0.02), 0.02);
		if (shield < res.x) res = vec2(shield, 9.0);
		float body = sdCapsule(q, vec3(0.0, 0.2, 0.0), vec3(0.0, 0.8, 0.0), 0.18);
		if (body < res.x) res = vec2(body, 2.0);
		float head = length(q - vec3(0.0, 1.05, 0.02)) - 0.13;
		if (head < res.x) res = vec2(head, 3.0);
		float motor = sdBox(q - vec3(0.0, 0.2, -2.85), vec3(0.16, 0.32, 0.14), 0.05);
		if (motor < res.x) res = vec2(motor, 10.0);
	}
	return res;
}

vec3 toLocal(vec3 p) {
	vec3 q = p - uBoat;
	float c = cos(uBoatYaw);
	float s = sin(uBoatYaw);
	q = vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z);
	float cr = cos(uBoatRoll);
	float sr = sin(uBoatRoll);
	return vec3(cr * q.x + sr * q.y, -sr * q.x + cr * q.y, q.z);
}

vec2 mapVehicle(vec3 p) { return vehicle(toLocal(p)); }

vec3 vehicleNormal(vec3 p) {
	vec2 e = vec2(0.003, 0.0);
	return normalize(vec3(
		mapVehicle(p + e.xyy).x - mapVehicle(p - e.xyy).x,
		mapVehicle(p + e.yxy).x - mapVehicle(p - e.yxy).x,
		mapVehicle(p + e.yyx).x - mapVehicle(p - e.yyx).x));
}

vec3 materialColor(float id) {
	if (id < 1.5) return vec3(0.95, 0.55, 0.05);
	if (id < 2.5) return vec3(0.85, 0.15, 0.12);
	if (id < 3.5) return vec3(0.85, 0.65, 0.5);
	if (id < 4.5) return vec3(0.15, 0.15, 0.18);
	if (id < 5.5) return vec3(0.12, 0.35, 0.55);
	if (id < 6.5) return vec3(0.55, 0.38, 0.22);
	if (id < 7.5) return vec3(0.93, 0.93, 0.95);
	if (id < 8.5) return vec3(0.05, 0.25, 0.6);
	if (id < 9.5) return vec3(0.25, 0.35, 0.4);
	return vec3(0.12, 0.12, 0.14);
}

vec3 lightDir() { return uSunDir.y > -0.05 ? uSunDir : moonDir(); }
vec3 lightColor() { return mix(vec3(0.3, 0.36, 0.55), sunColor() * 1.15, dayFactor()); }
vec3 ambient() { return mix(vec3(0.08, 0.1, 0.17), vec3(0.35, 0.42, 0.55), dayFactor()); }

void main() {
	vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
	vec3 fw = normalize(uCamTarget - uCamPos);
	vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
	vec3 up = cross(rt, fw);
	vec3 d = normalize(fw * 1.35 + rt * uv.x + up * uv.y);
	vec3 ro = uCamPos;

	float tWater = d.y < -0.0001 ? -ro.y / d.y : 1e9;
	vec3 col;

	// vehicle: raymarch only where the ray passes its bounding sphere
	float tVehicle = 1e9;
	float vehicleId = 0.0;
	if (uVehicle > 0.5) {
		vec3 oc = ro - uBoat;
		float b = dot(oc, d);
		float cc = dot(oc, oc) - 16.0;
		float disc = b * b - cc;
		if (disc > 0.0) {
			float t = max(-b - sqrt(disc), 0.0);
			float tEnd = -b + sqrt(disc);
			for (int i = 0; i < 70; i++) {
				vec2 h = mapVehicle(ro + d * t);
				if (h.x < 0.002) { tVehicle = t; vehicleId = h.y; break; }
				t += h.x;
				if (t > tEnd) break;
			}
		}
	}

	if (tVehicle < tWater) {
		vec3 p = ro + d * tVehicle;
		vec3 n = vehicleNormal(p);
		vec3 base = materialColor(vehicleId);
		float diff = max(dot(n, lightDir()), 0.0);
		float sky = 0.5 + 0.5 * n.y;
		col = base * (lightColor() * diff + ambient() * sky);
		float spec = pow(max(dot(reflect(d, n), lightDir()), 0.0), vehicleId > 8.5 && vehicleId < 9.5 ? 60.0 : 24.0);
		col += lightColor() * spec * 0.35;
		if (vehicleId > 8.5 && vehicleId < 9.5) col = mix(col, environment(reflect(d, n)), 0.55);
	} else if (tWater < 1e8) {
		vec3 p = ro + d * tWater;
		vec2 slope = waveSlope(p.xz, tWater);
		// Wake behind the vehicle and a ring of ripples around it.
		vec3 lp = toLocal(vec3(p.x, 0.0, p.z));
		float speed01 = clamp(uSpeed / 6.0, 0.0, 1.0);
		float behind = -lp.z;
		float foam = 0.0;
		if (behind > 0.0 && uSpeed > 0.05) {
			float spread = behind * 0.36;
			float arm = exp(-abs(abs(lp.x) - spread - 0.4) * (2.5 + 0.02 * behind));
			float center = exp(-abs(lp.x) * (2.5 + 0.05 * behind)) * 0.6;
			float fade = exp(-behind * mix(0.12, 0.03, speed01)) * smoothstep(0.0, 3.0, behind);
			float sparkle = noise(vec2(lp.x * 4.0, behind * 2.0 - uTime * 3.0));
			foam = (arm + center) * fade * (0.4 + 0.6 * sparkle) * (0.2 + 0.45 * speed01);
			slope += vec2(sin(behind * 6.0 - uTime * 8.0)) * arm * fade * 0.12;
		}
		float r = length(lp.xz * vec2(1.6, 0.55));
		float ring = exp(-abs(r - 1.3) * 4.0) * (0.2 + 0.3 * speed01);
		if (uVehicle < 0.5) ring = exp(-abs(length(lp.xz) - 0.6 - 0.3 * sin(uTime * 2.0)) * 6.0) * 0.25;
		foam = clamp(foam + ring * noise(lp.xz * 6.0 + uTime), 0.0, 1.0);

		vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
		vec3 rd = reflect(d, n);
		rd.y = abs(rd.y);
		vec3 refl = environment(rd);
		float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-d, n), 0.0), 5.0);
		vec3 deep = mix(vec3(0.004, 0.015, 0.025), vec3(0.02, 0.12, 0.15), dayFactor());
		float scatter = pow(max(dot(n, -d), 0.0), 2.0) * max(dot(normalize(lightDir() - d), n), 0.0);
		vec3 water = deep + vec3(0.03, 0.12, 0.1) * scatter * dayFactor();
		col = mix(water, refl, fres);
		float sp = pow(max(dot(rd, lightDir()), 0.0), 400.0);
		col += lightColor() * sp * (uSunDir.y > -0.05 ? 4.0 : 1.5);
		// shadow of the vehicle on the water
		if (uVehicle > 0.5) {
			float shadow = exp(-dot(lp.xz * vec2(1.4, 0.5), lp.xz * vec2(1.4, 0.5)) * 0.8);
			col *= 1.0 - shadow * 0.35;
		}
		col = mix(col, (lightColor() + ambient()) * 0.9, foam);
		// haze toward the shore
		vec3 haze = environment(normalize(vec3(d.x, 0.0005, d.z)));
		col = mix(col, haze, smoothstep(150.0, 900.0, tWater) * 0.6);
	} else {
		col = environment(d);
	}

	col = 1.0 - exp(-col * 1.25);
	col = pow(col, vec3(0.92));
	gl_FragColor = vec4(col, 1.0);
}
`;

const SCRIPT = `
(function () {
	const SPEEDS = ${JSON.stringify(LAKE_VEHICLE_SPEEDS)};
	const LOOK = ${JSON.stringify(LAKE_LOOK_SENSITIVITY)};
	const PITCH = ${JSON.stringify(LAKE_PITCH_LIMITS)};
	const LAKE_RADIUS = 420;
	const canvas = document.getElementById('c');
	const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: true }) || canvas.getContext('experimental-webgl');
	const state = { x: 0, z: 0, heading: -1.45, speed: 0, camYaw: -1.45, pitch: 0.3, vehicle: 'kayak', hour: 19, waves: 1, speedLevel: 1, paddle: 0, hasSettings: false };
	function send(msg) {
		const text = JSON.stringify(msg);
		if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
		else if (window.parent && window.parent !== window) window.parent.postMessage(text, '*');
	}
	function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
	function vehicleIndex(v) { return v === 'swim' ? 0 : v === 'kayak' ? 1 : v === 'rowboat' ? 2 : 3; }
	function parseMessage(raw) {
		if (typeof raw !== 'string') return raw;
		try { return JSON.parse(raw); } catch (e) { return null; }
	}
	window.lakeReceive = function (raw) {
		const msg = parseMessage(raw);
		if (!msg) return;
		if (msg.type === 'look') {
			const limits = PITCH[state.vehicle === 'swim' ? 'swim' : 'boat'];
			state.heading -= msg.dx * LOOK.steer;
			state.pitch = clamp(state.pitch + msg.dy * LOOK.tilt, limits[0], limits[1]);
		} else if (msg.type === 'settings') {
			if (msg.vehicle && msg.vehicle !== state.vehicle) {
				state.vehicle = msg.vehicle;
				const lim = PITCH[state.vehicle === 'swim' ? 'swim' : 'boat'];
				state.pitch = clamp(state.vehicle === 'swim' ? 0.02 : 0.3, lim[0], lim[1]);
			}
			if (typeof msg.hour === 'number') state.hour = msg.hour;
			if (typeof msg.waves === 'number') state.waves = msg.waves;
			if (typeof msg.speedLevel === 'number') state.speedLevel = msg.speedLevel;
			state.hasSettings = true;
		}
	};
	window.addEventListener('message', function (e) { window.lakeReceive(e.data); });
	if (!gl) { send({ type: 'error', reason: 'webgl' }); return; }

	const vs = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
	function compile(type, src) {
		const s = gl.createShader(type);
		gl.shaderSource(s, src);
		gl.compileShader(s);
		if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { send({ type: 'error', reason: gl.getShaderInfoLog(s) }); }
		return s;
	}
	const prog = gl.createProgram();
	gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
	gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, document.getElementById('fs').textContent));
	gl.linkProgram(prog);
	gl.useProgram(prog);
	const buf = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, buf);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	const loc = gl.getAttribLocation(prog, 'p');
	gl.enableVertexAttribArray(loc);
	gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
	const u = {};
	['uRes', 'uTime', 'uCamPos', 'uCamTarget', 'uSunDir', 'uBoat', 'uBoatYaw', 'uBoatRoll', 'uVehicle', 'uWave', 'uSpeed', 'uPaddle'].forEach(function (n) { u[n] = gl.getUniformLocation(prog, n); });

	// Keep the pixel count moderate so phones stay smooth, the picture is upscaled by the browser.
	const MAX_PIXELS = 520000;
	function resize() {
		const w = window.innerWidth;
		const h = window.innerHeight;
		const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / Math.max(w * h, 1)));
		canvas.width = Math.max(1, Math.round(w * scale));
		canvas.height = Math.max(1, Math.round(h * scale));
		gl.viewport(0, 0, canvas.width, canvas.height);
	}
	window.addEventListener('resize', resize);
	resize();

	function sunDirection(hour) {
		const dayAngle = (hour - 6) / 12 * Math.PI;
		const elevation = Math.sin(dayAngle) * 0.95;
		const azimuth = (hour - 12) / 12 * Math.PI + Math.PI * 0.5;
		const horizontal = Math.sqrt(Math.max(1 - elevation * elevation, 0));
		return [Math.cos(azimuth) * horizontal, elevation, Math.sin(azimuth) * horizontal];
	}

	/** Swimming looks from the eyes just above the water, boats are followed from behind. */
	function cameraView(t, bob) {
		const cy = Math.sin(state.camYaw);
		const cz = Math.cos(state.camYaw);
		if (state.vehicle === 'swim') {
			const eye = 0.32 + bob * 1.5 + Math.sin(t * 2.4) * 0.03;
			const cp = Math.cos(state.pitch);
			return { cam: [state.x, eye, state.z], look: [state.x + cy * cp, eye + Math.sin(state.pitch), state.z + cz * cp] };
		}
		const dist = state.vehicle === 'motorboat' ? 11 : 7.5;
		const height = state.vehicle === 'motorboat' ? 1.6 : 1.2;
		const camY = Math.max(height + Math.sin(state.pitch) * dist, 0.35);
		const cam0x = state.x - cy * Math.cos(state.pitch) * dist;
		const cam0z = state.z - cz * Math.cos(state.pitch) * dist;
		const lookDown = state.pitch * 0.85;
		return {
			cam: [cam0x, camY, cam0z],
			// Looking down a bit less than the camera is raised keeps the vehicle and, for low tilts, the horizon in view.
			look: [cam0x + cy * Math.cos(lookDown), camY - Math.sin(lookDown), cam0z + cz * Math.cos(lookDown)],
		};
	}

	const clock = { start: performance.now(), last: performance.now(), sentReady: false };
	function frame(now) {
		const dt = Math.min((now - clock.last) / 1000, 0.1);
		clock.last = now;
		const t = (now - clock.start) / 1000;
		const target = (SPEEDS[state.vehicle] || [0])[state.speedLevel] || 0;
		state.speed += (target - state.speed) * Math.min(dt * (state.vehicle === 'motorboat' ? 0.8 : 1.5), 1);
		const fx = Math.sin(state.heading);
		const fz = Math.cos(state.heading);
		state.x += fx * state.speed * dt;
		state.z += fz * state.speed * dt;
		const r = Math.sqrt(state.x * state.x + state.z * state.z);
		if (r > LAKE_RADIUS) { state.x *= LAKE_RADIUS / r; state.z *= LAKE_RADIUS / r; }
		state.paddle += dt * (1.2 + state.speed * 0.9);
		// The camera follows the heading with a little delay, like a chase camera.
		const diff = Math.atan2(Math.sin(state.heading - state.camYaw), Math.cos(state.heading - state.camYaw));
		state.camYaw += diff * Math.min(dt * 4, 1);

		const bob = Math.sin(t * 1.3) * 0.05 * state.waves + Math.sin(t * 2.1 + 1) * 0.03 * state.waves;
		const roll = Math.sin(t * 1.1) * 0.035 * state.waves + diff * 0.25;
		const view = cameraView(t, bob);
		const cam = view.cam;
		const look = view.look;
		const sun = sunDirection(state.hour);
		gl.uniform2f(u.uRes, canvas.width, canvas.height);
		gl.uniform1f(u.uTime, t);
		gl.uniform3f(u.uCamPos, cam[0], cam[1], cam[2]);
		gl.uniform3f(u.uCamTarget, look[0], look[1], look[2]);
		gl.uniform3f(u.uSunDir, sun[0], sun[1], sun[2]);
		gl.uniform3f(u.uBoat, state.x, bob, state.z);
		gl.uniform1f(u.uBoatYaw, state.heading);
		gl.uniform1f(u.uBoatRoll, roll);
		gl.uniform1f(u.uVehicle, vehicleIndex(state.vehicle));
		gl.uniform1f(u.uWave, state.waves);
		gl.uniform1f(u.uSpeed, state.speed);
		gl.uniform1f(u.uPaddle, state.paddle);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		if (!clock.sentReady) { clock.sentReady = true; send({ type: 'ready' }); }
		requestAnimationFrame(frame);
	}
	requestAnimationFrame(frame);
})();
`;

export const LAKE_SCENE_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<style>
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0b1424; touch-action: none; }
canvas { display: block; width: 100%; height: 100%; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script id="fs" type="x-shader/x-fragment">${FRAGMENT_SHADER}</script>
<script>${SCRIPT}</script>
</body>
</html>`;
