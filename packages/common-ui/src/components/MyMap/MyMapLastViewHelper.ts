// Pure logic for MyMap's persistLastViewKey (tested in Node, so no react-native imports).

export type MyMapLatLng = { lat: number; lng: number };
export type MyMapCamera = { center: MyMapLatLng; zoom: number; pitch: number };
export type MyMapSnapshot = { dataUrl: string; camera: MyMapCamera };
export type MyMapLastView = { camera: MyMapCamera; snapshot?: MyMapSnapshot };
export type MyMapInitialView = { center?: MyMapLatLng; zoom?: number; pitch?: number };

/** A picture is only used as placeholder when taken this close to where the map opens. */
const MAX_DISTANCE_METERS = 150;
const MAX_ZOOM_DIFFERENCE = 1.5;
const MAX_DATA_URL_LENGTH = 400_000;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function parseMyMapCamera(value: unknown): MyMapCamera | null {
	if (!isObj(value) || !isObj(value.center) || !isNum(value.zoom)) return null;
	const { lat, lng } = value.center;
	if (!isNum(lat) || !isNum(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
	return { center: { lat, lng }, zoom: value.zoom, pitch: isNum(value.pitch) ? value.pitch : 0 };
}

export function parseMyMapSnapshot(value: unknown): MyMapSnapshot | null {
	if (!isObj(value) || typeof value.dataUrl !== 'string') return null;
	if (!value.dataUrl.startsWith('data:image/jpeg;base64,') || value.dataUrl.length > MAX_DATA_URL_LENGTH) return null;
	const camera = parseMyMapCamera(value.camera);
	return camera ? { dataUrl: value.dataUrl, camera } : null;
}

export function parseMyMapLastView(raw: string | null | undefined): MyMapLastView | null {
	try {
		const data: unknown = raw ? JSON.parse(raw) : null;
		const camera = isObj(data) ? parseMyMapCamera(data.camera) : null;
		if (!isObj(data) || !camera) return null;
		const snapshot = parseMyMapSnapshot(data.snapshot);
		return snapshot ? { camera, snapshot } : { camera };
	} catch {
		return null;
	}
}

export function getDistanceMeters(a: MyMapLatLng, b: MyMapLatLng): number {
	const rad = (deg: number) => (deg * Math.PI) / 180;
	const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
	return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A screen passing initialCenter keeps control. Otherwise the map opens exactly like it was left. */
export function resolveMyMapInitialView(explicit: MyMapInitialView, lastView: MyMapLastView | null): MyMapInitialView {
	return explicit.center || !lastView ? explicit : { ...lastView.camera };
}

/** True when the picture matches where the map opens (or will open next time). */
export function isSnapshotNearView(snapshot: MyMapSnapshot, view: MyMapInitialView): boolean {
	if (!view.center || getDistanceMeters(snapshot.camera.center, view.center) > MAX_DISTANCE_METERS) return false;
	return view.zoom === undefined || Math.abs(snapshot.camera.zoom - view.zoom) <= MAX_ZOOM_DIFFERENCE;
}
