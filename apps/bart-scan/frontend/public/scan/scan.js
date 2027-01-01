// Bart Scan, photo based head scan in the browser.
// A clean generic head (ICT-FaceKit, MIT License) is shown empty. MediaPipe
// finds the face in the camera picture, the head is fitted to it and every
// part of the head that the camera sees well is painted with the picture.
// Nothing leaves the device: the result is stored in IndexedDB only.

// The engine (MediaPipe) is part of the app, nothing is fetched from a third party.
// In the browser the page loads the files from its own folder. Inside the app the
// page has no folder, so the app hands the same files over in pieces.
// Change it whenever one of the files changes, the app keeps a copy of them under this name.
const ENGINE_VERSION = '1.5.0-1';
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
		start: 'Scan mit besten Bildern',
		startFaces: 'Scan Fläche für Fläche',
		facesSub: 'Orange fehlt noch, Grün ist gut erfasst',
		share: 'Teilen',
		sharing: 'Wird vorbereitet',
		shareFailed: 'Teilen hat nicht geklappt',
		eyeColour: 'Augenfarbe',
		eyeScan: 'aus dem Scan',
		eyeBlue: 'blau',
		eyeGreen: 'grün',
		eyeGrey: 'grau',
		eyeBrown: 'braun',
		show: 'Letzten Scan ansehen',
		loading: 'Erkennung wird geladen',
		noCamera: 'Kamera nicht verfügbar',
		noEngine: 'Die Erkennung konnte nicht geladen werden',
		noFace: 'Gesicht nicht erkannt',
		noFaceSub: 'Halte das Handy auf Armlänge vor dein Gesicht',
		front: 'Schau gerade in die Kamera',
		frontSub: 'Kurz still halten',
		portrait: 'Schau oben in die Kamera und lächle leicht',
		portraitSub: 'Augen offen halten, es entstehen mehrere Bilder',
		right: 'Kopf langsam nach rechts drehen',
		left: 'Kopf langsam nach links drehen',
		up: 'Kinn anheben',
		neckSub: 'Der Hals fehlt noch',
		almost: 'Fast fertig, noch die grauen Stellen zeigen',
		complete: 'Alles erfasst',
		turnSub: 'Graue Stellen fehlen noch',
		slow: 'Etwas langsamer bewegen',
		filled: 'gefüllt',
		finishing: 'Kopf wird zusammengesetzt',
		cameraBig: 'Kamera groß',
		headBig: '3D Kopf groß',
		done: 'Fertig',
		again: 'Neu scannen',
		saved: 'Dein Kopf',
		savedSub: 'Zum Drehen ziehen, mit zwei Fingern größer. Gespeichert nur auf diesem Gerät.',
		beardSub: 'Rot wird rasiert. Punkte ziehen, um die Linie zu ändern.',
		beardPoint: 'Punkt der Bartlinie',
		looks: { off: 'Ohne Linie', classic: 'Klassisch', high: 'Hohe Wange', low: 'Tiefe Wange', tight: 'Knapp am Kinn', long: 'Tiefer Hals', custom: 'Eigene Linie' },
	},
	en: {
		title: 'Scan your head',
		introA: 'You will see an empty 3D head. Turn your head slowly and it fills live with your picture.',
		introB: 'Please take off your glasses and use even light.',
		introC: 'Everything runs on this device. The pictures are not sent anywhere.',
		start: 'Scan with the best pictures',
		startFaces: 'Scan face by face of the grid',
		facesSub: 'Orange is missing, green is captured well',
		share: 'Share',
		sharing: 'Preparing',
		shareFailed: 'Sharing did not work',
		eyeColour: 'Eye colour',
		eyeScan: 'from the scan',
		eyeBlue: 'blue',
		eyeGreen: 'green',
		eyeGrey: 'grey',
		eyeBrown: 'brown',
		show: 'Show last scan',
		loading: 'Loading detection',
		noCamera: 'Camera not available',
		noEngine: 'The detection could not be loaded',
		noFace: 'No face found',
		noFaceSub: 'Hold the phone at arm length in front of your face',
		front: 'Look straight into the camera',
		frontSub: 'Hold still for a moment',
		portrait: 'Look into the camera at the top and smile a little',
		portraitSub: 'Keep your eyes open, several pictures are taken',
		right: 'Slowly turn your head to the right',
		left: 'Slowly turn your head to the left',
		up: 'Lift your chin',
		neckSub: 'The neck is still missing',
		almost: 'Almost done, show the grey parts',
		complete: 'Everything captured',
		turnSub: 'Grey parts are still missing',
		slow: 'Move a little slower',
		filled: 'filled',
		finishing: 'Putting your head together',
		cameraBig: 'Large camera',
		headBig: 'Large 3D head',
		done: 'Done',
		again: 'Scan again',
		saved: 'Your head',
		savedSub: 'Drag to rotate, two fingers to zoom. Stored on this device only.',
		beardSub: 'Red gets shaved. Drag the points to change the line.',
		beardPoint: 'Point of the beard line',
		looks: { off: 'No line', classic: 'Classic', high: 'High cheek', low: 'Low cheek', tight: 'Tight at the chin', long: 'Low neck', custom: 'Custom' },
	},
};
const T = TEXTS[(navigator.language || 'de').startsWith('de') ? 'de' : 'en'];
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

const ATLAS_W = 2560;
const ATLAS_H = 1024;
// Half the height of the view in head units (about metres).
const VIEW_SIZE = 0.165;
const DEPTH = 512;
const NEAR = 6;
// Camera pictures kept for the texture: at most one per viewing direction (degrees per step).
const VIEW_STEP = 10;
const MAX_KEYFRAMES = 30;
// Views that refine the head shape. Later ones only add texture.
const MAX_SHAPE_VIEWS = 10;
const SHAPE_ROUNDS = 5;
// Weight of the generic head compared with one picture.
const PRIOR = 0.5;
// The first step takes many frontal pictures and keeps the one with the best eyes and mouth.
const PORTRAIT_PICTURES = 24;
const PORTRAIT_MAX_MS = 7000;
const PORTRAIT_GOOD = 0.72;
// Landmarks around both eyes, for sharpness and reflections.
const EYES = [[33, 133, 159, 145], [263, 362, 386, 374]];
// All landmarks on the edges of the lids, the opening of the model has to fit them exactly.
const LIDS = [7, 163, 144, 145, 153, 154, 155, 157, 158, 159, 160, 161, 246, 249, 390, 373, 374, 380, 381, 382, 384, 385, 386, 387, 388, 398, 466, 173, 33, 133, 263, 362];
// Edges of the upper and of the lower lids, both eyes.
const LASH_LINES = [
	[[33, 246, 161, 160, 159, 158, 157, 173, 133], [263, 466, 388, 387, 386, 385, 384, 398, 362]],
	[[33, 7, 163, 144, 145, 153, 154, 155, 133], [263, 249, 390, 373, 374, 380, 381, 382, 362]],
];
// Upper and lower edge of the left and the right eye.
const LID_EDGES = [[386, 374], [159, 145]];
// Eyeballs of the generic head: middle of the left one and radius.
const BALL = [0.0309, 0.0361, 0.0784];
const BALL_RADIUS = 0.015;
const EYE_COLOURS = { eyeScan: null, eyeBlue: [0.27, 0.36, 0.45], eyeGreen: [0.31, 0.35, 0.24], eyeGrey: [0.35, 0.37, 0.38], eyeBrown: [0.27, 0.17, 0.10] };
const MAX_MOVE = Number(params.get('move') || 0.0035);
// Largest mean distance (head units, about metres) between fitted head and landmarks for a frame to be used.
const MAX_FIT_ERROR = 0.006;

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

// ---------- app bridge ----------

// Messages to the host: the WebView in the app, the surrounding page in the browser.
const post = message => {
	const text = JSON.stringify(message);
	if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
	else if (window.parent !== window) window.parent.postMessage(text, location.origin);
};
const inApp = () => Boolean(window.ReactNativeWebView);

const toBytes = text => {
	if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
	const bin = atob(text);
	const bytes = new Uint8Array(bin.length);
	for (const i of bytes.keys()) bytes[i] = bin.charCodeAt(i);
	return bytes;
};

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

// One promise per engine file, so the face detection can start before the larger files are there.
// The app has to hand the files over once. After that they come from the storage of the WebView.
const loadEngineFiles = onProgress => {
	const keys = Object.keys(ENGINE_FILES);
	const blobOf = (key, parts) => new Blob(parts, { type: ENGINE_FILES[key].type });
	if (!inApp()) {
		return Object.fromEntries(keys.map(key => [key, (async () => {
			const res = await fetch(`engine/${ENGINE_FILES[key].name}`);
			if (!res.ok) throw new Error(`${ENGINE_FILES[key].name}: ${res.status}`);
			const buffer = await res.arrayBuffer();
			onProgress(key);
			return blobOf(key, [buffer]);
		})()]));
	}
	incoming.files = {};
	const handedOver = Object.fromEntries(keys.map(key => [key, new Promise((resolve, reject) => {
		incoming.waiting[key] = { resolve, reject };
	})]));
	const cached = Object.fromEntries(keys.map(key => [key, dbGet(`engine/${ENGINE_VERSION}/${key}`).catch(() => null)]));
	const asked = Promise.all(keys.map(key => cached[key])).then(found => {
		const missing = keys.filter((_, i) => !found[i]);
		if (missing.length > 0) post({ type: 'need-engine', keys: missing });
	});
	return Object.fromEntries(keys.map(key => [key, (async () => {
		const buffer = await cached[key];
		if (buffer) {
			onProgress(key);
			return blobOf(key, [buffer]);
		}
		await asked;
		const blob = await handedOver[key];
		delete incoming.files[key];
		onProgress(key);
		blob.arrayBuffer().then(data => dbPut(`engine/${ENGINE_VERSION}/${key}`, data)).catch(() => null);
		return blob;
	})()]));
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

// Camera with perspective. At arm length ears and jaw are clearly farther away than the nose and look
// smaller, without this they end up too far to the front on the head.
// The focal length is a typical value of front cameras, the result hardly depends on it.
const FOCAL = 0.72;

// Picture position (x, y upwards, in pixels) and depth of a point of the head.
const project = (pose, p, i, out) => {
	const x = p[i * 3];
	const y = p[i * 3 + 1];
	const z = p[i * 3 + 2];
	const { R, T, f, cx, cy } = pose;
	const d = -(R[6] * x + R[7] * y + R[8] * z + T[2]);
	out[0] = cx + (f * (R[0] * x + R[1] * y + R[2] * z + T[0])) / d;
	out[1] = cy + (f * (R[3] * x + R[4] * y + R[5] * z + T[1])) / d;
	out[2] = -d;
};

const solve = (A, b, n) => {
	for (const c of Array(n).keys()) {
		const piv = Array.from({ length: n - c }, (_, k) => c + k).reduce((m, r) => (Math.abs(A[r][c]) > Math.abs(A[m][c]) ? r : m), c);
		[A[c], A[piv]] = [A[piv], A[c]];
		[b[c], b[piv]] = [b[piv], b[c]];
		for (const r of Array(n).keys()) {
			if (r === c) continue;
			const k = A[r][c] / (A[c][c] || 1e-12);
			if (k === 0) continue;
			for (const j of Array(n).keys()) A[r][j] -= k * A[c][j];
			b[r] -= k * b[c];
		}
	}
	return b.map((v, i) => v / (A[i][i] || 1e-12));
};

const mul = (A, B) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]));

const withCamera = pose => {
	const { R, T } = pose;
	pose.s = -pose.f / T[2];
	pose.cam = [0, 1, 2].map(k => -(R[k] * T[0] + R[3 + k] * T[1] + R[6 + k] * T[2]));
	const l = Math.hypot(...pose.cam);
	pose.dir = pose.cam.map(v => v / l);
	return pose;
};

// Position of the head in front of the camera from its landmarks in the picture.
const findPose = (X, L, w, width, height, start) => {
	const f = FOCAL * Math.max(width, height);
	const cx = width / 2;
	const cy = -height / 2;
	const first = () => {
		const weak = procrustes(X, L, w, 468);
		return { R: weak.R, T: [(weak.t[0] - cx) / weak.s, (weak.t[1] - cy) / weak.s, -f / weak.s] };
	};
	const pose = { ...(start ? { R: start.R, T: start.T } : first()), f, cx, cy };
	const scale = 1 / f;
	for (const _round of Array(start ? 4 : 7).keys()) {
		const H = Array.from({ length: 6 }, () => new Array(6).fill(0));
		const g = new Array(6).fill(0);
		const { R, T } = pose;
		for (const i of Array(468).keys()) {
			if (w[i] < 1e-5) continue;
			const x = X[i * 3];
			const y = X[i * 3 + 1];
			const z = X[i * 3 + 2];
			const qx = R[0] * x + R[1] * y + R[2] * z;
			const qy = R[3] * x + R[4] * y + R[5] * z;
			const qz = R[6] * x + R[7] * y + R[8] * z;
			const d = -(qz + T[2]);
			const u = (qx + T[0]) / d;
			const v = (qy + T[1]) / d;
			const ru = u - (L[i * 3] - cx) * scale;
			const rv = v - (L[i * 3 + 1] - cy) * scale;
			// derivative of u by the point is (1, 0, u) / d, of v (0, 1, v) / d
			const Ju = [(qy * u) / d, (qz - qx * u) / d, -qy / d, 1 / d, 0, u / d];
			const Jv = [(qy * v - qz) / d, (-qx * v) / d, qx / d, 0, 1 / d, v / d];
			for (const a of SIX) {
				g[a] -= w[i] * (Ju[a] * ru + Jv[a] * rv);
				for (const b of SIX) H[a][b] += w[i] * (Ju[a] * Ju[b] + Jv[a] * Jv[b]);
			}
		}
		for (const a of SIX) H[a][a] *= 1 + 1e-6;
		const step = solve(H, g, 6);
		const angle = Math.hypot(step[0], step[1], step[2]);
		if (angle > 1e-9) {
			const [ax, ay, az] = [step[0] / angle, step[1] / angle, step[2] / angle];
			const c = Math.cos(angle);
			const n = Math.sin(angle);
			const k = 1 - c;
			pose.R = mul([c + ax * ax * k, ax * ay * k - az * n, ax * az * k + ay * n, ay * ax * k + az * n, c + ay * ay * k, ay * az * k - ax * n, az * ax * k - ay * n, az * ay * k + ax * n, c + az * az * k], R);
		}
		pose.T = [T[0] + step[3], T[1] + step[4], T[2] + step[5]];
	}
	return withCamera(pose);
};
const SIX = [0, 1, 2, 3, 4, 5];

// How directly the camera looks at a point, 1 is straight on.
const facing = (cam, P, N, i) => {
	const x = cam[0] - P[i * 3];
	const y = cam[1] - P[i * 3 + 1];
	const z = cam[2] - P[i * 3 + 2];
	return (N[i * 3] * x + N[i * 3 + 1] * y + N[i * 3 + 2] * z) / Math.hypot(x, y, z);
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
	// Points of the left (x > 0) and the right eyeball.
	const eyeVertices = [...new Set(Array.from(rv.keys()).filter(r => uv[r * 2] > 0.8).map(r => rv[r]))];
	const balls = [1, -1].map(side => eyeVertices.filter(v => Math.sign(V[v * 3]) === side));
	// Dark line of the lashes: strong along the upper lids, light along the lower ones.
	const lineDistance = (v, line) => line.slice(1).reduce((best, l, i) => {
		const a = line[i] * 3;
		const b = l * 3;
		const e = [0, 1, 2].map(d => B[b + d] - B[a + d]);
		const w = [0, 1, 2].map(d => V[v * 3 + d] - B[a + d]);
		const t = Math.max(0, Math.min(1, (e[0] * w[0] + e[1] * w[1] + e[2] * w[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2)));
		return Math.min(best, Math.hypot(...[0, 1, 2].map(d => w[d] - t * e[d])));
	}, 1);
	const lash = Float32Array.from(Array(raw.nv).keys(), v => {
		if (V[v * 3 + 2] < 0.06 || Math.abs(V[v * 3 + 1] - B[33 * 3 + 1]) > 0.03) return 0;
		const [upper, lower] = LASH_LINES.map(pair => Math.min(...pair.map(line => lineDistance(v, line))));
		// fades out towards the nose, there are no lashes
		const taper = Math.max(0, Math.min(1, (Math.abs(V[v * 3]) - 0.0195) / 0.006));
		return taper * Math.max(0.85 * Math.exp(-((upper / 0.0017) ** 2)), 0.4 * Math.exp(-((lower / 0.0013) ** 2)));
	});
	return { nv: raw.nv, nr: raw.nr, nt: raw.nt, V, rv, uv, F, B, BN, ok, balls, lash };
};

// Thin plate spline warp of the generic head towards the personal landmarks.
// The control points never change, so everything expensive is done once.
const buildWarp = head => {
	const SC = 10;
	const ctrl = Array.from(head.ok.keys()).filter(i => head.ok[i] > 0).filter((i, k) => k % 3 === 0 || LIDS.includes(i));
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
	const basis = new Float32Array(head.nv * m);
	// the closest landmarks of every vertex, to carry small landmark corrections over to the surface
	const nearIdx = new Uint16Array(head.nv * NEAR);
	const nearW = new Float32Array(head.nv * NEAR);
	for (const v of Array(head.nv).keys()) {
		const x = head.V[v * 3];
		const y = head.V[v * 3 + 1];
		const z = head.V[v * 3 + 2];
		const close = Array(NEAR).fill(null).map(() => [1e9, 0]);
		for (const i of valid) {
			const dx = x - head.B[i * 3];
			const dy = y - head.B[i * 3 + 1];
			const dz = z - head.B[i * 3 + 2];
			const d2 = dx * dx + dy * dy + dz * dz;
			if (d2 < close[NEAR - 1][0]) {
				close[NEAR - 1] = [d2, i];
				close.sort((a, b) => a[0] - b[0]);
			}
		}
		const far = Math.max(Math.sqrt(close[0][0]) - 0.02, 0) / 0.04;
		fade[v] = Math.exp(-far * far);
		if (fade[v] < 0.003) {
			fade[v] = 0;
			continue;
		}
		const sum = close.reduce((acc, [d2]) => acc + 1 / (d2 + 2e-5), 0);
		close.forEach(([d2, i], k) => {
			nearIdx[v * NEAR + k] = i;
			nearW[v * NEAR + k] = (fade[v] / (d2 + 2e-5)) / sum;
		});
		for (const k of Array(nc).keys()) {
			const dx = x * SC - C[k * 3];
			const dy = y * SC - C[k * 3 + 1];
			const dz = z * SC - C[k * 3 + 2];
			basis[v * m + k] = phi(dx * dx + dy * dy + dz * dz) * fade[v];
		}
		basis[v * m + nc] = fade[v];
		basis[v * m + nc + 1] = x * SC * fade[v];
		basis[v * m + nc + 2] = y * SC * fade[v];
		basis[v * m + nc + 3] = z * SC * fade[v];
	}
	const inverse = new Float64Array(m * nc);
	for (const i of Array(m).keys()) for (const j of Array(nc).keys()) inverse[i * nc + j] = A[i][m + j];
	const eyeballs = [1, -1].map((side, k) => {
		const lids = EYES.find(l => Math.sign(head.B[l[0] * 3]) === side);
		return { lids: [...lids, ...(side < 0 ? [158, 160, 144, 153] : [385, 387, 373, 380])], ball: head.balls[k] };
	});
	return { ctrl, nc, m, inverse, basis, fade, nearIdx, nearW, eyeballs };
};

const warpHead = (head, warp, shape, out) => {
	const { ctrl, nc, m, inverse, basis, fade } = warp;
	const coef = new Float64Array(m * 3);
	for (const i of Array(m).keys()) {
		ctrl.forEach((l, k) => {
			for (const d of [0, 1, 2]) coef[i * 3 + d] += inverse[i * nc + k] * (shape[l * 3 + d] - head.B[l * 3 + d]);
		});
	}
	for (const v of Array(head.nv).keys()) {
		const acc = [0, 0, 0];
		if (fade[v] > 0) {
			const base = v * m;
			for (const k of Array(m).keys()) {
				const w = basis[base + k];
				acc[0] += w * coef[k * 3];
				acc[1] += w * coef[k * 3 + 1];
				acc[2] += w * coef[k * 3 + 2];
			}
		}
		out[v * 3] = head.V[v * 3] + acc[0];
		out[v * 3 + 1] = head.V[v * 3 + 1] + acc[1];
		out[v * 3 + 2] = head.V[v * 3 + 2] + acc[2];
	}
	// Eyeballs keep their round shape and only move along with the lids, slightly behind them.
	for (const { ball, lids } of warp.eyeballs) {
		const move = [0, 1, 2].map(d => lids.reduce((sum, l) => sum + shape[l * 3 + d] - head.B[l * 3 + d], 0) / lids.length - (d === 2 ? 0.0016 : 0));
		for (const v of ball) for (const d of [0, 1, 2]) out[v * 3 + d] = head.V[v * 3 + d] + move[d];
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
	const back = Math.min(B[234 * 3 + 2], B[454 * 3 + 2]);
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

// ---------- beard line ----------

// The lines live on the generic head, so they sit at the same place on every face. A point is given by two
// angles as seen from the middle of the mouth: around the head (0 front, 90 side) and up or down.
const BEARD_MIDDLE = [0, -0.045, 0.015];
const DEG = 180 / Math.PI;
const beardAngles = p => {
	const [x, y, z] = [p[0], p[1] - BEARD_MIDDLE[1], p[2] - BEARD_MIDDLE[2]];
	return [Math.atan2(Math.abs(x), z) * DEG, Math.atan2(y, Math.hypot(x, z)) * DEG];
};
// Upper edge of the moustache, follows the nose and is not for dragging.
const MOUSTACHE = [[0, 17], [11, 18]];
// cheek: near the mouth, middle, ear. neck: throat, side, below the ear.
const CLASSIC = { cheek: [[24, 13], [50, 19], [80, 33]], neck: [[0, -47], [48, -35], [86, -10]] };
const shifted = (cheek, neck) => ({
	cheek: CLASSIC.cheek.map(([a, b], i) => [a, b + cheek[i]]),
	neck: CLASSIC.neck.map(([a, b], i) => [a, b + neck[i]]),
});
const LOOKS = {
	classic: CLASSIC,
	high: shifted([4, 6, 4], [0, 0, 0]),
	low: shifted([-4, -9, -9], [0, 0, 0]),
	tight: shifted([0, 0, 0], [15, 10, 5]),
	long: shifted([0, 0, 0], [-12, -11, -8]),
};
const CURVE_STEP = 2;
const CURVE_POINTS = 50;
// Smooth curve through the points that never swings past them, sampled every 2 degrees.
const sampleCurve = points => {
	const d = points.slice(1).map((q, i) => (q[1] - points[i][1]) / (q[0] - points[i][0]));
	const slope = points.map((_, i) => {
		if (i === 0) return points[0][0] === 0 ? 0 : d[0];
		if (i === points.length - 1) return d[i - 1];
		return d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
	});
	return Float32Array.from(Array(CURVE_POINTS).keys(), k => {
		const x = k * CURVE_STEP;
		const i = Math.max(0, Math.min(points.length - 2, points.findIndex(q => q[0] > x) === -1 ? points.length - 2 : points.findIndex(q => q[0] > x) - 1));
		const [x0, y0] = points[i];
		const [x1, y1] = points[i + 1];
		const h = x1 - x0;
		const t = Math.max(0, Math.min(1, (x - x0) / h));
		return y0 * (2 * t ** 3 - 3 * t ** 2 + 1) + h * slope[i] * (t ** 3 - 2 * t ** 2 + t) + y1 * (3 * t ** 2 - 2 * t ** 3) + h * slope[i + 1] * (t ** 3 - t ** 2);
	});
};
const beardCurves = beard => ({
	cheek: sampleCurve([...MOUSTACHE, ...beard.cheek]),
	neck: sampleCurve(beard.neck),
	ends: [beard.cheek[0][0], beard.cheek[2][0], beard.neck[2][0]],
});

// ---------- WebGL ----------

const POSE_GLSL = `
uniform mat3 uR; uniform vec3 uT; uniform vec3 uF; uniform vec2 uImg;
// x, y upwards in pixels, z distance from the middle of the head towards the camera
vec3 toImage(vec3 p) { vec3 q = p * uR + uT; return vec3(uF.yz + uF.x * q.xy / -q.z, q.z - uT.z); }
`;

// Drawn eyes. A camera picture of an eye always shows one fixed look and the reflections of the phone.
const EYE_GLSL = `
uniform vec3 uBall[2]; uniform vec3 uGaze[2]; uniform vec2 uLid[2]; uniform vec3 uIris; uniform vec3 uTint[2]; uniform vec3 uEyeCam;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float ring(float a, float n, float seed) { float x = a * n; float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(hash(mod(i, n) + seed), hash(mod(i + 1.0, n) + seed), f); }
vec3 drawEye(vec3 pos) {
  int k = pos.x > 0.0 ? 0 : 1; float nose = pos.x > 0.0 ? -1.0 : 1.0;
  vec3 d = normalize(pos - uBall[k]); vec3 g = uGaze[k];
  vec3 up = normalize(vec3(0.0, 1.0, 0.0) - g * g.y); vec3 side = cross(up, g);
  float r = acos(clamp(dot(d, g), -1.0, 1.0)) / 0.335;
  float a = atan(dot(d, up), dot(d, side)) / 6.28318 + 0.5;
  // quiet structure, strong rays look artificial
  float n = ring(a, 61.0, 3.0) * 0.5 + ring(a, 23.0, 40.0) * 0.3 + ring(a, 127.0, 90.0) * 0.2;
  vec3 iris = uIris * (0.80 + 0.34 * n);
  iris = mix(iris, uIris * vec3(1.06, 0.98, 0.84), (1.0 - smoothstep(0.45, 0.75, r)) * 0.5);
  iris *= 1.0 - 0.6 * smoothstep(0.66, 1.02, r);
  iris = mix(vec3(0.03, 0.028, 0.03), iris, smoothstep(0.34, 0.47, r));
  // the white of an eye is a dull, warm grey and gets darker and redder towards the corners
  float corner = smoothstep(1.1, 2.4, r);
  vec3 white = mix(vec3(0.70, 0.665, 0.635), vec3(0.52, 0.40, 0.37), corner);
  white = mix(white, vec3(0.62, 0.36, 0.33), smoothstep(0.60, 0.82, d.x * nose) * 0.8);
  vec3 c = mix(iris, white, smoothstep(0.88, 1.12, r));
  // lashes and lids keep the light away, most of all at the top
  float open = max(uLid[k].x - uLid[k].y, 0.05);
  float top = (uLid[k].x - d.y) / open; float low = (d.y - uLid[k].y) / open;
  float bend = pow(abs(d.x) / 0.85, 2.0) * 0.35;
  c *= mix(0.16, 1.0, smoothstep(-0.02, 0.42, top - bend)) * mix(0.55, 1.0, smoothstep(-0.05, 0.22, low - bend));
  c *= 0.62 + 0.38 * max(dot(d, uEyeCam), 0.0);
  c *= uTint[k];
  vec3 h = normalize(uEyeCam + normalize(uEyeCam + vec3(-0.20, 0.17, 0.0)));
  float s = dot(normalize(d + g * 0.3 * (1.0 - smoothstep(0.6, 1.15, r))), h);
  return c + uTint[k] * (0.5 * smoothstep(0.9974, 0.9989, s) + 0.035 * smoothstep(0.95, 1.0, s));
}
`;

// Line and shaving zones on the head. Both zones fade out away from the line, hair only grows near it.
const BEARD_GLSL = `
uniform float uCheek[${CURVE_POINTS}]; uniform float uNeck[${CURVE_POINTS}]; uniform vec3 uEnds; uniform float uBeard; uniform float uPixel;
float onCurve(float c[${CURVE_POINTS}], float a) { float x = clamp(a / ${CURVE_STEP}.0, 0.0, ${CURVE_POINTS - 2}.99); int i = int(x); return mix(c[i], c[i + 1], x - float(i)); }
vec3 drawBeard(vec3 rgb, vec3 p) {
  vec3 q = p - vec3(${BEARD_MIDDLE.map(v => v.toFixed(4)).join(', ')});
  float a = degrees(atan(abs(q.x), q.z)); float b = degrees(atan(q.y, length(q.xz)));
  float mm = length(q) * 17.45;
  float cheek = (b - onCurve(uCheek, a)) * mm; float neck = (onCurve(uNeck, a) - b) * mm;
  float wc = max(fwidth(cheek), 1e-4); float wn = max(fwidth(neck), 1e-4);
  if (uBeard < 0.5) return rgb;
  float inC = smoothstep(uEnds.x - 2.0, uEnds.x + 3.0, a) * (1.0 - smoothstep(uEnds.y - 1.0, uEnds.y + 0.5, a));
  float inN = 1.0 - smoothstep(uEnds.z - 2.0, uEnds.z + 1.0, a);
  float zone = max(smoothstep(0.0, 0.5, cheek) * (1.0 - smoothstep(12.0, 26.0, cheek)) * inC, smoothstep(0.0, 0.5, neck) * (1.0 - smoothstep(22.0, 42.0, neck)) * inN);
  rgb = mix(rgb, vec3(0.93, 0.22, 0.18), 0.42 * zone);
  float top = (1.0 - smoothstep(uPixel - 0.8, uPixel + 0.8, abs(cheek) / wc)) * (1.0 - smoothstep(uEnds.y - 0.5, uEnds.y + 0.5, a)) * mix(0.35, 1.0, inC);
  float low = (1.0 - smoothstep(uPixel - 0.8, uPixel + 0.8, abs(neck) / wn)) * (1.0 - smoothstep(uEnds.z - 0.5, uEnds.z + 0.5, a));
  return mix(rgb, vec3(0.24, 0.86, 0.59), max(top, low));
}
`;

const SHADERS = {
	depthV: `#version 300 es
in vec3 aPos; ${POSE_GLSL}
void main() { vec3 p = toImage(aPos);
  gl_Position = vec4(2.0 * p.x / uImg.x - 1.0, 1.0 + 2.0 * p.y / uImg.y, clamp(-p.z / 0.25, -1.0, 1.0), 1.0); }`,
	depthF: `#version 300 es
precision highp float; out vec4 o; void main() { o = vec4(1.0); }`,
	// Cuts the person out of the camera picture. Colours are multiplied with the mask, so the
	// smaller mip levels contain skin and hair only, never the room behind.
	cutF: `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uVideo; uniform sampler2D uSeg; uniform vec2 uImg; uniform vec4 uCrop; uniform vec2 uSize; out vec4 o;
float person(vec2 c) { float k = texture(uSeg, c).r * 255.0; return k > 0.5 && k < 5.5 && abs(k - 4.0) > 0.5 ? 1.0 : 0.0; }
void main() {
  vec2 c = (uCrop.xy + gl_FragCoord.xy / uSize * uCrop.zw) / uImg;
  float m = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) m += person(c + vec2(x, y) / 300.0);
  m = smoothstep(0.45, 0.9, m / 25.0);
  o = vec4(texture(uVideo, c).rgb * m, m); }`,
	texV: `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec2 aUv; in vec2 aOff; in float aTake; out vec3 vPos; out vec3 vNrm; out vec2 vOff; out float vTake;
void main() { vTake = aTake; vPos = aPos; vNrm = aNrm; vOff = aOff; gl_Position = vec4(aUv * 2.0 - 1.0, 0.0, 1.0); }`,
	// Pass 1 (uPass 0) finds the best view of every texel. Pass 2 collects two bands:
	// the soft colours as an average over all views and the fine detail of the best view only.
	texF: `#version 300 es
precision highp float; precision highp sampler2D;
in vec3 vPos; in vec3 vNrm; in vec2 vOff; in float vTake; layout(location = 0) out vec4 oLow; layout(location = 1) out vec4 oFine; ${POSE_GLSL}
uniform sampler2D uPhoto; uniform sampler2D uDepth; uniform sampler2D uBest; uniform vec3 uCam; uniform vec4 uCrop;
uniform float uPortrait; uniform vec3 uGain; uniform vec3 uMid; uniform float uLod; uniform int uPass;
void main() {
  vec3 p = toImage(vPos);
  vec3 view = normalize(uCam - vPos);
  vec2 c = vec2(p.x / uImg.x, -p.y / uImg.y);
  float ref = 0.5 - 0.5 * p.z / 0.25;
  float seen = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    vec2 q = vec2(c.x, 1.0 - c.y) + (vec2(x, y) * 2.0 - 1.0) / ${DEPTH}.0;
    seen += 1.0 - smoothstep(0.010, 0.022, ref - texture(uDepth, q).r);
  }
  vec2 k = (vec2(p.x, -p.y) + vOff - uCrop.xy) / uCrop.zw;
  vec2 e = min(k, 1.0 - k);
  float edge = smoothstep(0.0, 0.04, min(e.x, e.y));
  vec4 full = textureLod(uPhoto, k, 0.0);
  float fac = dot(normalize(vNrm), view);
  float ok = seen * 0.25 * edge * smoothstep(0.5, 1.0, full.a) * smoothstep(0.16, 0.45, fac);
  // The choice of the best view follows the rounded head, not every fold of nose and lips.
  // Otherwise small areas would jump between the pictures.
  vec3 round = normalize((vPos - uMid) * vec3(1.0, 0.65, 1.0));
  float raw = ok * clamp(0.8 * max(dot(round, view), 0.0) + 0.2 * fac, 0.02, 1.0);
  float score = raw;
  // Eyes, nose and mouth come from the portrait, in one piece. Other views only fill what it does not show.
  float inner = (1.0 - smoothstep(0.036, 0.056, length((vPos.xy - uMid.xy) * vec2(0.72, 0.8)))) * step(uMid.z, vPos.z);
  float other = uPortrait > 0.5 ? 1.0 : 0.25 * pow(max(normalize(uCam).z, 0.0), 12.0);
  score *= mix(1.0, other, inner);
  // the soft colours change over a wider zone, so no edge shows up around the portrait
  float wide = (1.0 - smoothstep(0.030, 0.085, length((vPos.xy - uMid.xy) * vec2(0.72, 0.8)))) * step(uMid.z, vPos.z);
  float tone = raw * mix(1.0, other, wide);
  if (uPass == 0) { oLow = vec4(score, raw, 0.0, 0.0); oFine = vec4(0.0); return; }
  vec4 soft = textureLod(uPhoto, k, uLod);
  if (ok < 0.004 || soft.a < 0.02) discard;
  vec3 low = soft.rgb / soft.a;
  // Scan face by face: the soft colours follow slowly, the detail is taken over for the chosen faces only.
  if (uPass == 2) { oLow = vec4(low * uGain, clamp(tone * tone * 0.5, 0.0, 0.5)); oFine = vec4(0.0); return; }
  if (uPass == 3) { oLow = vec4((full.rgb / max(full.a, 0.2) - low) * uGain, smoothstep(0.0, 1.0, vTake) * smoothstep(0.3, 0.9, ok)); oFine = vec4(0.0); return; }
  float best = texelFetch(uBest, ivec2(gl_FragCoord.xy), 0).r;
  float wl = ok * tone * tone * tone + 1e-4;
  float wf = ok * smoothstep(0.5, 1.0, pow(min(score / max(best, 1e-3), 1.0), 30.0)) + 1e-5;
  oLow = vec4(low * uGain * wl, wl);
  oFine = vec4((full.rgb / max(full.a, 0.2) - low) * uGain * wf, wf);
}`,
	quadV: `#version 300 es
in vec2 aQ; void main() { gl_Position = vec4(aQ, 0.0, 1.0); }`,
	baseV: `#version 300 es
in vec3 aNrm; in vec2 aUv; in vec3 aCol; in float aGood; out vec3 vCol; out float vGood;
void main() { float l = 0.5 + 0.5 * dot(normalize(aNrm), normalize(vec3(0.15, 0.5, 0.85)));
  vGood = aGood; vCol = aCol * (0.72 + 0.28 * l) ; gl_Position = vec4(aUv * 2.0 - 1.0, 0.0, 1.0); }`,
	baseF: `#version 300 es
precision highp float; in vec3 vCol; in float vGood; out vec4 o; void main() { o = vec4(vCol, 0.5 + 0.5 * clamp(vGood, 0.0, 1.0)); }`,
	eyeF: `#version 300 es
precision highp float; in vec3 vPos; in vec3 vNrm; in vec2 vOff; in float vTake; out vec4 o; ${EYE_GLSL}
void main() { o = vec4(drawEye(vPos), 1.0); }`,
	// Puts both bands together and grows the borders of the texture patches a little.
	mixF: `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D uLow; uniform sampler2D uFine; uniform sampler2D uBase; uniform sampler2D uBest; uniform bool uFill; uniform bool uFaces; out vec4 o;
vec4 at(ivec2 q) { vec4 l = texelFetch(uLow, q, 0); if (l.a < 1e-4) return vec4(0.0);
  vec4 f = texelFetch(uFine, q, 0); float a = uFaces ? smoothstep(0.05, 0.6, f.a) : smoothstep(0.0, 0.03, l.a);
  if (a <= 0.0) return vec4(0.0);
  return vec4(clamp(l.rgb / l.a + (f.a > 1e-6 ? f.rgb / f.a : vec3(0.0)), 0.0, 1.0) * a, a); }
vec4 base(ivec2 q) { for (int r = 0; r <= 3; r++) for (int y = -r; y <= r; y++) for (int x = -r; x <= r; x++) { vec4 b = texelFetch(uBase, q + ivec2(x, y), 0); if (b.a > 0.0) return b; } return vec4(0.0); }
void main() { ivec2 q = ivec2(gl_FragCoord.xy); vec4 c = at(q);
  if (c.a <= 0.0) { vec4 s = vec4(0.0); float n = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec4 t = at(q + ivec2(x, y)); if (t.a > 0.0) { s += t; n += 1.0; } }
    c = n > 0.0 ? s / n : vec4(0.0); }
  if (uFill) { vec4 b = base(q);
    float k = uFaces ? smoothstep(0.0, 1.0, b.a * 2.0 - 1.0) * smoothstep(0.0, 0.5, c.a) : smoothstep(0.2, 0.48, texelFetch(uBest, q, 0).g);
    vec3 f = c.a > 0.0 ? c.rgb / c.a : vec3(0.0); o = b.a > 0.0 ? vec4(mix(b.rgb, f, k), 1.0) : c; return; }
  o = c; }`,
	camF: `#version 300 es
precision highp float; uniform sampler2D uVideo; uniform vec4 uRect; out vec4 o;
void main() { vec2 c = (gl_FragCoord.xy - uRect.xy) / uRect.zw; o = vec4(texture(uVideo, vec2(1.0 - c.x, 1.0 - c.y)).rgb, 1.0); }`,
	// The head exactly where the scan believes it is in the camera picture, mirrored like the picture.
	netV: `#version 300 es
in vec3 aPos; in vec3 aNrm; in float aGood; out float vFace; out float vGood; ${POSE_GLSL} uniform vec3 uCam; uniform float uPush; uniform float uCut;
void main() { vGood = aGood; vec3 p = toImage(aPos); vFace = dot(aNrm, normalize(uCam - aPos));
  gl_Position = vec4(1.0 - 2.0 * p.x / uImg.x, 1.0 + 2.0 * p.y / uImg.y, clamp(-p.z / 0.25 - uPush, -1.0, 1.0), aPos.y < uCut ? -1.0 : 1.0); }`,
	netF: `#version 300 es
precision highp float; in float vFace; in float vGood; uniform vec4 uCol; uniform bool uFaces; out vec4 o;
void main() { vec3 c = uFaces ? mix(mix(vec3(1.0, 0.45, 0.2), vec3(1.0, 0.85, 0.3), smoothstep(0.1, 0.36, vGood)), vec3(0.24, 0.95, 0.55), smoothstep(0.36, 0.62, vGood)) : uCol.rgb; o = vec4(c, uCol.a * smoothstep(0.05, 0.5, vFace)); }`,
	viewV: `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec2 aUv; uniform mat3 uRot; uniform vec3 uCenter; uniform float uScale; uniform float uAspect; uniform float uMirror;
in float aLash; in vec3 aRef; out vec3 vRef; out float vLash; out vec3 vN; out vec2 vUv; out float vY; out vec3 vPos;
void main() { vRef = aRef; vLash = aLash; vY = aPos.y; vPos = aPos; vec3 p = ((aPos - uCenter) * uRot) * uScale; vec3 n = aNrm * uRot; p.x *= uMirror; n.x *= uMirror;
  vN = n; vUv = aUv; gl_Position = vec4(p.x / uAspect, p.y, -p.z * 0.5, 1.0); }`,
	viewF: `#version 300 es
precision highp float; in vec3 vN; in vec2 vUv; in float vY; in vec3 vPos; in float vLash; in vec3 vRef; uniform sampler2D uTex; uniform float uCut; out vec4 o; ${EYE_GLSL} ${BEARD_GLSL}
void main() { if (vY < uCut) discard; if (vUv.x > 0.8) { o = vec4(drawEye(vPos), 1.0); return; } vec3 n = normalize(vN); float l = 0.35 + 0.65 * max(dot(n, normalize(vec3(0.25, 0.35, 1.0))), 0.0);
  vec3 clay = vec3(0.43, 0.47, 0.54) * l + 0.10 * pow(max(n.z, 0.0), 12.0);
  vec4 t = texture(uTex, vUv); vec3 col = t.a > 0.01 ? t.rgb / t.a : clay;
  o = vec4(mix(clay, col * (0.93 + 0.07 * l), smoothstep(0.25, 0.75, t.a)), 1.0); o.rgb *= mix(vec3(1.0), vec3(0.30, 0.25, 0.23), clamp(vLash, 0.0, 1.0) * step(0.5, t.a)); o.rgb = drawBeard(o.rgb, vRef); }`,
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
		gl.bindAttribLocation(prog, 4, 'aOff');
		gl.bindAttribLocation(prog, 5, 'aCol');
		gl.bindAttribLocation(prog, 7, 'aTake');
		gl.bindAttribLocation(prog, 8, 'aGood');
		gl.bindAttribLocation(prog, 9, 'aLash');
		gl.bindAttribLocation(prog, 10, 'aRef');
		gl.linkProgram(prog);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
		return prog;
	};
	const prog = {
		depth: compile(SHADERS.depthV, SHADERS.depthF),
		cut: compile(SHADERS.quadV, SHADERS.cutF),
		tex: compile(SHADERS.texV, SHADERS.texF),
		mix: compile(SHADERS.quadV, SHADERS.mixF),
		base: compile(SHADERS.baseV, SHADERS.baseF),
		view: compile(SHADERS.viewV, SHADERS.viewF),
		cam: compile(SHADERS.quadV, SHADERS.camF),
		net: compile(SHADERS.netV, SHADERS.netF),
		eye: compile(SHADERS.texV, SHADERS.eyeF),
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
	// Half float targets, needed to add up weighted colours.
	gl.getExtension('EXT_color_buffer_float');
	gl.getExtension('EXT_color_buffer_half_float');
	const best = tex(ATLAS_W, ATLAS_H, gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, gl.NEAREST);
	const bestFbo = fbo(best);
	const low = tex(ATLAS_W, ATLAS_H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST);
	const fine = tex(ATLAS_W, ATLAS_H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST);
	const bandFbo = fbo(low);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, fine, 0);
	gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
	if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('no half float textures');
	const cutFbo = gl.createFramebuffer();
	const lowFbo = fbo(low);
	const fineFbo = fbo(fine);
	const colBuf = gl.createBuffer();
	const takeBuf = gl.createBuffer();
	const takeIdx = gl.createBuffer();
	const netIdx = gl.createBuffer();
	const live = tex(0, 0, 0, 0, 0, gl.LINEAR);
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
	buffer(10, 3, Float32Array.from({ length: head.nr * 3 }, (_, i) => head.V[head.rv[Math.floor(i / 3)] * 3 + (i % 3)]), gl.STATIC_DRAW);
	buffer(9, 1, Float32Array.from(head.rv, v => head.lash[v]), gl.STATIC_DRAW);
	const goodBuf = buffer(8, 1, new Float32Array(head.nr), gl.DYNAMIC_DRAW);
	const idx = gl.createBuffer();
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, head.F, gl.STATIC_DRAW);
	const quadVao = gl.createVertexArray();
	gl.bindVertexArray(quadVao);
	buffer(3, 2, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

	const U = (p, name) => gl.getUniformLocation(p, name);
	const setPose = (p, pose, w, h) => {
		gl.uniform3f(U(p, 'uF'), pose.f, pose.cx, pose.cy);
		gl.uniformMatrix3fv(U(p, 'uR'), false, pose.R);
		gl.uniform3fv(U(p, 'uT'), pose.T);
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
	// The grid: every edge once, without the diagonals of the quads. A diagonal is the longest side of
	// both triangles it belongs to.
	const netCount = (() => {
		const edges = new Map();
		for (const t of Array(head.nt).keys()) {
			const r = [0, 1, 2].map(k => head.F[t * 3 + k]);
			if (head.uv[r[0] * 2] > 0.8) continue;
			const v = r.map(k => head.rv[k]);
			const len = [0, 1, 2].map(k => Math.hypot(...[0, 1, 2].map(d => head.V[v[k] * 3 + d] - head.V[v[(k + 1) % 3] * 3 + d])));
			const longest = len.indexOf(Math.max(...len));
			for (const k of [0, 1, 2]) {
				const [a, b] = [v[k], v[(k + 1) % 3]];
				const key = Math.min(a, b) * 65536 + Math.max(a, b);
				const e = edges.get(key) || { a: r[k], b: r[(k + 1) % 3], n: 0, longest: 0 };
				e.n += 1;
				e.longest += k === longest ? 1 : 0;
				edges.set(key, e);
			}
		}
		const list = [...edges.values()].filter(e => !(e.n === 2 && e.longest === 2)).flatMap(e => [e.a, e.b]);
		gl.bindVertexArray(null);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, netIdx);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(list), gl.STATIC_DRAW);
		return list.length;
	})();
	const setEyes = (p, eyes) => {
		gl.uniform3fv(U(p, 'uBall'), eyes.balls);
		gl.uniform3fv(U(p, 'uGaze'), eyes.gaze);
		gl.uniform2fv(U(p, 'uLid'), eyes.lids);
		gl.uniform3fv(U(p, 'uIris'), eyes.iris);
		gl.uniform3fv(U(p, 'uTint'), eyes.tint);
		gl.uniform3fv(U(p, 'uEyeCam'), eyes.cam);
	};
	const quad = () => {
		gl.bindVertexArray(quadVao);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	};
	const readTexture = () => {
		const px = new Uint8Array(ATLAS_W * ATLAS_H * 4);
		gl.bindFramebuffer(gl.FRAMEBUFFER, shownFbo);
		gl.readPixels(0, 0, ATLAS_W, ATLAS_H, gl.RGBA, gl.UNSIGNED_BYTE, px);
		return px;
	};
	const cutY = head.B[152 * 3 + 1] - 0.064;
	const mid = [0, head.B[1 * 3 + 1], Math.min(head.B[234 * 3 + 2], head.B[454 * 3 + 2]) + 0.025];

	// Draws one picture onto the texture. Pass 0 and 1 belong to compose, 2 and 3 to takeFaces.
	const paintPicture = (kf, number, target, take) => {
		gl.bindFramebuffer(gl.FRAMEBUFFER, depthFbo);
		gl.viewport(0, 0, DEPTH, DEPTH);
		gl.disable(gl.BLEND);
		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LESS);
		gl.clearDepth(1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		gl.useProgram(prog.depth);
		setPose(prog.depth, kf.pose, kf.w, kf.h);
		drawHead();

		gl.bindFramebuffer(gl.FRAMEBUFFER, target);
		gl.viewport(0, 0, ATLAS_W, ATLAS_H);
		gl.disable(gl.DEPTH_TEST);
		gl.enable(gl.BLEND);
		gl.blendEquation(number === 0 ? gl.MAX : gl.FUNC_ADD);
		if (number < 2) gl.blendFunc(gl.ONE, gl.ONE);
		else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.useProgram(prog.tex);
		setPose(prog.tex, kf.pose, kf.w, kf.h);
		gl.uniform3fv(U(prog.tex, 'uCam'), kf.pose.cam);
		gl.uniform4fv(U(prog.tex, 'uCrop'), kf.crop);
		gl.uniform3fv(U(prog.tex, 'uGain'), kf.gain);
		gl.uniform3fv(U(prog.tex, 'uMid'), mid);
		gl.uniform1f(U(prog.tex, 'uLod'), kf.lod);
		gl.uniform1f(U(prog.tex, 'uPortrait'), kf.portrait ? 1 : 0);
		gl.uniform1i(U(prog.tex, 'uPass'), number);
		bind(0, kf.photo, prog.tex, 'uPhoto');
		bind(1, depthTex, prog.tex, 'uDepth');
		bind(2, number === 1 ? best : null, prog.tex, 'uBest');
		gl.bindVertexArray(vao);
		gl.bindBuffer(gl.ARRAY_BUFFER, kf.offsets);
		gl.enableVertexAttribArray(4);
		gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 0, 0);
		if (take) {
			gl.bindBuffer(gl.ARRAY_BUFFER, takeBuf);
			gl.bufferData(gl.ARRAY_BUFFER, take.amount, gl.DYNAMIC_DRAW);
			gl.enableVertexAttribArray(7);
			gl.vertexAttribPointer(7, 1, gl.FLOAT, false, 0, 0);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, takeIdx);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, take.faces, gl.DYNAMIC_DRAW);
			gl.drawElements(gl.TRIANGLES, take.faces.length, gl.UNSIGNED_SHORT, 0);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
			gl.disableVertexAttribArray(7);
		} else drawHead();
		gl.disableVertexAttribArray(4);
		gl.disable(gl.BLEND);
		gl.blendEquation(gl.FUNC_ADD);
	};
	// Puts the bands together into the texture that is shown.
	const mixBands = (fill, faces) => {
		const base = fill ? tex(ATLAS_W, ATLAS_H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST) : null;
		const baseFbo = fill ? fbo(base) : null;
		if (fill) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, baseFbo);
			gl.viewport(0, 0, ATLAS_W, ATLAS_H);
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.useProgram(prog.base);
			gl.bindVertexArray(vao);
			gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
			gl.bufferData(gl.ARRAY_BUFFER, fill, gl.STATIC_DRAW);
			gl.enableVertexAttribArray(5);
			gl.vertexAttribPointer(5, 3, gl.FLOAT, false, 0, 0);
			drawHead();
			gl.disableVertexAttribArray(5);
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, shownFbo);
		gl.viewport(0, 0, ATLAS_W, ATLAS_H);
		gl.useProgram(prog.mix);
		gl.uniform1i(U(prog.mix, 'uFill'), fill ? 1 : 0);
		gl.uniform1i(U(prog.mix, 'uFaces'), faces ? 1 : 0);
		bind(2, base, prog.mix, 'uBase');
		bind(3, best, prog.mix, 'uBest');
		bind(0, low, prog.mix, 'uLow');
		bind(1, fine, prog.mix, 'uFine');
		quad();
		if (fill) {
			gl.deleteFramebuffer(baseFbo);
			gl.deleteTexture(base);
		}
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
			[shownFbo, lowFbo, fineFbo].forEach(target => {
				gl.bindFramebuffer(gl.FRAMEBUFFER, target);
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
			});
		},
		// Keeps the part of a camera picture with the head as a texture, without the background.
		addPhoto: (source, w, h, mask, mw, mh, crop, limit) => {
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, video);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
			gl.bindTexture(gl.TEXTURE_2D, seg);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mw, mh, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
			const scale = Math.min(1, limit / Math.max(crop[2], crop[3]));
			const tw = Math.max(8, Math.round(crop[2] * scale));
			const th = Math.max(8, Math.round(crop[3] * scale));
			const photo = tex(tw, th, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
			gl.bindFramebuffer(gl.FRAMEBUFFER, cutFbo);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, photo, 0);
			gl.viewport(0, 0, tw, th);
			gl.disable(gl.DEPTH_TEST);
			gl.useProgram(prog.cut);
			gl.uniform2f(U(prog.cut, 'uImg'), w, h);
			gl.uniform2f(U(prog.cut, 'uSize'), tw, th);
			gl.uniform4fv(U(prog.cut, 'uCrop'), crop);
			bind(0, video, prog.cut, 'uVideo');
			bind(1, seg, prog.cut, 'uSeg');
			quad();
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, photo);
			gl.generateMipmap(gl.TEXTURE_2D);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
			return { photo, offsets: gl.createBuffer(), lod: Math.max(1, Math.log2(tw / 20)) };
		},
		dropPhoto: kf => {
			gl.deleteTexture(kf.photo);
			gl.deleteBuffer(kf.offsets);
		},
		setOffsets: (kf, data) => {
			gl.bindBuffer(gl.ARRAY_BUFFER, kf.offsets);
			gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
		},
		// Builds the whole texture from all kept pictures. With `fill` the parts no picture shows get
		// that soft colour, without it they stay empty.
		compose: (keyframes, fill) => {
			[bestFbo, bandFbo].forEach((target, number) => {
				gl.bindFramebuffer(gl.FRAMEBUFFER, target);
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
				keyframes.forEach(kf => paintPicture(kf, number, target));
			});
			mixBands(fill, false);
		},
		// Scan face by face: takes over only the given faces from this picture.
		takeFaces: (kf, take) => {
			paintPicture(kf, 2, lowFbo);
			paintPicture(kf, 3, fineFbo, take);
			mixBands(null, true);
		},
		mixFaces: fill => mixBands(fill, true),
		setGood: data => {
			gl.bindBuffer(gl.ARRAY_BUFFER, goodBuf);
			gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
		},
		// Draws the eyes into the texture, for a 3D file that other programs can show.
		bakeEyes: eyes => {
			gl.bindFramebuffer(gl.FRAMEBUFFER, shownFbo);
			gl.viewport(0, 0, ATLAS_W, ATLAS_H);
			gl.disable(gl.DEPTH_TEST);
			gl.disable(gl.BLEND);
			gl.enable(gl.SCISSOR_TEST);
			gl.scissor(Math.round(ATLAS_W * 0.8), 0, Math.round(ATLAS_W * 0.2), ATLAS_H);
			gl.useProgram(prog.eye);
			setEyes(prog.eye, eyes);
			drawHead();
			gl.disable(gl.SCISSOR_TEST);
		},
		// The camera picture that belongs to the current position of the head.
		setLive: source => {
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, live);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
		},
		begin: () => {
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const cw = Math.round(canvas.clientWidth * dpr);
			const ch = Math.round(canvas.clientHeight * dpr);
			if (canvas.width !== cw || canvas.height !== ch) {
				canvas.width = cw;
				canvas.height = ch;
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.disable(gl.BLEND);
			gl.viewport(0, 0, cw, ch);
			gl.clearColor(0.055, 0.067, 0.086, 1);
			gl.clearDepth(1);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			return { cw, ch, dpr };
		},
		// The 3D head inside a rectangle [x, y, width, height] of the canvas, y upwards.
		drawHeadView: (rect, rot, center, mirror, eyes, zoom = 1, beard = null, dpr = 1) => {
			gl.viewport(...rect);
			gl.enable(gl.SCISSOR_TEST);
			gl.scissor(...rect);
			gl.clearColor(0.055, 0.067, 0.086, 1);
			gl.enable(gl.DEPTH_TEST);
			gl.depthFunc(gl.LESS);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.useProgram(prog.view);
			gl.uniformMatrix3fv(U(prog.view, 'uRot'), false, rot);
			gl.uniform3fv(U(prog.view, 'uCenter'), center);
			const aspect = rect[2] / rect[3];
			gl.uniform1f(U(prog.view, 'uScale'), (Math.min(1, aspect) / VIEW_SIZE) * zoom);
			gl.uniform1f(U(prog.view, 'uAspect'), aspect);
			gl.uniform1f(U(prog.view, 'uMirror'), mirror ? -1 : 1);
			gl.uniform1f(U(prog.view, 'uCut'), cutY);
			setEyes(prog.view, eyes);
			gl.uniform1f(U(prog.view, 'uBeard'), beard ? 1 : 0);
			if (beard) {
				gl.uniform1fv(U(prog.view, 'uCheek'), beard.cheek);
				gl.uniform1fv(U(prog.view, 'uNeck'), beard.neck);
				gl.uniform3fv(U(prog.view, 'uEnds'), beard.ends);
				gl.uniform1f(U(prog.view, 'uPixel'), 1.6 * dpr);
			}
			bind(0, shown, prog.view, 'uTex');
			drawHead();
			gl.disable(gl.SCISSOR_TEST);
		},
		// The camera picture with the grid of the head on top.
		drawCamera: (rect, pose, w, h, strong, faces) => {
			gl.viewport(...rect);
			gl.enable(gl.SCISSOR_TEST);
			gl.scissor(...rect);
			gl.clear(gl.DEPTH_BUFFER_BIT);
			gl.disable(gl.DEPTH_TEST);
			gl.useProgram(prog.cam);
			gl.uniform4fv(U(prog.cam, 'uRect'), rect);
			bind(0, live, prog.cam, 'uVideo');
			quad();
			if (pose) {
				gl.useProgram(prog.net);
				setPose(prog.net, pose, w, h);
				gl.uniform3fv(U(prog.net, 'uCam'), pose.cam);
				gl.uniform1f(U(prog.net, 'uCut'), cutY + 0.036);
				gl.uniform1i(U(prog.net, 'uFaces'), faces ? 1 : 0);
				gl.uniform4f(U(prog.net, 'uCol'), 0.45, 1, 0.78, strong ? 0.6 : 0.3);
				// first only the depth, so lines on the far side stay hidden
				gl.enable(gl.DEPTH_TEST);
				gl.depthFunc(gl.LEQUAL);
				gl.colorMask(false, false, false, false);
				gl.uniform1f(U(prog.net, 'uPush'), 0);
				drawHead();
				gl.colorMask(true, true, true, true);
				gl.enable(gl.BLEND);
				gl.blendEquation(gl.FUNC_ADD);
				gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
				gl.uniform1f(U(prog.net, 'uPush'), 0.008);
				gl.bindVertexArray(vao);
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, netIdx);
				gl.drawElements(gl.LINES, netCount, gl.UNSIGNED_SHORT, 0);
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
				gl.disable(gl.BLEND);
			}
			gl.disable(gl.SCISSOR_TEST);
		},
		readTexture,
		// Upright picture of the texture for saving.
		readAtlas: async () => {
			const px = readTexture();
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

// ---------- app ----------

// the forehead, free of beard
const SKIN_POINTS = [10, 67, 297, 151, 109, 338];
const readCameraBig = () => {
	try {
		return localStorage.getItem('scan.cameraBig') !== '0';
	} catch (err) {
		return true;
	}
};
const DEFAULT_EYE = { iris: [0.42, 0.47, 0.5], choice: 'eyeScan', lids: [0.36, -0.3, 0.36, -0.3] };
// skin around the left and the right eye
const EYE_SKIN = [[348, 347, 346, 340, 449, 450], [119, 118, 117, 111, 229, 230]];
const AROUND = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]];
const NEAR_STEPS = Array.from(Array(NEAR).keys());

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
	const center = [0, head.B[1 * 3 + 1] - 0.012, head.B[1 * 3 + 2] - 0.08];
	const canvas = $('head');
	const view = makeGl(canvas, head);
	view.setGeometry(P, N);
	view.clear();

	const st = {
		mode: 'intro', // intro, scan, done
		warp: null,
		shape: null,
		keyframes: new Map(),
		portrait: null,
		portraitCount: 0,
		portraitStart: 0,
		portraitLog: [],
		shapeViews: 0,
		method: 'pictures', // pictures: a few kept pictures, faces: every face of the grid on its own
		views: new Map(),
		refs: [],
		refViews: new Set(),
		good: new Float32Array(head.nv),
		iris: [],
		eye: { ...DEFAULT_EYE },
		tint: [0.85, 0.82, 0.8, 0.85, 0.82, 0.8],
		data: null,
		zoom: 1,
		beard: null, // { look, custom }
		curves: null,
		engine: null,
		loaded: 0,
		timing: {},
		pose: null,
		hasLive: false,
		cameraBig: readCameraBig(),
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
		st.data = data;
		st.eye = { ...DEFAULT_EYE, ...data.eye };
		showEyeChoice();
		$('share').hidden = false;
		P.set(new Float32Array(data.P));
		vertexNormals(head, P, N);
		view.setGeometry(P, N);
		view.loadAtlas(await createImageBitmap(data.atlas, { imageOrientation: 'flipY', premultiplyAlpha: 'none' }));
		st.tint = measureLight(view.readTexture());
		$('intro').classList.add('off');
		stopCamera();
		$('done').hidden = true;
		$('again').hidden = false;
		st.progress = 1;
		setProgress();
		$('bar').hidden = true;
		st.zoom = 1.35;
		st.beard = { look: 'classic', custom: null, ...data.beard };
		updateBeard();
		showLooks();
	};

	const stopCamera = () => {
		if (st.source) st.source.stop();
		st.source = null;
		$('cam').classList.add('off');
		$('camFrames').classList.add('off');
		$('swap').hidden = true;
	};

	const facesMode = () => st.method === 'faces';
	// Pictures the head shape is measured from. Face by face only their landmarks are kept.
	const shapePictures = () => (facesMode() ? [...(st.portrait ? [st.portrait] : []), ...st.views.values()] : allPictures());
	const allPictures = () => [...(st.portrait ? [st.portrait] : []), ...st.keyframes.values()];

	const finish = async () => {
		if (st.mode !== 'scan' || allPictures().length === 0) return;
		st.mode = 'finish';
		$('done').hidden = true;
		setHint(T.finishing, '');
		// Once more with the final head shape for every picture.
		if (facesMode()) {
			const fill = fillColours();
			// how safely a point is captured, falling softly to zero at the border of the captured area
			const sure = Float32Array.from(st.good, g => (g > 0.24 ? 1 : 0));
			const soft = [0, 1, 2, 3, 4, 5, 6].reduce(now => now.map((x, i) => Math.min(x, neighbours[i].reduce((sum, o) => sum + now[o], x) / (neighbours[i].length + 1))), sure);
			view.setGood(Float32Array.from(head.rv, v => Math.max(0, (soft[v] - 0.35) / 0.65)));
			view.mixFaces(fill);
		}
		else {
			updateShape();
			allPictures().forEach(fitKeyframe);
			view.compose(allPictures());
			view.compose(allPictures(), fillColours());
		}
		measureEyes();
		const atlas = await view.readAtlas();
		const data = { P: P.buffer.slice(0), atlas, date: Date.now(), eye: st.eye, beard: st.beard || (saved && saved.beard) || null };
		await dbPut('head', data).catch(() => null);
		stopCamera();
		st.drag = { yaw: 0, pitch: 0 };
		await showSaved(data);
		allPictures().filter(kf => kf.photo).forEach(view.dropPhoto);
		st.keyframes = new Map();
		st.portrait = null;
	};

	const reset = () => {
		st.shape = null;
		for (const kf of st.keyframes.values()) view.dropPhoto(kf);
		st.keyframes = new Map();
		if (st.portrait && st.portrait.photo) view.dropPhoto(st.portrait);
		st.portrait = null;
		st.portraitCount = 0;
		st.portraitStart = 0;
		st.shapeViews = 0;
		st.views = new Map();
		st.refs = [];
		st.refViews = new Set();
		st.good.fill(0);
		st.iris = [];
		st.eye = { ...DEFAULT_EYE };
		view.setGood(new Float32Array(head.nr));
		st.pose = null;
		st.hasLive = false;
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

	// A soft colour for every point of the head. Points no picture shows take it from their neighbours,
	// so ears, top and back of the head get the colour of the skin and hair next to them.
	const fillColours = () => {
		// Small areas of the finished texture around every point. Areas that touch a border are left
		// out, there the picture can contain a bit of the room.
		const px = view.readTexture();
		const acc = new Float32Array(head.nv * 4);
		const steps = [-8, -4, 0, 4, 8];
		for (const r of Array(head.nr).keys()) {
			const v = head.rv[r];
			const x = Math.round(head.uv[r * 2] * ATLAS_W);
			const y = Math.round(head.uv[r * 2 + 1] * ATLAS_H);
			const sum = [0, 0, 0, 0];
			for (const dy of steps) {
				for (const dx of steps) {
					const q = (Math.min(ATLAS_H - 1, Math.max(0, y + dy)) * ATLAS_W + Math.min(ATLAS_W - 1, Math.max(0, x + dx))) * 4;
					if (px[q + 3] < 254) continue;
					for (const d of [0, 1, 2]) sum[d] += px[q + d] / 255;
					sum[3] += 1;
				}
			}
			if (sum[3] < 25) continue;
			for (const d of [0, 1, 2]) acc[v * 4 + d] += sum[d] / sum[3];
			acc[v * 4 + 3] += 1;
		}
		const near = Array.from({ length: head.nv }, () => new Set());
		for (const t of Array(head.nt).keys()) {
			const abc = [0, 1, 2].map(k => head.rv[head.F[t * 3 + k]]);
			abc.forEach(a => abc.forEach(b => a !== b && near[a].add(b)));
		}
		const around = near.map(set => Uint16Array.from(set));
		// one more step away from the border
		const inside = acc.slice();
		for (const v of Array(head.nv).keys()) if (around[v].some(o => acc[o * 4 + 3] === 0)) inside[v * 4 + 3] = 0;
		const col = new Float32Array(head.nv * 3);
		const known = new Uint8Array(head.nv);
		const free = [];
		for (const v of Array(head.nv).keys()) {
			if (inside[v * 4 + 3] > 0 && (!facesMode() || st.good[v] > 0.3)) {
				known[v] = 1;
				for (const d of [0, 1, 2]) col[v * 3 + d] = inside[v * 4 + d] / inside[v * 4 + 3];
			} else free.push(v);
		}
		// Under the beard the neck would take over the dark colour of the beard. There the skin of
		// the forehead is mixed in, more with every centimetre below the jaw. A neck that was scanned
		// has its own colour, so then it is not needed.
		const scannedNeck = isNeck.reduce((acc, n, v) => acc + (n && known[v] ? 1 : 0), 0) / neckCount;
		const strength = Math.max(0, 1 - scannedNeck * 2.5);
		const skin = [0, 0, 0, 0];
		for (const l of SKIN_POINTS) {
			const o = [...Array(head.nv).keys()].reduce((b, v) => {
				if (!known[v]) return b;
				const d = Math.hypot(P[v * 3] - st.shape[l * 3], P[v * 3 + 1] - st.shape[l * 3 + 1], P[v * 3 + 2] - st.shape[l * 3 + 2]);
				return d < b[1] ? [v, d] : b;
			}, [-1, 0.015])[0];
			if (o < 0) continue;
			for (const d of [0, 1, 2]) skin[d] += col[o * 3 + d];
			skin[3] += 1;
		}
		const jaw = head.B[152 * 3 + 1];
		const towardsSkin = v => {
			const z = (head.V[v * 3 + 2] - head.B[1 * 3 + 2] + 0.034) / 0.05;
			const t = Math.max(0, Math.min(1, (jaw + 0.012 + Math.max(-1, Math.min(0.2, -z)) * 0.03 - head.V[v * 3 + 1]) / 0.02));
			if (t === 0 || strength === 0 || skin[3] === 0) return;
			for (const d of [0, 1, 2]) col[v * 3 + d] += (skin[d] / skin[3] * 0.86 - col[v * 3 + d]) * t * strength * 0.5;
		};
		const mean = (v, usable) => {
			const sum = [0, 0, 0, 0];
			for (const o of around[v]) {
				if (!usable[o]) continue;
				for (const d of [0, 1, 2]) sum[d] += col[o * 3 + d];
				sum[3] += 1;
			}
			if (sum[3] > 0) for (const d of [0, 1, 2]) col[v * 3 + d] = sum[d] / sum[3];
			return sum[3] > 0;
		};
		// from the known border outwards, then smooth
		const open = { list: free };
		for (const _round of Array(200).keys()) {
			const filled = open.list.filter(v => mean(v, known));
			if (filled.length === 0) break;
			filled.forEach(v => {
				known[v] = 1;
			});
			open.list = open.list.filter(v => !known[v]);
		}
		for (const _round of Array(250).keys()) {
			free.forEach(v => {
				mean(v, known);
				towardsSkin(v);
			});
		}
		open.list.forEach(v => col.set([0.6, 0.48, 0.42], v * 3));
		const data = new Float32Array(head.nr * 3);
		for (const r of Array(head.nr).keys()) for (const d of [0, 1, 2]) data[r * 3 + d] = col[head.rv[r] * 3 + d];
		return data;
	};

	// Starts as soon as the page is open, not only after the tap on the button.
	const loadEngine = () => {
		const t0 = performance.now();
		const mark = name => {
			st.timing[name] = Math.round(performance.now() - t0);
		};
		const files = loadEngineFiles(key => {
			st.loaded += 1;
			mark(key);
		});
		Object.values(files).forEach(f => f.catch(() => null));
		const run = async () => {
			const [library, loader, wasm] = await Promise.all([files.library, files.loader, files.wasm]);
			const vision = await import(URL.createObjectURL(library));
			const paths = { wasmLoaderPath: URL.createObjectURL(loader), wasmBinaryPath: URL.createObjectURL(wasm) };
			const make = async (Cls, options, model) => {
				const bytes = new Uint8Array(await model.arrayBuffer());
				const create = delegate => Cls.createFromOptions(paths, { ...options, runningMode: 'VIDEO', baseOptions: { modelAssetBuffer: bytes.slice(), delegate } });
				if (params.get('cpu')) return create('CPU');
				return create('GPU').catch(() => create('CPU'));
			};
			// The first run of a model is slow, so it happens here on an empty picture.
			const blank = document.createElement('canvas');
			blank.width = 256;
			blank.height = 256;
			blank.getContext('2d').fillRect(0, 0, 256, 256);
			const face = await make(vision.FaceLandmarker, { numFaces: 1, outputFaceBlendshapes: true }, await files.face);
			face.detectForVideo(blank, performance.now());
			st.face = face;
			mark('faceReady');
			st.warp = buildWarp(head);
			mark('warpReady');
			const segm = await make(vision.ImageSegmenter, { outputCategoryMask: true, outputConfidenceMasks: false }, await files.person);
			segm.segmentForVideo(blank, performance.now()).categoryMask.close();
			st.segm = segm;
			mark('personReady');
		};
		return run();
	};
	const ensureEngine = () => {
		if (!st.engine) {
			st.loaded = 0;
			st.engine = loadEngine();
			st.engine.catch(() => {
				st.engine = null;
				st.face = null;
				st.segm = null;
			});
		}
		return st.engine;
	};

	const start = async method => {
		st.method = method;
		$('start').disabled = true;
		$('startFaces').disabled = true;
		const engine = ensureEngine();
		const failed = { error: null };
		engine.catch(err => {
			failed.error = err;
			console.warn('engine', err);
			stopCamera();
			st.mode = 'intro';
			$('intro').classList.remove('off');
			$('introC').textContent = `${T.noEngine} (${err && err.message ? err.message : err})`;
		});
		try {
			st.source = await openCamera();
		} catch (err) {
			$('start').textContent = T.noCamera;
			return;
		} finally {
			$('start').disabled = false;
			$('startFaces').disabled = false;
		}
		if (failed.error) return stopCamera();
		// The camera and the empty head show up at once, the detection joins when it is ready.
		$('start').textContent = T.start;
		reset();
		st.mode = 'scan';
		$('intro').classList.add('off');
		st.source.el.classList.remove('off');
		$('swap').hidden = false;
		$('done').hidden = true;
		$('again').hidden = true;
		hideResult();
		setHint(st.segm ? T.front : T.loading, T.frontSub);
		setProgress();
	};

	// Pose and fine alignment of a kept picture for the current head shape.
	const fitKeyframe = kf => {
		kf.pose = findPose(st.shape, kf.L, kf.wv, kf.w, kf.h, kf.pose);
		const res = new Float32Array(468 * 2);
		const tmp = new Float32Array(3);
		for (const i of Array(468).keys()) {
			project(kf.pose, st.shape, i, tmp);
			res[i * 2] = kf.L[i * 3] - tmp[0];
			res[i * 2 + 1] = tmp[1] - kf.L[i * 3 + 1];
		}
		// What is left between the fitted head and the landmarks moves the picture on the surface,
		// so eyes, mouth and jaw end up at the same place in every picture.
		const { nearIdx, nearW } = st.warp;
		const off = new Float32Array(head.nv * 2);
		for (const v of Array(head.nv).keys()) {
			for (const k of NEAR_STEPS) {
				const w = nearW[v * NEAR + k];
				const i = nearIdx[v * NEAR + k];
				off[v * 2] += w * res[i * 2];
				off[v * 2 + 1] += w * res[i * 2 + 1];
			}
		}
		const data = new Float32Array(head.nr * 2);
		for (const r of Array(head.nr).keys()) {
			data[r * 2] = off[head.rv[r] * 2];
			data[r * 2 + 1] = off[head.rv[r] * 2 + 1];
		}
		view.setOffsets(kf, data);
	};

	// Brightness and colour of a new picture compared with the pictures before, measured on the
	// parts of the head that both of them see.
	const small = document.createElement('canvas');
	const smallPen = small.getContext('2d', { willReadFrequently: true });
	const smallPicture = (still, w, h) => {
		small.width = 96;
		small.height = Math.max(8, Math.round((96 * h) / w));
		smallPen.drawImage(still, 0, 0, small.width, small.height);
	};
	const matchColours = kf => {
		const { cls: mask, mw, mh } = kf;
		const px = smallPen.getImageData(0, 0, small.width, small.height).data;
		const logs = new Float32Array(head.nv * 3).fill(Number.NaN);
		const tmp = new Float32Array(3);
		for (const i of Array(head.nv).keys()) {
			const f = facing(kf.pose.cam, P, N, i);
			if (!target[i] || f < 0.5) continue;
			project(kf.pose, P, i, tmp);
			const x = tmp[0] / kf.w;
			const y = -tmp[1] / kf.h;
			if (x < 0.01 || x > 0.99 || y < 0.01 || y > 0.99) continue;
			const k = mask[Math.floor(y * mh) * mw + Math.floor(x * mw)];
			if (k !== 2 && k !== 3) continue;
			const q = (Math.floor(y * small.height) * small.width + Math.floor(x * small.width)) * 4;
			for (const d of [0, 1, 2]) logs[i * 3 + d] = Math.log(Math.max(px[q + d], 6));
		}
		kf.logs = logs;
		const others = facesMode() ? st.refs : allPictures().filter(o => o !== kf && o.logs);
		kf.gain = [0, 1, 2].map(d => {
			const diffs = [];
			for (const i of Array(head.nv).keys()) {
				const own = logs[i * 3 + d];
				if (Number.isNaN(own)) continue;
				const ref = others.reduce((acc, o) => (Number.isNaN(o.logs[i * 3 + d]) ? acc : [acc[0] + o.logs[i * 3 + d] + Math.log(o.gain[d]), acc[1] + 1]), [0, 0]);
				if (ref[1] > 0) diffs.push(ref[0] / ref[1] - own);
			}
			if (diffs.length < 60) return 1;
			diffs.sort((a, b) => a - b);
			// Only a part of the difference is the exposure of the camera, the rest is real light and shadow.
			return Math.exp(Math.max(-0.22, Math.min(0.22, diffs[Math.floor(diffs.length / 2)] * 0.6)));
		});
	};

	// The head shape from the kept pictures: every landmark goes where the lines of sight of all
	// pictures meet. The generic head holds it lightly in place. Around eyes, nose and mouth the
	// portrait counts most, so the open eyes of the model fit the open eyes of the picture.
	const updateShape = () => {
		const used = shapePictures().slice(0, MAX_SHAPE_VIEWS + 1);
		for (const kf of used) kf.pose = findPose(st.shape, kf.L, kf.wv, kf.w, kf.h, kf.pose);
		for (const round of Array(SHAPE_ROUNDS).keys()) {
			const X = st.shape;
			const next = new Float32Array(468 * 3);
			for (const i of Array(468).keys()) {
				const A = [[PRIOR, 0, 0], [0, PRIOR, 0], [0, 0, PRIOR]];
				const b = [0, 1, 2].map(d => PRIOR * head.B[i * 3 + d]);
				for (const kf of used) {
					const { R, T, f, cx, cy } = kf.pose;
					const w = kf.wv[i] * (kf.portrait ? 1 + 4 * innerW[i] : 1);
					const u = (kf.L[i * 3] - cx) / f;
					const v = (kf.L[i * 3 + 1] - cy) / f;
					// both lines say: point lies on the line of sight, error in units of the head
					const ju = [0, 1, 2].map(k => R[k] + u * R[6 + k]);
					const jv = [0, 1, 2].map(k => R[3 + k] + v * R[6 + k]);
					const cu = -(T[0] + u * T[2]);
					const cv = -(T[1] + v * T[2]);
					for (const a of [0, 1, 2]) {
						b[a] += w * (ju[a] * cu + jv[a] * cv);
						for (const c of [0, 1, 2]) A[a][c] += w * (ju[a] * ju[c] + jv[a] * jv[c]);
					}
				}
				next.set(solve(A, b, 3), i * 3);
			}
			// keep size and direction of the generic head
			const back = procrustes(next, head.B, head.ok, 468);
			for (const i of Array(468).keys()) apply(back, next, i, X, i);
			for (const kf of used) kf.pose = findPose(X, kf.L, kf.wv, kf.w, kf.h, round === 0 ? null : kf.pose);
		}
		warpHead(head, st.warp, st.shape, P);
		vertexNormals(head, P, N);
		view.setGeometry(P, N);
	};
	const innerW = Float64Array.from(Array(468).keys(), i => {
		const r = Math.hypot((head.B[i * 3] - head.B[3]) * 0.72, (head.B[i * 3 + 1] - head.B[4]) * 0.8);
		return Math.max(0, Math.min(1, (0.056 - r) / 0.02));
	});

	// 0 to 1: open eyes, look into the camera, relaxed mouth, sharp and without reflections.
	const eyePad = document.createElement('canvas');
	eyePad.width = 64;
	eyePad.height = 32;
	const eyePen = eyePad.getContext('2d', { willReadFrequently: true });
	const ratePortrait = (video, L, expression, move, yaw, pitch) => {
		const e = Object.fromEntries((expression ? expression.categories : []).map(c => [c.categoryName, c.score]));
		const v = name => e[name] || 0;
		const both = name => (v(`${name}Left`) + v(`${name}Right`)) / 2;
		const closed = Math.max(v('eyeBlinkLeft'), v('eyeBlinkRight'));
		const gaze = Math.max(both('eyeLookDown'), both('eyeLookUp')) + Math.abs(v('eyeLookInLeft') - v('eyeLookOutLeft') - v('eyeLookInRight') + v('eyeLookOutRight')) / 2;
		const side = (Math.abs(v('eyeLookInLeft') - v('eyeLookOutLeft')) + Math.abs(v('eyeLookInRight') - v('eyeLookOutRight'))) / 2;
		const mouth = v('jawOpen') + both('mouthFrown') + v('mouthPucker') * 0.5 + both('browDown') * 0.5;
		const smile = Math.min(both('mouthSmile'), 0.4);
		const looks = EYES.map(([a, b, top, bottom]) => {
			const cx = (L[a * 3] + L[b * 3]) / 2;
			const cy = -(L[top * 3 + 1] + L[bottom * 3 + 1]) / 2;
			const ew = Math.abs(L[a * 3] - L[b * 3]) * 1.5;
			eyePen.drawImage(video, cx - ew / 2, cy - ew / 4, ew, ew / 2, 0, 0, 64, 32);
			const px = eyePen.getImageData(0, 0, 64, 32).data;
			const grey = i => px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
			const sum = { edge: 0, glare: 0 };
			for (const y of Array(30).keys()) {
				for (const x of Array(62).keys()) {
					const i = (y + 1) * 64 + x + 1;
					sum.edge += Math.abs(4 * grey(i) - grey(i - 1) - grey(i + 1) - grey(i - 64) - grey(i + 64));
					sum.glare += grey(i) > 225 ? 1 : 0;
				}
			}
			return { sharp: sum.edge / 1860, glare: sum.glare / 1860 };
		});
		const sharp = Math.min(...looks.map(l => l.sharp));
		const glare = Math.max(...looks.map(l => l.glare));
		const parts = { closed, gaze: gaze + side, mouth, smile, sharp, glare };
		const score = 1 - 0.9 * closed - 0.45 * (gaze + side) - 0.35 * mouth + 0.3 * smile - 1.5 * Math.min(glare, 0.2)
			+ 0.02 * Math.min(sharp, 12) - 0.12 - move * 12 - (Math.abs(yaw) + Math.abs(pitch)) * 0.006;
		return { score, parts };
	};

	const isNeck = Uint8Array.from(Array(head.nv).keys(), i => (target[i] && head.V[i * 3 + 1] < head.B[152 * 3 + 1] - 0.004 ? 1 : 0));
	const neckCount = isNeck.reduce((a, b) => a + b, 0);
	const hintFromMissing = () => {
		const m = [0, 0, 0];
		const count = { n: 0, neck: 0 };
		for (const i of Array(head.nv).keys()) {
			if (!target[i] || st.seen[i]) continue;
			count.n += 1;
			if (isNeck[i]) count.neck += 1;
			for (const d of [0, 1, 2]) m[d] += N[i * 3 + d];
		}
		st.progress = 1 - count.n / targetCount;
		if (count.n < targetCount * 0.03 && count.neck < neckCount * 0.3) return setHint(T.complete, '');
		const len = Math.hypot(...m) || 1;
		if (count.neck > neckCount * 0.3 && st.progress > 0.6) return setHint(T.up, T.neckSub);
		if (st.progress > 0.9) return setHint(T.almost, facesMode() ? T.facesSub : '');
		if (m[1] / len < -0.5 && Math.abs(m[0]) / len < 0.6) return setHint(T.up, facesMode() ? T.facesSub : T.turnSub);
		// Missing parts on the person's left side face +x. To show them the head turns right.
		return setHint(m[0] > 0 ? T.right : T.left, facesMode() ? T.facesSub : T.turnSub);
	};

	const takePicture = (video, L, wv, w, h, now, limit) => {
		const mask = st.segm.segmentForVideo(video, now).categoryMask;
		const { width: mw, height: mh } = mask;
		const cls = mask.getAsUint8Array().slice();
		mask.close();
		// the head with hair and neck
		const box = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
		for (const i of Array(468).keys()) {
			box.x0 = Math.min(box.x0, L[i * 3]);
			box.x1 = Math.max(box.x1, L[i * 3]);
			box.y0 = Math.min(box.y0, -L[i * 3 + 1]);
			box.y1 = Math.max(box.y1, -L[i * 3 + 1]);
		}
		const size = Math.max(box.x1 - box.x0, box.y1 - box.y0);
		const cx0 = Math.max(0, box.x0 - size * 0.55);
		const cy0 = Math.max(0, box.y0 - size * 0.45);
		const crop = [cx0, cy0, Math.min(w, box.x1 + size * 0.55) - cx0, Math.min(h, box.y1 + size * 0.6) - cy0];
		smallPicture(video, w, h);
		return { ...view.addPhoto(video, w, h, cls, mw, mh, crop, limit), L, wv, w, h, crop, gain: [1, 1, 1], cls, mw, mh };
	};

	// How well this picture shows every point of the head, 0 to about 1. Without the mask of the person.
	const midPoint = [0, head.B[1 * 3 + 1], head.B[234 * 3 + 2] + 0.025];
	const GRID = 72;
	const gridDepth = new Float32Array(GRID * GRID);
	const rateFaces = (pose, w, h, portrait, sharp) => {
		const q = new Float32Array(head.nv);
		const at = new Int32Array(head.nv).fill(-1);
		const depth = new Float32Array(head.nv);
		const tmp = new Float32Array(3);
		gridDepth.fill(-1e9);
		// the head covers about 0.3 m, every cell of the grid keeps its nearest point
		const cell = (0.3 * pose.s) / GRID;
		const cx = pose.cx + (pose.f * pose.T[0]) / -pose.T[2];
		const cy = pose.cy + (pose.f * pose.T[1]) / -pose.T[2];
		for (const i of Array(head.nv).keys()) {
			project(pose, P, i, tmp);
			const gx = Math.floor((tmp[0] - cx) / cell + GRID / 2);
			const gy = Math.floor((tmp[1] - cy) / cell + GRID / 2);
			if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID) continue;
			if (tmp[0] < 0.02 * w || tmp[0] > 0.98 * w || -tmp[1] < 0.02 * h || -tmp[1] > 0.98 * h) continue;
			at[i] = gy * GRID + gx;
			depth[i] = tmp[2];
			if (tmp[2] > gridDepth[at[i]]) gridDepth[at[i]] = tmp[2];
		}
		const front = Math.max(0, pose.dir[2]) ** 6;
		for (const i of Array(head.nv).keys()) {
			if (at[i] < 0 || depth[i] < gridDepth[at[i]] - 0.014) continue;
			const f = facing(pose.cam, P, N, i);
			if (f < 0.16) continue;
			const rx = P[i * 3] - midPoint[0];
			const ry = (P[i * 3 + 1] - midPoint[1]) * 0.65;
			const rz = P[i * 3 + 2] - midPoint[2];
			const x = pose.cam[0] - P[i * 3];
			const y = pose.cam[1] - P[i * 3 + 1];
			const z = pose.cam[2] - P[i * 3 + 2];
			const round = Math.max(0, (rx * x + ry * y + rz * z) / (Math.hypot(rx, ry, rz) * Math.hypot(x, y, z)));
			const inner = innerV[i] * (portrait ? 0 : 1);
			// the neck lies below the rounded head, there only its own direction counts
			const own = neckV[i] > 0 ? 0.15 + 0.7 * neckV[i] : 0.15;
			q[i] = ((1 - own) * round + own * f) * Math.min(1, (f - 0.1) / 0.3) * sharp * (1 - inner * (0.45 - 0.15 * front));
		}
		return q;
	};
	const innerV = Float32Array.from(Array(head.nv).keys(), i => {
		if (head.V[i * 3 + 2] < midPoint[2]) return 0;
		const r = Math.hypot((head.V[i * 3] - midPoint[0]) * 0.72, (head.V[i * 3 + 1] - midPoint[1]) * 0.8);
		return Math.max(0, Math.min(1, (0.056 - r) / 0.012));
	});
	const neckV = Float32Array.from(Array(head.nv).keys(), i => Math.max(0, Math.min(1, (head.B[152 * 3 + 1] + 0.01 - head.V[i * 3 + 1]) / 0.02)));
	const neighbours = (() => {
		const near = Array.from({ length: head.nv }, () => new Set());
		for (const t of Array(head.nt).keys()) {
			const abc = [0, 1, 2].map(k => head.rv[head.F[t * 3 + k]]);
			abc.forEach(a => abc.forEach(b => a !== b && near[a].add(b)));
		}
		return near.map(set => Uint16Array.from(set));
	})();
	const better = (q, i) => q[i] > 0.2 && q[i] > st.good[i] * 1.12 + 0.03;

	// Scan face by face: looks at every face of the grid and keeps those this picture shows better
	// than all pictures before. The picture itself is thrown away afterwards.
	const useFaces = (kf, shapes) => {
		if (shapes) updateShape();
		fitKeyframe(kf);
		matchColours(kf);
		const q = rateFaces(kf.pose, kf.w, kf.h, kf.portrait, kf.sharp || 1);
		const tmp = new Float32Array(3);
		for (const i of Array(head.nv).keys()) {
			if (q[i] === 0) continue;
			project(kf.pose, P, i, tmp);
			// a few steps away from clothes and room, the mask is coarse
			const mx = Math.floor((tmp[0] / kf.w) * kf.mw);
			const my = Math.floor((-tmp[1] / kf.h) * kf.mh);
			const clean = AROUND.every(([dx, dy]) => {
				const k = kf.cls[Math.max(0, Math.min(kf.mh - 1, my + dy)) * kf.mw + Math.max(0, Math.min(kf.mw - 1, mx + dx))];
				return k !== 0 && k !== 4;
			});
			if (!clean) q[i] = 0;
		}
		const wish = Uint8Array.from(Array(head.nv).keys(), i => (better(q, i) || (kf.portrait && innerV[i] > 0 && q[i] > 0.2) ? 1 : 0));
		// single faces in the middle of others would only add seams
		const chosen = [0, 1, 2, 3].reduce(now => Uint8Array.from(now, (own, i) => {
			if (q[i] === 0) return 0;
			const near = neighbours[i];
			const votes = near.reduce((sum, o) => sum + now[o], 0) * 2;
			return votes > near.length || (own && votes === near.length) ? 1 : 0;
		}), wish);
		const faces = [];
		for (const t of Array(head.nt).keys()) {
			const r = [0, 1, 2].map(k => head.F[t * 3 + k]);
			if (r.some(x => chosen[head.rv[x]])) faces.push(...r);
		}
		const amount = Float32Array.from(head.rv, v => chosen[v]);
		if (faces.length > 0) view.takeFaces(kf, { faces: Uint16Array.from(faces), amount });
		for (const i of Array(head.nv).keys()) {
			if (chosen[i]) st.good[i] = Math.max(q[i], kf.portrait && innerV[i] > 0 ? 0 : st.good[i]);
			st.seen[i] = st.good[i] > 0.36 ? 1 : 0;
		}
		view.setGood(Float32Array.from(head.rv, v => st.good[v]));
		const key = viewKey(kf.pose);
		if (!st.refViews.has(key) && st.refs.length < 16) {
			st.refViews.add(key);
			st.refs.push({ logs: kf.logs, gain: kf.gain });
		}
		view.dropPhoto(kf);
		kf.photo = null;
		kf.cls = null;
		st.paints += 1;
		hintFromMissing();
		setProgress();
	};
	const viewKey = ({ R }) => `${Math.round((Math.atan2(R[2], R[8]) * 180) / Math.PI / VIEW_STEP)},${Math.round((Math.atan2(R[5], R[8]) * 180) / Math.PI / VIEW_STEP)}`;

	// Fits a new picture, matches its colours and builds the texture again.
	const usePicture = (kf, shapes) => {
		if (facesMode()) return useFaces(kf, shapes);
		if (shapes) {
			updateShape();
			allPictures().forEach(fitKeyframe);
		} else fitKeyframe(kf);
		matchColours(kf);
		view.compose(allPictures());
		st.paints += 1;
		const { w, h } = kf;
		const tmp = new Float32Array(3);
		for (const i of Array(head.nv).keys()) {
			if (st.seen[i]) continue;
			const f = facing(kf.pose.cam, P, N, i);
			if (f < 0.42) continue;
			project(kf.pose, P, i, tmp);
			const x = tmp[0] / w;
			const y = -tmp[1] / h;
			if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98) continue;
			// only where the picture really shows skin or hair, a collar does not count
			const k = kf.cls[Math.floor(y * kf.mh) * kf.mw + Math.floor(x * kf.mw)];
			if (k > 0 && k !== 4) st.seen[i] = 1;
		}
		kf.cls = null;
		hintFromMissing();
		setProgress();
	};

	// Colour of the iris: a ring around the pupil without lids and reflections, compared with the white of
	// the eye, because warm light makes every iris look brown.
	const irisPad = document.createElement('canvas');
	irisPad.width = 64;
	irisPad.height = 32;
	const irisPen = irisPad.getContext('2d', { willReadFrequently: true });
	const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
	const sampleIris = (video, lm, w, h) => {
		for (const first of [468, 473]) {
			const c = lm[first];
			const r = [1, 2, 3, 4].reduce((sum, k) => sum + Math.hypot((lm[first + k].x - c.x) * w, (lm[first + k].y - c.y) * h), 0) / 4;
			if (r < 4) continue;
			irisPen.drawImage(video, c.x * w - 2 * r, c.y * h - r, 4 * r, 2 * r, 0, 0, 64, 32);
			const px = irisPen.getImageData(0, 0, 64, 32).data;
			const spot = (low, high, height) => Array.from(Array(2048).keys()).filter(i => {
				const x = ((i % 64) - 31.5) / 16;
				const y = (Math.floor(i / 64) - 15.5) / 16;
				const d = Math.hypot(x, y);
				return d > low && d < high && Math.abs(y) < height;
			}).map(i => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]).sort((a, b) => a[1] - b[1]);
			const ring = spot(0.42, 0.8, 0.42);
			const white = spot(1.12, 1.75, 0.22);
			if (ring.length < 60 || white.length < 20) continue;
			const dark = ring.slice(Math.floor(ring.length * 0.15), Math.floor(ring.length * 0.6));
			const bright = white.slice(Math.floor(white.length * 0.6), Math.floor(white.length * 0.9));
			st.iris.push([0, 1, 2].map(d => (median(dark.map(c3 => c3[d])) / Math.max(40, median(bright.map(c3 => c3[d])))) * 0.85));
		}
	};
	// Everything the drawn eyes need from the scan.
	const measureEyes = () => {
		const middle = ballMiddles();
		const lids = LID_EDGES.flatMap((edge, k) => edge.map(l => (st.shape[l * 3 + 1] - middle[k * 3 + 1]) / BALL_RADIUS));
		const eye = { ...DEFAULT_EYE, lids };
		if (st.iris.length >= 4) {
			const c = [0, 1, 2].map(d => median(st.iris.map(s => s[d])));
			// Pictures of an iris are dull, so bring out the colour. An iris without any colour is in truth
			// a blue grey one.
			const grey = (c[0] + c[1] + c[2]) / 3;
			const colour = (Math.max(...c) - Math.min(...c)) / grey;
			const plain = Math.max(0, Math.min(1, (0.3 - colour) / 0.15));
			const level = Math.max(0.32, Math.min(0.46, grey));
			eye.iris = c.map((v, d) => {
				const own = ((grey + (v - grey) * 1.6) / grey) * level;
				return Math.max(0.03, Math.min(0.85, own + ([0.39, 0.46, 0.51][d] - own) * plain));
			});
		}
		st.eye = eye;
	};
	// The light on each eye: the colour of the skin around it compared with skin in plain light. An eye in
	// the shadow must not shine.
	const measureLight = px => EYE_SKIN.flatMap(points => {
		const sum = [0, 0, 0, 0];
		for (const l of points) {
			const best = Array.from(head.rv.keys()).reduce((b, r) => {
				if (head.uv[r * 2] > 0.8) return b;
				const v = head.rv[r] * 3;
				const d = Math.hypot(head.V[v] - head.B[l * 3], head.V[v + 1] - head.B[l * 3 + 1], head.V[v + 2] - head.B[l * 3 + 2]);
				return d < b[1] ? [r, d] : b;
			}, [0, 1])[0];
			const q = (Math.round(head.uv[best * 2 + 1] * (ATLAS_H - 1)) * ATLAS_W + Math.round(head.uv[best * 2] * (ATLAS_W - 1))) * 4;
			for (const d of [0, 1, 2]) sum[d] += px[q + d] / 255;
			sum[3] += 1;
		}
		return [0.78, 0.61, 0.54].map((plain, d) => Math.max(0.35, Math.min(1.1, sum[d] / sum[3] / plain)));
	});
	// Saturated, bright irises look like glass marbles.
	const calmIris = c => {
		const grey = (c[0] + c[1] + c[2]) / 3;
		const level = Math.min(0.37, grey * 0.82) / grey;
		return c.map(v => (grey + (v - grey) * 0.8) * level);
	};
	const ballMiddles = () => head.balls.flatMap((ball, k) => [0, 1, 2].map(d => {
		const base = d === 0 && k === 1 ? -BALL[0] : BALL[d];
		return base + ball.reduce((sum, v) => sum + P[v * 3 + d] - head.V[v * 3 + d], 0) / ball.length;
	}));
	const direction = ([x, y]) => [Math.sin(x) * Math.cos(y), Math.sin(y), Math.cos(x) * Math.cos(y)];

	// The eyes look straight ahead and never move.
	const eyesFor = rot => {
		const cam = [rot[6], rot[7], rot[8]];
		const { eye } = st;
		const iris = EYE_COLOURS[eye.choice] || calmIris(eye.iris);
		return {
			balls: ballMiddles(),
			gaze: [0, 1].flatMap(() => direction([0, restPitch()])),
			lids: eye.lids,
			iris,
			tint: st.tint,
			cam,
		};
	};
	// Middle of the opening between the lids, so the upper lid covers a part of the iris as in real life.
	const restPitch = () => {
		const [a, b, c, d] = st.eye.lids;
		return Math.max(-0.16, Math.min(0.1, (a + b + c + d) / 4 + 0.045));
	};

	// ---------- beard line on the finished head

	// Zooming in moves the view from the whole head to the beard.
	const beardCenter = [0, -0.045, center[2]];
	const viewCenter = () => center.map((c, d) => c + (beardCenter[d] - c) * Math.min(1, (st.zoom - 1) / 0.8));
	const beardLines = () => {
		const { look, custom } = st.beard;
		return look === 'off' ? null : look === 'custom' ? custom : LOOKS[look];
	};
	const refAngles = Array.from(Array(head.nv).keys(), v => beardAngles([head.V[v * 3], head.V[v * 3 + 1], head.V[v * 3 + 2]]));
	const isBall = new Uint8Array(head.nv);
	head.balls.forEach(ball => ball.forEach(v => {
		isBall[v] = 1;
	}));
	const closest = (list, n) => list.sort((a, b) => a[1] - b[1]).slice(0, n);
	// Where a point of the line lies on this head: mean of the closest points of the surface.
	const onHead = ([a, b], side) => {
		const near = closest(Array.from(Array(head.nv).keys()).filter(v => {
			if (isBall[v] || head.V[v * 3] * side < -0.0015) return false;
			const [va, vb] = refAngles[v];
			if (Math.abs(va - a) > 7 || Math.abs(vb - b) > 7) return false;
			return head.V[v * 3] * N[v * 3] + (head.V[v * 3 + 1] - BEARD_MIDDLE[1]) * N[v * 3 + 1] + (head.V[v * 3 + 2] - BEARD_MIDDLE[2]) * N[v * 3 + 2] > 0;
		}).map(v => [v, (refAngles[v][0] - a) ** 2 + (refAngles[v][1] - b) ** 2]), 4);
		const sum = [0, 0, 0, 0, 0, 0, 0];
		for (const [v, d2] of near) {
			const w = 1 / (d2 + 0.05);
			for (const d of [0, 1, 2]) {
				sum[d] += w * P[v * 3 + d];
				sum[3 + d] += w * N[v * 3 + d];
			}
			sum[6] += w;
		}
		return sum[6] > 0 ? { p: sum.slice(0, 3).map(x => x / sum[6]), n: sum.slice(3, 6).map(x => x / sum[6]) } : null;
	};

	const handles = [];
	const toScreen = (rot, p) => {
		const c = viewCenter();
		const [x, y, z] = p.map((v, d) => v - c[d]);
		const [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
		const scale = ((Math.min(1, cw / ch) / VIEW_SIZE) * st.zoom * ch) / 2;
		return [cw / 2 + (rot[0] * x + rot[1] * y + rot[2] * z) * scale, ch / 2 - (rot[3] * x + rot[4] * y + rot[5] * z) * scale];
	};
	const placeHandles = rot => {
		for (const h of handles) {
			const towards = h.at ? rot[6] * h.at.n[0] + rot[7] * h.at.n[1] + rot[8] * h.at.n[2] : -1;
			const shown = h.active || towards > 0.12;
			h.el.style.visibility = shown ? 'visible' : 'hidden';
			if (!shown || !h.at) continue;
			const [x, y] = toScreen(rot, h.at.p);
			h.el.style.transform = `translate(${x - 22}px, ${y - 22}px)`;
		}
	};
	// The angles under the finger: the visible surface points closest to it.
	const pick = (x, y, side) => {
		const rot = rotYX(st.drag.yaw, st.drag.pitch);
		const near = Array.from(Array(head.nv).keys()).flatMap(v => {
			if (isBall[v] || head.V[v * 3] * side < -0.0015) return [];
			if (rot[6] * N[v * 3] + rot[7] * N[v * 3 + 1] + rot[8] * N[v * 3 + 2] < 0.05) return [];
			const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
			const [sx, sy] = toScreen(rot, p);
			const d2 = (sx - x) ** 2 + (sy - y) ** 2;
			return d2 < 900 ? [[v, d2, rot[6] * p[0] + rot[7] * p[1] + rot[8] * p[2]]] : [];
		});
		const front = near.reduce((m, q) => Math.max(m, q[2]), -1);
		const best = closest(near.filter(q => q[2] > front - 0.03), 5);
		const sum = best.reduce((acc, [v, d2]) => {
			const w = 1 / (d2 + 2);
			return [acc[0] + w * refAngles[v][0], acc[1] + w * refAngles[v][1], acc[2] + w];
		}, [0, 0, 0]);
		return sum[2] > 0 ? [sum[0] / sum[2], sum[1] / sum[2]] : null;
	};
	const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
	const moveHandle = (h, x, y) => {
		const hit = pick(x, y, h.side);
		if (!hit) return;
		const now = beardLines();
		const next = { cheek: now.cheek.map(q => [...q]), neck: now.neck.map(q => [...q]) };
		const line = next[h.line];
		// points keep their order, and the neck line stays below the cheek line
		const low = h.index === 0 ? (h.line === 'cheek' ? 18 : 0) : line[h.index - 1][0] + 8;
		const high = h.index === 2 ? 88 : line[h.index + 1][0] - 8;
		const a = h.line === 'neck' && h.index === 0 ? 0 : clamp(hit[0], low, high);
		const other = sampleCurve(h.line === 'cheek' ? next.neck : [...MOUSTACHE, ...next.cheek])[Math.round(a / CURVE_STEP)];
		const b = h.line === 'cheek' ? clamp(hit[1], Math.max(-10, other + 10), 52) : clamp(hit[1], -72, Math.min(0, other - 10));
		line[h.index] = [a, b];
		st.beard = { look: 'custom', custom: next };
		updateBeard();
	};
	const updateBeard = () => {
		const lines = beardLines();
		st.curves = lines ? beardCurves(lines) : null;
		for (const h of handles) {
			h.el.hidden = !lines;
			if (lines) h.at = onHead(lines[h.line][h.index], h.side);
		}
		if (st.mode === 'done') setHint(T.saved, lines ? T.beardSub : T.savedSub);
	};
	const saveBeard = () => {
		if (!st.data) return;
		st.data.beard = st.beard;
		dbPut('head', st.data).catch(() => null);
	};
	['cheek', 'neck'].forEach(line => [0, 1, 2].forEach(index => (line === 'neck' && index === 0 ? [1] : [1, -1]).forEach(side => {
		const el = document.createElement('div');
		el.className = 'handle';
		el.hidden = true;
		el.setAttribute('role', 'img');
		el.setAttribute('aria-label', T.beardPoint);
		const h = { el, line, index, side, at: null, active: false };
		el.addEventListener('pointerdown', e => {
			h.active = true;
			el.setPointerCapture(e.pointerId);
			e.preventDefault();
		});
		el.addEventListener('pointermove', e => {
			if (!h.active) return;
			const box = canvas.getBoundingClientRect();
			moveHandle(h, e.clientX - box.left, e.clientY - box.top);
		});
		['pointerup', 'pointercancel'].forEach(name => el.addEventListener(name, () => {
			if (!h.active) return;
			h.active = false;
			showLooks();
			saveBeard();
		}));
		$('view').append(el);
		handles.push(h);
	})));
	const showLooks = () => {
		const box = $('looks');
		box.hidden = false;
		const names = ['off', ...Object.keys(LOOKS), ...(st.beard.custom ? ['custom'] : [])];
		box.replaceChildren(...names.map(name => {
			const chip = Object.assign(document.createElement('button'), { textContent: T.looks[name] });
			chip.setAttribute('aria-pressed', String(st.beard.look === name));
			chip.addEventListener('click', () => {
				st.beard = { ...st.beard, look: name };
				updateBeard();
				showLooks();
				saveBeard();
			});
			return chip;
		}));
		const on = box.querySelector('[aria-pressed="true"]');
		if (on) box.scrollLeft = on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2;
	};
	const hideResult = () => {
		['share', 'eyes', 'looks'].forEach(id => {
			$(id).hidden = true;
		});
		$('bar').hidden = false;
		handles.forEach(h => {
			h.el.hidden = true;
		});
	};

	const showEyeChoice = () => {
		const box = $('eyes');
		box.hidden = false;
		box.replaceChildren(Object.assign(document.createElement('span'), { textContent: T.eyeColour }), ...Object.entries(EYE_COLOURS).map(([name, colour]) => {
			const dot = document.createElement('button');
			const c = (colour || st.eye.iris).map(v => Math.round(Math.min(1, v * 1.3) * 255));
			dot.style.background = `rgb(${c.join(',')})`;
			dot.setAttribute('aria-label', T[name]);
			dot.setAttribute('aria-pressed', String(st.eye.choice === name));
			dot.addEventListener('click', () => {
				st.eye.choice = name;
				if (st.data) {
					st.data.eye = st.eye;
					dbPut('head', st.data).catch(() => null);
				}
				showEyeChoice();
			});
			return dot;
		}));
	};

	// The head as one GLB file: shape, texture and eyes.
	const buildGlb = async () => {
		view.bakeEyes(eyesFor([1, 0, 0, 0, 1, 0, 0, 0, 1]));
		const picture = await createImageBitmap(await view.readAtlas());
		const flat = document.createElement('canvas');
		flat.width = ATLAS_W;
		flat.height = ATLAS_H;
		flat.getContext('2d').drawImage(picture, 0, 0);
		const jpeg = new Uint8Array(await (await new Promise(resolve => flat.toBlob(resolve, 'image/jpeg', 0.92))).arrayBuffer());
		const pos = new Float32Array(head.nr * 3);
		const nrm = new Float32Array(head.nr * 3);
		const uv = new Float32Array(head.nr * 2);
		for (const r of Array(head.nr).keys()) {
			for (const d of [0, 1, 2]) {
				pos[r * 3 + d] = P[head.rv[r] * 3 + d];
				nrm[r * 3 + d] = N[head.rv[r] * 3 + d];
			}
			uv[r * 2] = head.uv[r * 2];
			uv[r * 2 + 1] = 1 - head.uv[r * 2 + 1];
		}
		const range = (fn, start) => [0, 1, 2].map(d => pos.reduce((m, x, i) => (i % 3 === d ? fn(m, x) : m), start));
		const parts = [pos, nrm, uv, head.F, jpeg].map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
		const offsets = parts.reduce((list, part) => [...list, list[list.length - 1] + Math.ceil(part.length / 4) * 4], [0]);
		const json = {
			asset: { version: '2.0', generator: 'Bart Scan', copyright: 'Head model: ICT-FaceKit, USC Institute for Creative Technologies, MIT License' },
			scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'head' }],
			meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
			materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.75 }, doubleSided: true }],
			textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
			images: [{ bufferView: 4, mimeType: 'image/jpeg' }],
			accessors: [
				{ bufferView: 0, componentType: 5126, count: head.nr, type: 'VEC3', min: range(Math.min, 1e9), max: range(Math.max, -1e9) },
				{ bufferView: 1, componentType: 5126, count: head.nr, type: 'VEC3' },
				{ bufferView: 2, componentType: 5126, count: head.nr, type: 'VEC2' },
				{ bufferView: 3, componentType: 5123, count: head.F.length, type: 'SCALAR' },
			],
			bufferViews: parts.map((part, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: part.length, ...(i < 3 ? { target: 34962 } : i === 3 ? { target: 34963 } : {}) })),
			buffers: [{ byteLength: offsets[offsets.length - 1] }],
		};
		const text = new TextEncoder().encode(JSON.stringify(json));
		const textLength = Math.ceil(text.length / 4) * 4;
		const total = 12 + 8 + textLength + 8 + offsets[offsets.length - 1];
		const out = new Uint8Array(total);
		const head32 = new DataView(out.buffer);
		[0x46546c67, 2, total, textLength, 0x4e4f534a].forEach((x, i) => head32.setUint32(i * 4, x, true));
		out.fill(32, 20, 20 + textLength);
		out.set(text, 20);
		head32.setUint32(20 + textLength, offsets[offsets.length - 1], true);
		head32.setUint32(24 + textLength, 0x004e4942, true);
		parts.forEach((part, i) => out.set(part, 28 + textLength + offsets[i]));
		return out;
	};

	// In the app the file goes to the share menu of the phone, in the browser it is shared or saved.
	const shareHead = async () => {
		$('share').disabled = true;
		$('share').textContent = T.sharing;
		try {
			const bytes = await buildGlb();
			const name = `kopf-${new Date(st.data.date).toISOString().slice(0, 10)}.glb`;
			if (inApp()) {
				const SIZE = 768 * 1024;
				const total = Math.ceil(bytes.length / SIZE);
				for (const index of Array(total).keys()) {
					const part = bytes.subarray(index * SIZE, (index + 1) * SIZE);
					const data = await new Promise(resolve => {
						const reader = new FileReader();
						reader.onload = () => resolve(reader.result.split(',')[1]);
						reader.readAsDataURL(new Blob([part]));
					});
					post({ type: 'share', name, index, total, data });
				}
			} else {
				const file = new File([bytes], name, { type: 'model/gltf-binary' });
				if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
				else {
					const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
					link.click();
				}
			}
			$('share').textContent = T.share;
		} catch (err) {
			// closing the share menu is not an error
			$('share').textContent = err && err.name === 'AbortError' ? T.share : T.shareFailed;
		}
		$('share').disabled = false;
	};

	const onFace = (video, lm, now, expression) => {
		const [w, h] = st.source.size();
		const L = new Float32Array(468 * 3);
		for (const i of Array(468).keys()) {
			L[i * 3] = lm[i].x * w;
			L[i * 3 + 1] = -lm[i].y * h;
			L[i * 3 + 2] = -lm[i].z * w;
		}
		const ref = st.shape || head.B;
		const weights = st.shape ? st.fitW : head.ok;
		const pose = findPose(ref, L, weights, w, h, st.pose);
		const { R } = pose;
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
		st.stable = move.v < MAX_MOVE ? st.stable + 1 : 0;
		st.fast = move.v > MAX_MOVE * 2.5;

		const yaw = (Math.atan2(R[2], R[8]) * 180) / Math.PI;
		const pitch = (Math.atan2(R[5], R[8]) * 180) / Math.PI;

		if (!st.warp || !st.segm) return setHint(T.loading, T.frontSub);

		if (!st.shape) {
			if (Math.abs(yaw) > 9 || Math.abs(pitch) > 12 || st.stable < 3) return setHint(T.front, T.frontSub);
			st.shape = new Float32Array(head.B);
			st.fitW = new Float64Array(468).fill(1);
			st.portraitStart = now;
			return null;
		}

		// landmarks that face the camera count more, both for the pose and for the shape
		const wv = new Float64Array(468);
		for (const i of Array(468).keys()) {
			const f = Math.max(0, facing(pose.cam, st.shape, head.BN, i));
			wv[i] = f * f + 1e-3;
		}
		st.fitW = wv;

		// How well the fitted head matches the landmarks of this frame. Right after a fast move the
		// tracker lags behind the picture, painting then would put the picture in the wrong place.
		const fit = { sum: 0, w: 0 };
		const tmpFit = new Float32Array(3);
		for (const i of Array(468).keys()) {
			project(pose, st.shape, i, tmpFit);
			fit.sum += wv[i] * ((tmpFit[0] - L[i * 3]) ** 2 + (tmpFit[1] - L[i * 3 + 1]) ** 2);
			fit.w += wv[i];
		}
		st.resid = Math.sqrt(fit.sum / fit.w) / pose.s;
		st.residLog.push([Math.round(yaw), +(st.resid * 1000).toFixed(2), st.stable]);
		if (st.residLog.length > 200) st.residLog.shift();
		if (st.resid > MAX_FIT_ERROR) st.stable = 0;

		// Step 1, and later again for every frontal look: is this the best portrait so far?
		const first = st.portraitStart > 0;
		if (Math.abs(yaw) < 9 && Math.abs(pitch) < 13 && st.stable >= 1) {
			const { score, parts } = ratePortrait(video, L, expression, move.v, yaw, pitch);
			st.portraitCount += 1;
			if (score > 0.4 && lm.length > 477) sampleIris(video, lm, w, h);
			st.portraitLog.push([+score.toFixed(2), ...Object.values(parts).map(x => +x.toFixed(2))]);
			if (!st.portrait || score > st.portrait.score + (first ? 0.02 : 0.06)) {
				const kf = { ...takePicture(video, L, wv, w, h, now, 1280), portrait: true, score, pose, number: st.videoTime };
				if (st.portrait && st.portrait.photo) view.dropPhoto(st.portrait);
				st.portrait = kf;
				if (first) kf.gain = [1, 1, 1];
				usePicture(kf, true);
				return null;
			}
		}
		if (first) {
			const waited = now - st.portraitStart;
			const done = st.portrait && ((st.portraitCount >= PORTRAIT_PICTURES && st.portrait.score > PORTRAIT_GOOD) || waited > PORTRAIT_MAX_MS);
			if (!done) {
				$('pct').textContent = `${Math.min(99, Math.round(Math.max(Math.min(st.portraitCount / PORTRAIT_PICTURES, 0.9), waited / PORTRAIT_MAX_MS) * 100))} %`;
				return setHint(T.portrait, T.portraitSub);
			}
			st.portraitStart = 0;
			$('done').hidden = false;
		}

		if (facesMode()) {
			const sharp = Math.max(0.4, 1 - (move.v / MAX_MOVE) * 0.25 - (st.resid / MAX_FIT_ERROR) * 0.2);
			const ready = st.stable >= 1 && now - st.lastPaint > 110;
			const q = ready ? rateFaces(pose, w, h, false, sharp) : null;
			const gain = q ? q.reduce((sum, _, i) => sum + (better(q, i) ? 1 : 0), 0) : 0;
			if (gain < 60) {
				if (st.fast) setHint(T.slow, T.facesSub);
				else hintFromMissing();
				return null;
			}
			st.lastPaint = now;
			const shapes = !st.views.has(viewKey(pose)) && st.views.size < MAX_SHAPE_VIEWS;
			if (shapes) st.views.set(viewKey(pose), { L, wv, w, h, pose });
			usePicture({ ...takePicture(video, L, wv, w, h, now, 1024), pose, sharp }, shapes);
			return null;
		}

		const key = `${Math.round(yaw / VIEW_STEP)},${Math.round(pitch / VIEW_STEP)}`;
		const old = st.keyframes.get(key);
		const quality = st.resid + move.v;
		const wanted = old ? quality < old.quality * 0.6 : st.keyframes.size < MAX_KEYFRAMES;
		if (!wanted || st.stable < 2 || now - st.lastPaint < 80) {
			if (st.fast) setHint(T.slow, '');
			else hintFromMissing();
			return null;
		}
		st.lastPaint = now;
		const kf = { ...takePicture(video, L, wv, w, h, now, 768), quality, yaw, pitch, pose };
		if (old) view.dropPhoto(old);
		st.keyframes.set(key, kf);
		const shapes = !old && st.shapeViews < MAX_SHAPE_VIEWS;
		if (shapes) st.shapeViews += 1;
		usePicture(kf, shapes);
		return null;
	};

	// Camera with grid and filling head, one large and one small in the corner. A tap swaps them.
	const smallRect = (cw, ch, dpr, aspect) => {
		const sw = Math.round(Math.min(cw * 0.34, 170 * dpr));
		const sh = Math.round(Math.min(sw / aspect, ch * 0.45));
		return [cw - Math.round(sh * aspect) - Math.round(10 * dpr), ch - sh - Math.round(6 * dpr), Math.round(sh * aspect), sh];
	};
	const drawStage = () => {
		const { cw, ch, dpr } = view.begin();
		const all = [0, 0, cw, ch];
		if (st.mode === 'done') {
			const rot = rotYX(st.drag.yaw, st.drag.pitch);
			placeHandles(rot);
			return view.drawHeadView(all, rot, viewCenter(), false, eyesFor(rot), st.zoom, st.curves, dpr);
		}
		if (st.mode !== 'scan' || !st.hasLive || !st.source) return view.drawHeadView(all, st.rot, center, true, eyesFor(st.rot));
		const [w, h] = st.source.size();
		const aspect = w / h;
		if (!st.cameraBig) {
			view.drawHeadView(all, st.rot, center, true, eyesFor(st.rot));
			return view.drawCamera(smallRect(cw, ch, dpr, aspect), st.pose, w, h, false, facesMode());
		}
		const bw = Math.round(Math.min(cw, ch * aspect));
		const bh = Math.round(bw / aspect);
		view.drawCamera([Math.round((cw - bw) / 2), Math.round((ch - bh) / 2), bw, bh], st.pose, w, h, true, facesMode());
		return view.drawHeadView(smallRect(cw, ch, dpr, 0.8), st.rot, center, true, eyesFor(st.rot));
	};
	const swapViews = () => {
		st.cameraBig = !st.cameraBig;
		$('swap').textContent = st.cameraBig ? T.headBig : T.cameraBig;
		try {
			localStorage.setItem('scan.cameraBig', st.cameraBig ? '1' : '0');
		} catch (err) {
			// storage is optional
		}
	};

	const frame = () => {
		const stamp = st.mode === 'scan' && st.source ? st.source.stamp() : -1;
		if (st.mode === 'scan' && !st.face) setHint(`${T.loading} ${Math.round((st.loaded / Object.keys(ENGINE_FILES).length) * 100)} %`, T.frontSub);
		if (stamp >= 0 && stamp !== st.videoTime && st.face) {
			const video = st.source.grab();
			view.setLive(video);
			st.hasLive = true;
			st.videoTime = stamp;
			const now = performance.now();
			const res = st.face.detectForVideo(video, now);
			if (res.faceLandmarks && res.faceLandmarks.length > 0) onFace(video, res.faceLandmarks[0], now, res.faceBlendshapes && res.faceBlendshapes[0]);
			else {
				st.lastL = null;
				st.pose = null;
				st.stable = 0;
				setHint(T.noFace, T.noFaceSub);
			}
		}
		drawStage();
		requestAnimationFrame(frame);
	};

	const fingers = new Map();
	const pinch = { distance: 0, zoom: 1 };
	const spread = () => {
		const [a, b] = [...fingers.values()];
		return Math.hypot(a[0] - b[0], a[1] - b[1]);
	};
	canvas.addEventListener('pointerdown', e => {
		fingers.set(e.pointerId, [e.clientX, e.clientY]);
		canvas.setPointerCapture(e.pointerId);
		if (fingers.size === 2) Object.assign(pinch, { distance: spread(), zoom: st.zoom });
	});
	canvas.addEventListener('pointermove', e => {
		const last = fingers.get(e.pointerId);
		if (!last) return;
		fingers.set(e.pointerId, [e.clientX, e.clientY]);
		if (st.mode !== 'done') return;
		if (fingers.size >= 2) {
			st.zoom = clamp((pinch.zoom * spread()) / Math.max(1, pinch.distance), 1, 3.5);
			return;
		}
		st.drag.yaw += ((e.clientX - last[0]) * 0.008) / st.zoom;
		st.drag.pitch = clamp(st.drag.pitch + ((e.clientY - last[1]) * 0.008) / st.zoom, -1.2, 1.2);
	});
	['pointerup', 'pointercancel'].forEach(name => canvas.addEventListener(name, e => fingers.delete(e.pointerId)));
	canvas.addEventListener('wheel', e => {
		if (st.mode !== 'done') return;
		e.preventDefault();
		st.zoom = clamp(st.zoom * Math.exp(-e.deltaY * 0.002), 1, 3.5);
	}, { passive: false });

	$('swap').textContent = st.cameraBig ? T.headBig : T.cameraBig;
	$('swap').addEventListener('click', swapViews);
	canvas.addEventListener('click', () => st.mode === 'scan' && swapViews());
	$('start').addEventListener('click', () => start('pictures'));
	$('startFaces').textContent = T.startFaces;
	$('startFaces').addEventListener('click', () => start('faces'));
	$('share').textContent = T.share;
	$('share').addEventListener('click', shareHead);
	$('show').addEventListener('click', () => showSaved(saved));
	$('done').addEventListener('click', finish);
	$('again').addEventListener('click', () => {
		st.mode = 'intro';
		$('intro').classList.remove('off');
		hideResult();
		$('show').hidden = true;
	});
	requestAnimationFrame(frame);
	setTimeout(() => ensureEngine().catch(() => null), 50);
};

main();
