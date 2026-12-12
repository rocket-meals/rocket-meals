// Pure logic for MyMap's persistLastViewKey (tested in Node, so no react-native imports).

export type MyMapCamera = { center: { lat: number; lng: number }; zoom: number; pitch: number };
export type MyMapInitialView = { center?: { lat: number; lng: number }; zoom?: number; pitch?: number };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Reads a camera from the stored JSON or a `MapCameraChanged` message. */
export function parseMyMapCamera(value: unknown): MyMapCamera | null {
	if (!isObj(value) || !isObj(value.center) || !isNum(value.zoom)) return null;
	const { lat, lng } = value.center;
	if (!isNum(lat) || !isNum(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
	return { center: { lat, lng }, zoom: value.zoom, pitch: isNum(value.pitch) ? value.pitch : 0 };
}

export function parseMyMapCameraJson(raw: string | null | undefined): MyMapCamera | null {
	try {
		return raw ? parseMyMapCamera(JSON.parse(raw)) : null;
	} catch {
		return null;
	}
}

/** A screen passing initialCenter keeps control. Otherwise the map opens exactly like it was left. */
export function resolveMyMapInitialView(explicit: MyMapInitialView, stored: MyMapCamera | null): MyMapInitialView {
	return explicit.center || !stored ? explicit : { ...stored };
}
