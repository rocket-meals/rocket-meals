// Bart Scan, photo based head scan in the browser.
// A clean generic head (ICT-FaceKit, MIT License) is shown empty. MediaPipe
// finds the face in the camera picture, the head is fitted to it and every
// part of the head that the camera sees well is painted with the picture.
// Nothing leaves the device: the result is stored in IndexedDB only.

// The engine (MediaPipe) is part of the app, nothing is fetched from a third party.
// In the browser the page loads the files from its own folder. Inside the app the
// page has no folder, so the app hands the same files over in pieces.
const ENGINE_FILES = {
	library: { name: 'vision_bundle.webviewjs', type: 'text/javascript' },
	loader: { name: 'vision_wasm_internal.webviewjs', type: 'text/javascript' },
	wasm: { name: 'vision_wasm_internal.wasm', type: 'application/wasm' },
	face: { name: 'face_landmarker.task', type: 'application/octet-stream' },
	person: { name: 'selfie_multiclass.tflite', type: 'application/octet-stream' },
};

const TEXTS = {
	de: {
		title: 'Kopf scannen',
		introA: 'Du siehst gleich einen leeren 3D Kopf. Dreh deinen Kopf langsam, dann füllt er sich live mit deinem Bild.',
		introB: 'Bitte Brille absetzen und für gleichmäßiges Licht sorgen.',
		introC: 'Alles läuft auf diesem Gerät. Die Bilder werden nirgendwohin geschickt.',
		start: 'Kamera starten',
		show: 'Letzten Scan ansehen',
		loading: 'Erkennung wird geladen',
		noCamera: 'Kamera nicht verfügbar',
		noEngine: 'Die Erkennung konnte nicht geladen werden',
		noFace: 'Gesicht nicht erkannt',
		noFaceSub: 'Halte das Handy auf Armlänge vor dein Gesicht',
		front: 'Schau gerade in die Kamera',
		frontSub: 'Kurz still halten',
		right: 'Kopf langsam nach rechts drehen',
		left: 'Kopf langsam nach links drehen',
		up: 'Kinn anheben',
		almost: 'Fast fertig, noch die grauen Stellen zeigen',
		complete: 'Alles erfasst',
		turnSub: 'Graue Stellen fehlen noch',
		slow: 'Etwas langsamer bewegen',
		filled: 'gefüllt',
		done: 'Fertig',
		again: 'Neu scannen',
		saved: 'Dein Kopf',
		savedSub: 'Zum Drehen ziehen. Gespeichert nur auf diesem Gerät.',
	},
	en: {
		title: 'Scan your head',
		introA: 'You will see an empty 3D head. Turn your head slowly and it fills live with your picture.',
		introB: 'Please take off your glasses and use even light.',
		introC: 'Everything runs on this device. The pictures are not sent anywhere.',
		start: 'Start camera',
		show: 'Show last scan',
		loading: 'Loading detection',
		noCamera: 'Camera not available',
		noEngine: 'The detection could not be loaded',
		noFace: 'No face found',
		noFaceSub: 'Hold the phone at arm length in front of your face',
		front: 'Look straight into the camera',
		frontSub: 'Hold still for a moment',
		right: 'Slowly turn your head to the right',
		left: 'Slowly turn your head to the left',
		up: 'Lift your chin',
		almost: 'Almost done, show the grey parts',
		complete: 'Everything captured',
		turnSub: 'Grey parts are still missing',
		slow: 'Move a little slower',
		filled: 'filled',
		done: 'Done',
		again: 'Scan again',
		saved: 'Your head',
		savedSub: 'Drag to rotate. Stored on this device only.',
	},
};
const T = TEXTS[(navigator.language || 'de').startsWith('de') ? 'de' : 'en'];
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

const ATLAS_W = 2560;
const ATLAS_H = 1024;
const DEPTH = 512;
// Largest mean distance (head units, about metres) between fitted head and landmarks for a frame to be used.
const MAX_FIT_ERROR = 0.006;

// ---------- app bridge ----------

// Messages to the host: the WebView in the app, the surrounding page in the browser.
const post = message => {
	const text = JSON.stringify(message);
	if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
	else if (window.parent !== window) window.parent.postMessage(text, location.origin);
};
const inApp = () => Boolean(window.ReactNativeWebView);

const toBytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

const incoming = { files: {}, waiting: {}, onFrame: null };
window.__bartScan = {
	// One piece of an engine file, base64. The pieces arrive in order.
	file: (key, index, total, piece) => {
		const parts = incoming.files[key] || [];
		incoming.files[key] = parts;
		parts[index] = toBytes(piece);
		if (index === total - 1 && incoming.waiting[key]) incoming.waiting[key].resolve(new Blob(parts, { type: ENGINE_FILES[key].type }));
	},
	engineFailed: message => Object.values(incoming.waiting).forEach(w => w.reject(new Error(message))),
	// One camera picture from the app, base64 JPEG.
	frame: picture => {
		if (incoming.onFrame) incoming.onFrame(picture);
	},
	framesFailed: () => {
		if (incoming.onFrame) incoming.onFrame(null);
	},
};
window.addEventListener('message', e => {
	if (e.origin !== location.origin || e.source !== window.parent || typeof e.data !== 'object' || !e.data) return;
	if (e.data.type === 'frame') window.__bartScan.frame(e.data.picture);
	if (e.data.type === 'frames-failed') window.__bartScan.framesFailed();
});

const loadEngineFiles = async () => {
	const keys = Object.keys(ENGINE_FILES);
	if (inApp()) {
		incoming.files = {};
		const all = Promise.all(keys.map(key => new Promise((resolve, reject) => {
			incoming.waiting[key] = { resolve, reject };
		})));
		post({ type: 'need-engine' });
		const blobs = await all;
		incoming.files = {};
		return Object.fromEntries(keys.map((key, i) => [key, blobs[i]]));
	}
	const blobs = await Promise.all(keys.map(async key => {
		const res = await fetch(`engine/${ENGINE_FILES[key].name}`);
		if (!res.ok) throw new Error(`${ENGINE_FILES[key].name}: ${res.status}`);
		return new Blob([await res.arrayBuffer()], { type: ENGINE_FILES[key].type });
	}));
	return Object.fromEntries(keys.map((key, i) => [key, blobs[i]]));
};

// ---------- camera ----------

// Mode 1: live video of the page itself.
const openVideo = async () => {
	const stream = await navigator.mediaDevices.getUserMedia({
		audio: false,
		video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
	});
	const el = $('cam');
	el.srcObject = stream;
	await el.play();
	// The video keeps running while a picture is worked on. Landmarks, mask and texture must come
	// from the very same picture, so every picture is copied once and only the copy is used.
	const still = document.createElement('canvas');
	const pen = still.getContext('2d');
	return {
		mode: 'video',
		el,
		grab: () => {
			if (still.width !== el.videoWidth || still.height !== el.videoHeight) {
				still.width = el.videoWidth;
				still.height = el.videoHeight;
			}
			pen.drawImage(el, 0, 0);
			return still;
		},
		size: () => [still.width, still.height],
		stamp: () => (el.readyState >= 2 ? el.currentTime : -1),
		stop: () => stream.getTracks().forEach(t => t.stop()),
	};
};

// Mode 2: single pictures from the camera of the app (expo-camera), for a WebView without camera access.
const openFrames = async () => {
	const el = $('camFrames');
	const state = { stamp: -1, on: true };
	await new Promise((resolve, reject) => {
		incoming.onFrame = async picture => {
			if (!picture) return reject(new Error('no camera'));
			const bitmap = await createImageBitmap(new Blob([toBytes(picture)], { type: 'image/jpeg' })).catch(() => null);
			if (!state.on) return null;
			if (bitmap) {
				const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
				el.width = Math.round(bitmap.width * scale);
				el.height = Math.round(bitmap.height * scale);
				el.getContext('2d').drawImage(bitmap, 0, 0, el.width, el.height);
				bitmap.close();
				state.stamp += 1;
				resolve();
			}
			post({ type: 'next-frame' });
			return null;
		};
		post({ type: 'start-frames' });
	});
	return {
		mode: 'frames',
		el,
		grab: () => el,
		size: () => [el.width, el.height],
		stamp: () => state.stamp,
		stop: () => {
			state.on = false;
			incoming.onFrame = null;
			post({ type: 'stop-frames' });
		},
	};
};

const openCamera = async () => {
	const hosted = inApp() || window.parent !== window;
	if (params.get('camera') === 'frames') return openFrames();
	try {
		return await openVideo();
	} catch (err) {
		if (!hosted) throw err;
		return openFrames();
	}
};

// ---------- small math helpers (row major 3x3) ----------

const b64 = (text, Type) => {
	const bin = atob(text);
	const bytes = new Uint8Array(bin.length);
	for (const i of bytes.keys()) bytes[i] = bin.charCodeAt(i);
	return new Type(bytes.buffer);
};

const jacobiTop = A => {
	const V = [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => (i === j ? 1 : 0)));
	for (const _sweep of Array(24).keys()) {
		for (const p of [0, 1, 2]) {
			for (const q of [1, 2, 3].filter(x => x > p)) {
				if (Math.abs(A[p][q]) < 1e-14) continue;
				const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
				const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
				const c = 1 / Math.sqrt(t * t + 1);
				const s = t * c;
				for (const k of [0, 1, 2, 3]) {
					const akp = A[k][p];
					const akq = A[k][q];
					A[k][p] = c * akp - s * akq;
					A[k][q] = s * akp + c * akq;
				}
				for (const k of [0, 1, 2, 3]) {
					const apk = A[p][k];
					const aqk = A[q][k];
					A[p][k] = c * apk - s * aqk;
					A[q][k] = s * apk + c * aqk;
				}
				for (const k of [0, 1, 2, 3]) {
					const vkp = V[k][p];
					const vkq = V[k][q];
					V[k][p] = c * vkp - s * vkq;
					V[k][q] = s * vkp + c * vkq;
				}
			}
		}
	}
	const best = [0, 1, 2, 3].reduce((m, i) => (A[i][i] > A[m][m] ? i : m), 0);
	return [0, 1, 2, 3].map(k => V[k][best]);
};

// Weighted similarity fit: b = s * R * a + t (Horn's quaternion method).
const procrustes = (a, b, w, n) => {
	const ma = [0, 0, 0];
	const mb = [0, 0, 0];
	const acc = { ws: 0 };
	for (const i of Array(n).keys()) {
		acc.ws += w[i];
		for (const k of [0, 1, 2]) {
			ma[k] += w[i] * a[i * 3 + k];
			mb[k] += w[i] * b[i * 3 + k];
		}
	}
	for (const k of [0, 1, 2]) {
		ma[k] /= acc.ws;
		mb[k] /= acc.ws;
	}
	const M = new Float64Array(9);
	const sums = { aa: 0 };
	for (const i of Array(n).keys()) {
		const ax = a[i * 3] - ma[0];
		const ay = a[i * 3 + 1] - ma[1];
		const az = a[i * 3 + 2] - ma[2];
		const bx = b[i * 3] - mb[0];
		const by = b[i * 3 + 1] - mb[1];
		const bz = b[i * 3 + 2] - mb[2];
		const wi = w[i] / acc.ws;
		M[0] += wi * ax * bx;
		M[1] += wi * ax * by;
		M[2] += wi * ax * bz;
		M[3] += wi * ay * bx;
		M[4] += wi * ay * by;
		M[5] += wi * ay * bz;
		M[6] += wi * az * bx;
		M[7] += wi * az * by;
		M[8] += wi * az * bz;
		sums.aa += wi * (ax * ax + ay * ay + az * az);
	}
	const norm = Math.max(1e-30, Math.hypot(...M));
	const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = Array.from(M, v => v / norm);
	const q = jacobiTop([
		[xx + yy + zz, yz - zy, zx - xz, xy - yx],
		[yz - zy, xx - yy - zz, xy + yx, zx + xz],
		[zx - xz, xy + yx, -xx + yy - zz, yz + zy],
		[xy - yx, zx + xz, yz + zy, -xx - yy + zz],
	]);
	const ql = Math.hypot(...q);
	const [q0, q1, q2, q3] = q.map(v => v / ql);
	const R = [
		q0 * q0 + q1 * q1 - q2 * q2 - q3 * q3, 2 * (q1 * q2 - q0 * q3), 2 * (q1 * q3 + q0 * q2),
		2 * (q1 * q2 + q0 * q3), q0 * q0 - q1 * q1 + q2 * q2 - q3 * q3, 2 * (q2 * q3 - q0 * q1),
		2 * (q1 * q3 - q0 * q2), 2 * (q2 * q3 + q0 * q1), q0 * q0 - q1 * q1 - q2 * q2 + q3 * q3,
	];
	// trace(R * M) / sum |a|^2
	const tr = { v: 0 };
	for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) tr.v += R[i * 3 + j] * M[j * 3 + i];
	const s = tr.v / sums.aa;
	const t = [0, 1, 2].map(i => mb[i] - s * (R[i * 3] * ma[0] + R[i * 3 + 1] * ma[1] + R[i * 3 + 2] * ma[2]));
	return { s, R, t };
};

const apply = (pose, p, i, out, o) => {
	const x = p[i * 3];
	const y = p[i * 3 + 1];
	const z = p[i * 3 + 2];
	const { s, R, t } = pose;
	out[o * 3] = s * (R[0] * x + R[1] * y + R[2] * z) + t[0];
	out[o * 3 + 1] = s * (R[3] * x + R[4] * y + R[5] * z) + t[1];
	out[o * 3 + 2] = s * (R[6] * x + R[7] * y + R[8] * z) + t[2];
};

// Rotation with the same axis and a scaled angle.
const amplify = (R, f) => {
	const angle = Math.acos(Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)));
	if (angle < 1e-4) return R.slice();
	const k = 1 / (2 * Math.sin(angle));
	const ax = [(R[7] - R[5]) * k, (R[2] - R[6]) * k, (R[3] - R[1]) * k];
	const a = Math.min(angle * f, 1.45);
	const c = Math.cos(a);
	const s = Math.sin(a);
	const [x, y, z] = ax;
	return [
		c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s,
		y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s,
		z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c),
	];
};

const rotYX = (yaw, pitch) => {
	const cy = Math.cos(yaw);
	const sy = Math.sin(yaw);
	const cp = Math.cos(pitch);
	const sp = Math.sin(pitch);
	return [cy, 0, sy, sy * sp, cp, -cy * sp, -sy * cp, sp, cy * cp];
};

// ---------- head model ----------

const loadHead = async () => {
	// Inside the app the page is one packed HTML string and the head comes with it.
	const raw = window.HEAD_JSON || (await (await fetch('head.json')).json());
	const V = b64(raw.V, Float32Array);
	const rv = b64(raw.rv, Uint16Array);
	const uv = b64(raw.uv, Float32Array);
	const F = b64(raw.F, Uint16Array);
	const B = b64(raw.B, Float32Array);
	const BN = b64(raw.BN, Float32Array);
	const ok = Float64Array.from(raw.ok);
	return { nv: raw.nv, nr: raw.nr, nt: raw.nt, V, rv, uv, F, B, BN, ok };
};

// Thin plate spline warp of the generic head towards the personal landmarks.
// The control points never change, so everything expensive is done once.
const buildWarp = head => {
	const SC = 10;
	const ctrl = Array.from(head.ok.keys()).filter(i => head.ok[i] > 0).filter((_, k) => k % 3 === 0);
	const nc = ctrl.length;
	const m = nc + 4;
	const C = new Float64Array(nc * 3);
	ctrl.forEach((i, k) => {
		for (const d of [0, 1, 2]) C[k * 3 + d] = head.B[i * 3 + d] * SC;
	});
	const phi = r2 => (r2 > 1e-12 ? 0.5 * r2 * Math.log(r2) : 0);
	const A = Array.from({ length: m }, () => new Float64Array(2 * m));
	for (const i of Array(nc).keys()) {
		for (const j of Array(nc).keys()) {
			const dx = C[i * 3] - C[j * 3];
			const dy = C[i * 3 + 1] - C[j * 3 + 1];
			const dz = C[i * 3 + 2] - C[j * 3 + 2];
			A[i][j] = phi(dx * dx + dy * dy + dz * dz) + (i === j ? 1e-4 : 0);
		}
		A[i][nc] = 1;
		A[nc][i] = 1;
		for (const d of [0, 1, 2]) {
			A[i][nc + 1 + d] = C[i * 3 + d];
			A[nc + 1 + d][i] = C[i * 3 + d];
		}
	}
	for (const i of Array(m).keys()) A[i][m + i] = 1;
	// Gauss Jordan inverse
	for (const col of Array(m).keys()) {
		const piv = Array.from({ length: m - col }, (_, k) => col + k).reduce((b, r) => (Math.abs(A[r][col]) > Math.abs(A[b][col]) ? r : b), col);
		const tmp = A[col];
		A[col] = A[piv];
		A[piv] = tmp;
		const d = A[col][col];
		for (const j of Array(2 * m).keys()) A[col][j] /= d;
		for (const r of Array(m).keys()) {
			if (r === col) continue;
			const f = A[r][col];
			if (f === 0) continue;
			const row = A[r];
			const src = A[col];
			for (const j of Array(2 * m).keys()) row[j] -= f * src[j];
		}
	}
	// fade: full warp near the face, nothing far away from it
	const valid = Array.from(head.ok.keys()).filter(i => head.ok[i] > 0);
	const fade = new Float32Array(head.nv);
	const W = new Float32Array(head.nv * nc);
	const row = new Float64Array(m);
	for (const v of Array(head.nv).keys()) {
		const x = head.V[v * 3];
		const y = head.V[v * 3 + 1];
		const z = head.V[v * 3 + 2];
		const near = valid.reduce((best, i) => {
			const dx = x - head.B[i * 3];
			const dy = y - head.B[i * 3 + 1];
			const dz = z - head.B[i * 3 + 2];
			return Math.min(best, dx * dx + dy * dy + dz * dz);
		}, 1e9);
		const far = Math.max(Math.sqrt(near) - 0.02, 0) / 0.04;
		fade[v] = Math.exp(-far * far);
		if (fade[v] < 0.003) continue;
		for (const k of Array(nc).keys()) {
			const dx = x * SC - C[k * 3];
			const dy = y * SC - C[k * 3 + 1];
			const dz = z * SC - C[k * 3 + 2];
			row[k] = phi(dx * dx + dy * dy + dz * dz);
		}
		row[nc] = 1;
		row[nc + 1] = x * SC;
		row[nc + 2] = y * SC;
		row[nc + 3] = z * SC;
		for (const j of Array(nc).keys()) {
			const sum = { v: 0 };
			for (const k of Array(m).keys()) sum.v += row[k] * A[k][m + j];
			W[v * nc + j] = sum.v * fade[v];
		}
	}
	return { ctrl, nc, W };
};

const warpHead = (head, warp, shape, out) => {
	const { ctrl, nc, W } = warp;
	const D = new Float32Array(nc * 3);
	ctrl.forEach((i, k) => {
		for (const d of [0, 1, 2]) D[k * 3 + d] = shape[i * 3 + d] - head.B[i * 3 + d];
	});
	for (const v of Array(head.nv).keys()) {
		const acc = [0, 0, 0];
		const base = v * nc;
		for (const k of Array(nc).keys()) {
			const w = W[base + k];
			acc[0] += w * D[k * 3];
			acc[1] += w * D[k * 3 + 1];
			acc[2] += w * D[k * 3 + 2];
		}
		out[v * 3] = head.V[v * 3] + acc[0];
		out[v * 3 + 1] = head.V[v * 3 + 1] + acc[1];
		out[v * 3 + 2] = head.V[v * 3 + 2] + acc[2];
	}
};

const vertexNormals = (head, P, out) => {
	out.fill(0);
	const { F, rv } = head;
	for (const t of Array(head.nt).keys()) {
		const a = rv[F[t * 3]];
		const b = rv[F[t * 3 + 1]];
		const c = rv[F[t * 3 + 2]];
		const ux = P[b * 3] - P[a * 3];
		const uy = P[b * 3 + 1] - P[a * 3 + 1];
		const uz = P[b * 3 + 2] - P[a * 3 + 2];
		const vx = P[c * 3] - P[a * 3];
		const vy = P[c * 3 + 1] - P[a * 3 + 1];
		const vz = P[c * 3 + 2] - P[a * 3 + 2];
		const nx = uy * vz - uz * vy;
		const ny = uz * vx - ux * vz;
		const nz = ux * vy - uy * vx;
		for (const i of [a, b, c]) {
			out[i * 3] += nx;
			out[i * 3 + 1] += ny;
			out[i * 3 + 2] += nz;
		}
	}
	for (const i of Array(head.nv).keys()) {
		const l = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) || 1;
		out[i * 3] /= l;
		out[i * 3 + 1] /= l;
		out[i * 3 + 2] /= l;
	}
};

// The part of the head the scan has to fill: face, jaw and the neck under the chin.
const buildTarget = (head, N) => {
	const { V, B } = head;
	const top = B[10 * 3 + 1] + 0.02;
	const bottom = B[152 * 3 + 1] - 0.055;
	const back = Math.min(B[234 * 3 + 2], B[454 * 3 + 2]) - 0.015;
	const views = [-65, -45, -25, 0, 25, 45, 65].flatMap(a => [-35, -15, 5].map(p => {
		const ar = (a * Math.PI) / 180;
		const pr = (p * Math.PI) / 180;
		return [Math.sin(ar) * Math.cos(pr), Math.sin(pr), Math.cos(ar) * Math.cos(pr)];
	}));
	const target = new Uint8Array(head.nv);
	for (const i of Array(head.nv).keys()) {
		const y = V[i * 3 + 1];
		if (y > top || y < bottom || V[i * 3 + 2] < back) continue;
		const best = views.reduce((m, d) => Math.max(m, N[i * 3] * d[0] + N[i * 3 + 1] * d[1] + N[i * 3 + 2] * d[2]), -1);
		target[i] = best > 0.55 ? 1 : 0;
	}
	return target;
};

// ---------- WebGL ----------

const POSE_GLSL = `
uniform float uS; uniform mat3 uR; uniform vec3 uT; uniform vec2 uImg;
vec3 toImage(vec3 p) { return uS * (p * uR) + uT; }
`;

const SHADERS = {
	depthV: `#version 300 es
in vec3 aPos; ${POSE_GLSL}
void main() { vec3 p = toImage(aPos);
  gl_Position = vec4(2.0 * p.x / uImg.x - 1.0, 1.0 + 2.0 * p.y / uImg.y, clamp(-(p.z - uT.z) / (uS * 0.25), -1.0, 1.0), 1.0); }`,
	depthF: `#version 300 es
precision highp float; out vec4 o; void main() { o = vec4(1.0); }`,
	accV: `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec2 aUv; out vec3 vPos; out vec3 vNrm;
void main() { vPos = aPos; vNrm = aNrm; gl_Position = vec4(aUv * 2.0 - 1.0, 0.0, 1.0); }`,
	accF: `#version 300 es
precision highp float; precision highp sampler2D;
in vec3 vPos; in vec3 vNrm; out vec4 o; ${POSE_GLSL}
uniform sampler2D uPrev; uniform sampler2D uVideo; uniform sampler2D uSeg; uniform sampler2D uDepth; uniform vec3 uView;
bool person(vec2 c) { float k = texture(uSeg, c).r * 255.0; return k > 0.5 && k < 3.5; }
void main() {
  vec4 prev = texelFetch(uPrev, ivec2(gl_FragCoord.xy), 0);
  vec3 p = toImage(vPos);
  vec2 c = vec2(p.x / uImg.x, -p.y / uImg.y);
  float fac = dot(normalize(vNrm), uView);
  bool ok = fac > 0.2 && c.x > 0.01 && c.x < 0.99 && c.y > 0.01 && c.y < 0.99;
  float ref = 0.5 - 0.5 * (p.z - uT.z) / (uS * 0.25);
  ok = ok && ref < texture(uDepth, vec2(c.x, 1.0 - c.y)).r + 0.012;
  vec2 e = 3.0 / uImg;
  ok = ok && person(c) && person(c + vec2(e.x, 0.0)) && person(c - vec2(e.x, 0.0)) && person(c + vec2(0.0, e.y)) && person(c - vec2(0.0, e.y));
  float w = (floor(pow(clamp(fac, 0.0, 1.0), 3.0) * 253.0) + 1.0) / 255.0;
  o = (ok && w > prev.a + 0.02) ? vec4(texture(uVideo, c).rgb, w) : prev;
}`,
	quadV: `#version 300 es
in vec2 aQ; void main() { gl_Position = vec4(aQ, 0.0, 1.0); }`,
	dilF: `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D uAcc; out vec4 o;
void main() { ivec2 q = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(uAcc, q, 0);
  if (c.a > 0.0) { o = vec4(c.rgb, 1.0); return; }
  vec4 s = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 n = texelFetch(uAcc, q + ivec2(x, y), 0); if (n.a > 0.0) s += vec4(n.rgb, 1.0); }
  o = s.a > 0.0 ? vec4(s.rgb / s.a, 1.0) : vec4(0.0); }`,
	viewV: `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec2 aUv; uniform mat3 uRot; uniform vec3 uCenter; uniform float uScale; uniform float uAspect; uniform float uMirror;
out vec3 vN; out vec2 vUv;
void main() { vec3 p = ((aPos - uCenter) * uRot) * uScale; vec3 n = aNrm * uRot; p.x *= uMirror; n.x *= uMirror;
  vN = n; vUv = aUv; gl_Position = vec4(p.x / uAspect, p.y, -p.z * 0.5, 1.0); }`,
	viewF: `#version 300 es
precision highp float; in vec3 vN; in vec2 vUv; uniform sampler2D uTex; out vec4 o;
void main() { vec3 n = normalize(vN); float l = 0.35 + 0.65 * max(dot(n, normalize(vec3(0.25, 0.35, 1.0))), 0.0);
  vec3 clay = vec3(0.43, 0.47, 0.54) * l + 0.10 * pow(max(n.z, 0.0), 12.0);
  vec4 t = texture(uTex, vUv); vec3 col = t.a > 0.01 ? t.rgb / t.a : clay;
  o = vec4(mix(clay, col * (0.93 + 0.07 * l), smoothstep(0.25, 0.75, t.a)), 1.0); }`,
};

const makeGl = (canvas, head) => {
	const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
	const compile = (vs, fs) => {
		const prog = gl.createProgram();
		[[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([type, src]) => {
			const sh = gl.createShader(type);
			gl.shaderSource(sh, src);
			gl.compileShader(sh);
			if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
			gl.attachShader(prog, sh);
		});
		['aPos', 'aNrm', 'aUv'].forEach((name, i) => gl.bindAttribLocation(prog, i, name));
		gl.bindAttribLocation(prog, 3, 'aQ');
		gl.linkProgram(prog);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
		return prog;
	};
	const prog = {
		depth: compile(SHADERS.depthV, SHADERS.depthF),
		acc: compile(SHADERS.accV, SHADERS.accF),
		dil: compile(SHADERS.quadV, SHADERS.dilF),
		view: compile(SHADERS.viewV, SHADERS.viewF),
	};
	const tex = (w, h, internal, format, type, filter) => {
		const t = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, t);
		if (w > 0) gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		return t;
	};
	const fbo = (color, depth) => {
		const f = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, f);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
		if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
		return f;
	};
	const acc = [0, 1].map(() => tex(ATLAS_W, ATLAS_H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST));
	const accFbo = acc.map(t => fbo(t));
	const shown = tex(ATLAS_W, ATLAS_H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
	const shownFbo = fbo(shown);
	const depthColor = tex(DEPTH, DEPTH, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
	const depthTex = tex(DEPTH, DEPTH, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
	const depthFbo = fbo(depthColor, depthTex);
	const video = tex(0, 0, 0, 0, 0, gl.LINEAR);
	const seg = tex(0, 0, 0, 0, 0, gl.NEAREST);

	const vao = gl.createVertexArray();
	gl.bindVertexArray(vao);
	const buffer = (loc, size, data, usage) => {
		const b = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, b);
		gl.bufferData(gl.ARRAY_BUFFER, data, usage);
		gl.enableVertexAttribArray(loc);
		gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
		return b;
	};
	const posData = new Float32Array(head.nr * 3);
	const nrmData = new Float32Array(head.nr * 3);
	const posBuf = buffer(0, 3, posData, gl.DYNAMIC_DRAW);
	const nrmBuf = buffer(1, 3, nrmData, gl.DYNAMIC_DRAW);
	buffer(2, 2, head.uv, gl.STATIC_DRAW);
	const idx = gl.createBuffer();
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, head.F, gl.STATIC_DRAW);
	const quadVao = gl.createVertexArray();
	gl.bindVertexArray(quadVao);
	buffer(3, 2, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

	const state = { cur: 0 };
	const U = (p, name) => gl.getUniformLocation(p, name);
	const setPose = (p, pose, w, h) => {
		gl.uniform1f(U(p, 'uS'), pose.s);
		gl.uniformMatrix3fv(U(p, 'uR'), false, pose.R);
		gl.uniform3fv(U(p, 'uT'), pose.t);
		gl.uniform2f(U(p, 'uImg'), w, h);
	};
	const bind = (unit, t, p, name) => {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, t);
		gl.uniform1i(U(p, name), unit);
	};
	const drawHead = () => {
		gl.bindVertexArray(vao);
		gl.drawElements(gl.TRIANGLES, head.nt * 3, gl.UNSIGNED_SHORT, 0);
	};
	const dilate = () => {
		gl.bindFramebuffer(gl.FRAMEBUFFER, shownFbo);
		gl.viewport(0, 0, ATLAS_W, ATLAS_H);
		gl.disable(gl.DEPTH_TEST);
		gl.useProgram(prog.dil);
		bind(0, acc[state.cur], prog.dil, 'uAcc');
		gl.bindVertexArray(quadVao);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	};

	return {
		gl,
		setGeometry: (P, N) => {
			for (const r of Array(head.nr).keys()) {
				const v = head.rv[r];
				for (const d of [0, 1, 2]) {
					posData[r * 3 + d] = P[v * 3 + d];
					nrmData[r * 3 + d] = N[v * 3 + d];
				}
			}
			gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
			gl.bufferSubData(gl.ARRAY_BUFFER, 0, posData);
			gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf);
			gl.bufferSubData(gl.ARRAY_BUFFER, 0, nrmData);
		},
		clear: () => {
			[...accFbo, shownFbo].forEach(f => {
				gl.bindFramebuffer(gl.FRAMEBUFFER, f);
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
			});
		},
		// Paints every texel that this camera picture sees better than all pictures before.
		paint: (source, w, h, mask, mw, mh, pose, viewDir) => {
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, video);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
			gl.bindTexture(gl.TEXTURE_2D, seg);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mw, mh, 0, gl.RED, gl.UNSIGNED_BYTE, mask);

			gl.bindFramebuffer(gl.FRAMEBUFFER, depthFbo);
			gl.viewport(0, 0, DEPTH, DEPTH);
			gl.enable(gl.DEPTH_TEST);
			gl.depthFunc(gl.LESS);
			gl.clearDepth(1);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.useProgram(prog.depth);
			setPose(prog.depth, pose, w, h);
			drawHead();

			const next = 1 - state.cur;
			gl.bindFramebuffer(gl.FRAMEBUFFER, accFbo[next]);
			gl.viewport(0, 0, ATLAS_W, ATLAS_H);
			gl.disable(gl.DEPTH_TEST);
			gl.useProgram(prog.acc);
			setPose(prog.acc, pose, w, h);
			gl.uniform3fv(U(prog.acc, 'uView'), viewDir);
			bind(0, acc[state.cur], prog.acc, 'uPrev');
			bind(1, video, prog.acc, 'uVideo');
			bind(2, seg, prog.acc, 'uSeg');
			bind(3, depthTex, prog.acc, 'uDepth');
			drawHead();
			state.cur = next;
			dilate();
		},
		draw: (rot, center, mirror) => {
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const cw = Math.round(canvas.clientWidth * dpr);
			const ch = Math.round(canvas.clientHeight * dpr);
			if (canvas.width !== cw || canvas.height !== ch) {
				canvas.width = cw;
				canvas.height = ch;
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, cw, ch);
			gl.clearColor(0.055, 0.067, 0.086, 1);
			gl.clearDepth(1);
			gl.enable(gl.DEPTH_TEST);
			gl.depthFunc(gl.LESS);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.useProgram(prog.view);
			gl.uniformMatrix3fv(U(prog.view, 'uRot'), false, rot);
			gl.uniform3fv(U(prog.view, 'uCenter'), center);
			const aspect = cw / ch;
			gl.uniform1f(U(prog.view, 'uScale'), Math.min(1, aspect) / 0.165);
			gl.uniform1f(U(prog.view, 'uAspect'), aspect);
			gl.uniform1f(U(prog.view, 'uMirror'), mirror ? -1 : 1);
			bind(0, shown, prog.view, 'uTex');
			drawHead();
		},
		// Upright picture of the texture for saving.
		readAtlas: async () => {
			const px = new Uint8Array(ATLAS_W * ATLAS_H * 4);
			gl.bindFramebuffer(gl.FRAMEBUFFER, shownFbo);
			gl.readPixels(0, 0, ATLAS_W, ATLAS_H, gl.RGBA, gl.UNSIGNED_BYTE, px);
			const img = new ImageData(ATLAS_W, ATLAS_H);
			for (const y of Array(ATLAS_H).keys()) {
				img.data.set(px.subarray((ATLAS_H - 1 - y) * ATLAS_W * 4, (ATLAS_H - y) * ATLAS_W * 4), y * ATLAS_W * 4);
			}
			const c = document.createElement('canvas');
			c.width = ATLAS_W;
			c.height = ATLAS_H;
			c.getContext('2d').putImageData(img, 0, 0);
			return new Promise(resolve => c.toBlob(resolve, 'image/png'));
		},
		loadAtlas: bitmap => {
			// The bitmap is already flipped, WebGL ignores UNPACK_FLIP_Y for bitmaps.
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, shown);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		},
	};
};

// ---------- storage (this device only) ----------

const db = () => new Promise((resolve, reject) => {
	const req = indexedDB.open('bartscan', 1);
	req.onupgradeneeded = () => req.result.createObjectStore('kv');
	req.onsuccess = () => resolve(req.result);
	req.onerror = () => reject(req.error);
});
const dbPut = async (key, value) => {
	const d = await db();
	return new Promise((resolve, reject) => {
		const tx = d.transaction('kv', 'readwrite');
		tx.objectStore('kv').put(value, key);
		tx.oncomplete = resolve;
		tx.onerror = () => reject(tx.error);
	});
};
const dbGet = async key => {
	const d = await db();
	return new Promise((resolve, reject) => {
		const req = d.transaction('kv').objectStore('kv').get(key);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
};

// ---------- app ----------

const main = async () => {
	$('introTitle').textContent = T.title;
	$('introA').textContent = T.introA;
	$('introB').textContent = T.introB;
	$('introC').textContent = T.introC;
	$('start').textContent = T.start;
	$('show').textContent = T.show;
	$('done').textContent = T.done;
	$('again').textContent = T.again;

	const head = await loadHead();
	const P = new Float32Array(head.V);
	const N = new Float32Array(head.nv * 3);
	vertexNormals(head, P, N);
	const target = buildTarget(head, N);
	const targetCount = target.reduce((a, b) => a + b, 0);
	const center = [0, head.B[1 * 3 + 1] - 0.012, (head.B[1 * 3 + 2] + Math.min(head.B[234 * 3 + 2], head.B[454 * 3 + 2])) / 2 - 0.02];
	const view = makeGl($('head'), head);
	view.setGeometry(P, N);
	view.clear();

	const st = {
		mode: 'intro', // intro, scan, done
		warp: null,
		shape: null,
		shapeAcc: null,
		shapeW: null,
		buckets: new Set(),
		pose: null,
		lastL: null,
		lastPaint: 0,
		stable: 0,
		seen: new Uint8Array(head.nv),
		progress: 0,
		paints: 0,
		rot: [1, 0, 0, 0, 1, 0, 0, 0, 1],
		drag: { yaw: 0, pitch: 0 },
		videoTime: -1,
		face: null,
		segm: null,
		source: null,
		fast: false,
		resid: 0,
		residLog: [],
	};
	window.__scan = st;

	const setHint = (hint, sub) => {
		$('hint').textContent = hint;
		$('sub').textContent = sub || '';
	};
	const setProgress = () => {
		$('fill').style.width = `${Math.round(st.progress * 100)}%`;
		$('pct').textContent = st.mode === 'scan' ? `${Math.round(st.progress * 100)} % ${T.filled}` : '';
	};

	const saved = await dbGet('head').catch(() => null);
	$('show').hidden = !saved;

	const showSaved = async data => {
		st.mode = 'done';
		P.set(new Float32Array(data.P));
		vertexNormals(head, P, N);
		view.setGeometry(P, N);
		view.loadAtlas(await createImageBitmap(data.atlas, { imageOrientation: 'flipY', premultiplyAlpha: 'none' }));
		$('intro').classList.add('off');
		stopCamera();
		$('done').hidden = true;
		$('again').hidden = false;
		setHint(T.saved, T.savedSub);
		st.progress = 1;
		setProgress();
	};

	const stopCamera = () => {
		if (st.source) st.source.stop();
		st.source = null;
		$('cam').classList.add('off');
		$('camFrames').classList.add('off');
	};

	const finish = async () => {
		const atlas = await view.readAtlas();
		const data = { P: P.buffer.slice(0), atlas, date: Date.now() };
		await dbPut('head', data).catch(() => null);
		stopCamera();
		st.drag = { yaw: 0, pitch: 0 };
		await showSaved(data);
	};

	const reset = () => {
		st.shape = null;
		st.shapeAcc = null;
		st.shapeW = null;
		st.buckets = new Set();
		st.pose = null;
		st.lastL = null;
		st.seen.fill(0);
		st.progress = 0;
		st.paints = 0;
		st.rot = [1, 0, 0, 0, 1, 0, 0, 0, 1];
		P.set(head.V);
		vertexNormals(head, P, N);
		view.setGeometry(P, N);
		view.clear();
	};

	const start = async () => {
		$('start').disabled = true;
		$('start').textContent = T.loading;
		try {
			st.source = await openCamera();
		} catch (err) {
			$('start').disabled = false;
			$('start').textContent = T.noCamera;
			return;
		}
		try {
			if (!st.face) {
				const engine = await loadEngineFiles();
				const vision = await import(URL.createObjectURL(engine.library));
				const files = { wasmLoaderPath: URL.createObjectURL(engine.loader), wasmBinaryPath: URL.createObjectURL(engine.wasm) };
				const make = async (Cls, options, model) => {
					const bytes = new Uint8Array(await model.arrayBuffer());
					const run = delegate => Cls.createFromOptions(files, { ...options, runningMode: 'VIDEO', baseOptions: { modelAssetBuffer: bytes.slice(), delegate } });
					if (params.get('cpu')) return run('CPU');
					return run('GPU').catch(() => run('CPU'));
				};
				st.face = await make(vision.FaceLandmarker, { numFaces: 1 }, engine.face);
				st.segm = await make(vision.ImageSegmenter, { outputCategoryMask: true, outputConfidenceMasks: false }, engine.person);
			}
		} catch (err) {
			console.warn('engine', err);
			stopCamera();
			st.face = null;
			$('start').disabled = false;
			$('start').textContent = T.start;
			$('introC').textContent = `${T.noEngine} (${err && err.message ? err.message : err})`;
			return;
		}
		if (!st.warp) st.warp = buildWarp(head);
		reset();
		st.mode = 'scan';
		$('intro').classList.add('off');
		st.source.el.classList.remove('off');
		$('done').hidden = false;
		$('again').hidden = true;
		$('start').disabled = false;
		$('start').textContent = T.start;
		setHint(T.front, T.frontSub);
		setProgress();
	};

	const updateShape = (L, wv) => {
		const inv = procrustes(L, st.shape, wv, 468);
		const tmp = new Float32Array(3);
		for (const i of Array(468).keys()) {
			apply(inv, L, i, tmp, 0);
			for (const d of [0, 1, 2]) st.shapeAcc[i * 3 + d] += wv[i] * tmp[d];
			st.shapeW[i] += wv[i];
		}
		for (const i of Array(468).keys()) for (const d of [0, 1, 2]) st.shape[i * 3 + d] = st.shapeAcc[i * 3 + d] / st.shapeW[i];
		warpHead(head, st.warp, st.shape, P);
		vertexNormals(head, P, N);
		view.setGeometry(P, N);
	};

	const hintFromMissing = () => {
		const m = [0, 0, 0];
		const count = { n: 0 };
		for (const i of Array(head.nv).keys()) {
			if (!target[i] || st.seen[i]) continue;
			count.n += 1;
			for (const d of [0, 1, 2]) m[d] += N[i * 3 + d];
		}
		st.progress = 1 - count.n / targetCount;
		if (count.n < targetCount * 0.03) return setHint(T.complete, '');
		const len = Math.hypot(...m) || 1;
		if (st.progress > 0.9) return setHint(T.almost, '');
		if (m[1] / len < -0.5 && Math.abs(m[0]) / len < 0.6) return setHint(T.up, T.turnSub);
		// Missing parts on the person's left side face +x. To show them the head turns right.
		return setHint(m[0] > 0 ? T.right : T.left, T.turnSub);
	};

	const onFace = (video, lm, now) => {
		const [w, h] = st.source.size();
		const L = new Float32Array(468 * 3);
		for (const i of Array(468).keys()) {
			L[i * 3] = lm[i].x * w;
			L[i * 3 + 1] = -lm[i].y * h;
			L[i * 3 + 2] = -lm[i].z * w;
		}
		const ref = st.shape || head.B;
		const weights = st.shape ? st.fitW : head.ok;
		const pose = procrustes(ref, L, weights, 468);
		const R = pose.R;
		// camera direction in head space: transpose(R) * (0, 0, 1)
		const viewDir = [R[6], R[7], R[8]];
		st.pose = pose;
		st.rot = amplify(R, 1.45);

		// how far the landmarks moved since the last frame, in head units
		const move = { v: 1 };
		if (st.lastL) {
			const sum = { d: 0 };
			for (const i of Array(468).keys()) sum.d += Math.hypot(L[i * 3] - st.lastL[i * 3], L[i * 3 + 1] - st.lastL[i * 3 + 1]);
			move.v = sum.d / 468 / pose.s;
		}
		st.lastL = L;
		st.stable = move.v < 0.0022 ? st.stable + 1 : 0;
		st.fast = move.v > 0.006;

		const yaw = (Math.atan2(R[2], R[8]) * 180) / Math.PI;
		const pitch = (Math.atan2(R[5], R[8]) * 180) / Math.PI;

		if (!st.shape) {
			if (Math.abs(yaw) > 9 || Math.abs(pitch) > 12 || st.stable < 3) return setHint(T.front, T.frontSub);
			const inv = procrustes(L, head.B, head.ok, 468);
			st.shape = new Float32Array(468 * 3);
			st.shapeAcc = new Float32Array(468 * 3);
			st.shapeW = new Float32Array(468).fill(1);
			for (const i of Array(468).keys()) apply(inv, L, i, st.shape, i);
			st.shapeAcc.set(st.shape);
			st.fitW = new Float64Array(468).fill(1);
			warpHead(head, st.warp, st.shape, P);
			vertexNormals(head, P, N);
			view.setGeometry(P, N);
			st.buckets.add('0,0');
			return null;
		}

		// landmarks that face the camera count more, both for the pose and for the shape
		const wv = new Float64Array(468);
		for (const i of Array(468).keys()) {
			const f = Math.max(0, head.BN[i * 3] * viewDir[0] + head.BN[i * 3 + 1] * viewDir[1] + head.BN[i * 3 + 2] * viewDir[2]);
			wv[i] = f * f + 1e-3;
		}
		st.fitW = wv;

		// How well the fitted head matches the landmarks of this frame. Right after a fast move the
		// tracker lags behind the picture, painting then would put the picture in the wrong place.
		const fit = { sum: 0, w: 0 };
		const tmpFit = new Float32Array(3);
		for (const i of Array(468).keys()) {
			apply(pose, st.shape, i, tmpFit, 0);
			fit.sum += wv[i] * ((tmpFit[0] - L[i * 3]) ** 2 + (tmpFit[1] - L[i * 3 + 1]) ** 2);
			fit.w += wv[i];
		}
		st.resid = Math.sqrt(fit.sum / fit.w) / pose.s;
		st.residLog.push([Math.round(yaw), +(st.resid * 1000).toFixed(2), st.stable]);
		if (st.residLog.length > 200) st.residLog.shift();
		if (st.resid > MAX_FIT_ERROR) st.stable = 0;

		if (st.stable < 3 || now - st.lastPaint < 110) {
			if (st.fast) setHint(T.slow, '');
			return null;
		}
		st.lastPaint = now;
		const bucket = `${Math.round(yaw / 12)},${Math.round(pitch / 12)}`;
		if (!st.buckets.has(bucket)) {
			// A new direction first improves the head shape. The next frame is fitted to it and painted.
			st.buckets.add(bucket);
			updateShape(L, wv);
			return null;
		}
		const result = st.segm.segmentForVideo(video, now);
		const mask = result.categoryMask;
		view.paint(video, w, h, mask.getAsUint8Array(), mask.width, mask.height, pose, viewDir);
		mask.close();
		st.paints += 1;
		const tmp = new Float32Array(3);
		for (const i of Array(head.nv).keys()) {
			if (st.seen[i]) continue;
			const f = N[i * 3] * viewDir[0] + N[i * 3 + 1] * viewDir[1] + N[i * 3 + 2] * viewDir[2];
			if (f < 0.42) continue;
			apply(pose, P, i, tmp, 0);
			if (tmp[0] > 0.02 * w && tmp[0] < 0.98 * w && -tmp[1] > 0.02 * h && -tmp[1] < 0.98 * h) st.seen[i] = 1;
		}
		hintFromMissing();
		setProgress();
		return null;
	};

	const frame = () => {
		const stamp = st.mode === 'scan' && st.source ? st.source.stamp() : -1;
		if (stamp >= 0 && stamp !== st.videoTime) {
			const video = st.source.grab();
			st.videoTime = stamp;
			const now = performance.now();
			const res = st.face.detectForVideo(video, now);
			if (res.faceLandmarks && res.faceLandmarks.length > 0) onFace(video, res.faceLandmarks[0], now);
			else {
				st.lastL = null;
				st.stable = 0;
				setHint(T.noFace, T.noFaceSub);
			}
		}
		if (st.mode === 'done') view.draw(rotYX(st.drag.yaw, st.drag.pitch), center, false);
		else view.draw(st.rot, center, true);
		requestAnimationFrame(frame);
	};

	const canvas = $('head');
	const ptr = { on: false, x: 0, y: 0 };
	canvas.addEventListener('pointerdown', e => {
		ptr.on = true;
		ptr.x = e.clientX;
		ptr.y = e.clientY;
		canvas.setPointerCapture(e.pointerId);
	});
	canvas.addEventListener('pointermove', e => {
		if (!ptr.on || st.mode !== 'done') return;
		st.drag.yaw += (e.clientX - ptr.x) * 0.008;
		st.drag.pitch = Math.max(-1.2, Math.min(1.2, st.drag.pitch + (e.clientY - ptr.y) * 0.008));
		ptr.x = e.clientX;
		ptr.y = e.clientY;
	});
	['pointerup', 'pointercancel'].forEach(name => canvas.addEventListener(name, () => {
		ptr.on = false;
	}));

	$('start').addEventListener('click', start);
	$('show').addEventListener('click', () => showSaved(saved));
	$('done').addEventListener('click', finish);
	$('again').addEventListener('click', () => {
		st.mode = 'intro';
		$('intro').classList.remove('off');
		$('show').hidden = true;
	});
	requestAnimationFrame(frame);
};

main();
