/**
 * Pure logic for remembering the last map view between app starts.
 *
 * The map reports its camera (`MapCameraChanged`) and, on request, a small JPEG picture of
 * what it currently shows (`MapSnapshot`). Both are stored per map (persist key). On the next
 * start the map opens at the stored camera and the picture is shown as a placeholder until the
 * real map has loaded, so the user sees their area immediately instead of an empty screen.
 *
 * This file must not import react-native: it is tested in Node by the common-ui Jest suite.
 */

export type MyMapLatLng = { lat: number; lng: number };

export interface MyMapCamera {
	center: MyMapLatLng;
	zoom: number;
	pitch: number;
	bearing: number;
}

export interface MyMapSnapshot {
	/** `data:image/jpeg;base64,...` */
	dataUrl: string;
	/** Camera the picture was taken at. */
	camera: MyMapCamera;
}

export interface MyMapLastView {
	camera: MyMapCamera;
	snapshot?: MyMapSnapshot;
	/** Epoch milliseconds of the last save. */
	savedAt: number;
}

/** Message tags sent by the map HTML. */
export const MY_MAP_CAMERA_CHANGED_TAG = 'MapCameraChanged';
export const MY_MAP_SNAPSHOT_TAG = 'MapSnapshot';

/** Snapshot request understood by the map HTML (`{ requestSnapshot: ... }`). */
export const MY_MAP_SNAPSHOT_REQUEST = { maxWidth: 480, quality: 0.6 } as const;

/** A picture is only shown as placeholder when it was taken this close to where the map opens. */
export const MY_MAP_SNAPSHOT_MAX_DISTANCE_METERS = 150;
/** ... and at a similar zoom level (only checked when the opening zoom is known). */
export const MY_MAP_SNAPSHOT_MAX_ZOOM_DIFFERENCE = 1.5;

/** Bigger pictures are not stored (keeps localStorage and the cache file small). */
export const MY_MAP_SNAPSHOT_MAX_DATA_URL_LENGTH = 400_000;

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function parseLatLng(value: unknown): MyMapLatLng | null {
	if (!isRecord(value)) return null;
	const { lat, lng } = value;
	if (!isFiniteNumber(lat) || !isFiniteNumber(lng)) return null;
	if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
	return { lat, lng };
}

/** Reads a camera from a stored object or a `MapCameraChanged` message. */
export function parseMyMapCamera(value: unknown): MyMapCamera | null {
	if (!isRecord(value)) return null;
	const center = parseLatLng(value.center);
	if (!center || !isFiniteNumber(value.zoom)) return null;
	return {
		center,
		zoom: value.zoom,
		pitch: isFiniteNumber(value.pitch) ? value.pitch : 0,
		bearing: isFiniteNumber(value.bearing) ? value.bearing : 0,
	};
}

function isJpegOrPngDataUrl(value: unknown): value is string {
	return (
		typeof value === 'string' &&
		value.length <= MY_MAP_SNAPSHOT_MAX_DATA_URL_LENGTH &&
		(value.startsWith('data:image/jpeg;base64,') || value.startsWith('data:image/png;base64,'))
	);
}

/** Reads a snapshot from a stored object or a `MapSnapshot` message. */
export function parseMyMapSnapshot(value: unknown): MyMapSnapshot | null {
	if (!isRecord(value) || !isJpegOrPngDataUrl(value.dataUrl)) return null;
	const camera = parseMyMapCamera(value.camera);
	if (!camera) return null;
	return { dataUrl: value.dataUrl, camera };
}

/** Parses the stored JSON. Anything unexpected yields `null` (the map then opens as before). */
export function parseMyMapLastView(raw: string | null | undefined): MyMapLastView | null {
	if (!raw) return null;
	try {
		const data: unknown = JSON.parse(raw);
		if (!isRecord(data)) return null;
		const camera = parseMyMapCamera(data.camera);
		if (!camera) return null;
		const snapshot = parseMyMapSnapshot(data.snapshot);
		return {
			camera,
			...(snapshot ? { snapshot } : {}),
			savedAt: isFiniteNumber(data.savedAt) ? data.savedAt : 0,
		};
	} catch {
		return null;
	}
}

/** Great circle distance in meters. */
export function getDistanceMeters(a: MyMapLatLng, b: MyMapLatLng): number {
	const earthRadius = 6_371_000;
	const toRad = (deg: number) => (deg * Math.PI) / 180;
	const dLat = toRad(b.lat - a.lat);
	const dLng = toRad(b.lng - a.lng);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
	return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface MyMapInitialView {
	center?: MyMapLatLng;
	zoom?: number;
	pitch?: number;
}

/**
 * Where the map opens. A screen that passes `initialCenter` keeps full control. Otherwise the
 * stored camera is used as a whole (center, zoom and pitch), so the map looks exactly like when
 * the user left it. An explicit zoom/pitch is then only the default for a first start.
 */
export function resolveMyMapInitialView(explicit: MyMapInitialView, lastView: MyMapLastView | null): MyMapInitialView {
	if (explicit.center || !lastView) {
		return explicit;
	}
	return {
		center: lastView.camera.center,
		zoom: lastView.camera.zoom,
		pitch: lastView.camera.pitch,
	};
}

/** True when the picture was taken close enough to where the map opens to be a good placeholder. */
export function isSnapshotNearView(snapshot: MyMapSnapshot, view: MyMapInitialView): boolean {
	if (!view.center) return false;
	if (getDistanceMeters(snapshot.camera.center, view.center) > MY_MAP_SNAPSHOT_MAX_DISTANCE_METERS) return false;
	if (view.zoom !== undefined && Math.abs(snapshot.camera.zoom - view.zoom) > MY_MAP_SNAPSHOT_MAX_ZOOM_DIFFERENCE) return false;
	return true;
}

/** The picture to show while the map loads, or `null`. */
export function getPlaceholderSnapshot(lastView: MyMapLastView | null, view: MyMapInitialView): MyMapSnapshot | null {
	const snapshot = lastView?.snapshot;
	if (!snapshot) return null;
	return isSnapshotNearView(snapshot, view) ? snapshot : null;
}

/**
 * Whether a new picture should replace the stored one.
 *
 * A screen that always opens at a fixed place (it passes `initialCenter`, e.g. the selected
 * canteen) only keeps pictures taken near that place, so the placeholder matches the next start
 * even when the user panned away. A screen that opens at the stored camera keeps the latest one.
 */
export function shouldStoreSnapshot(snapshot: MyMapSnapshot, fixedInitialView: MyMapInitialView | null): boolean {
	if (!fixedInitialView?.center) return true;
	return getDistanceMeters(snapshot.camera.center, fixedInitialView.center) <= MY_MAP_SNAPSHOT_MAX_DISTANCE_METERS;
}

/** Storage key / file name part, only safe characters. */
export function getMyMapLastViewStorageName(persistKey: string): string {
	const safe = Array.from(persistKey)
		.map((char) => (/[a-zA-Z0-9_-]/.test(char) ? char : '_'))
		.join('');
	return `mymap_last_view_${safe}`;
}
