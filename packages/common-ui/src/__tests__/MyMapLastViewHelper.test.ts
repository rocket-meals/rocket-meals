import { getDistanceMeters, isSnapshotNearView, parseMyMapLastView, resolveMyMapInitialView, type MyMapCamera } from '../components/MyMap/MyMapLastViewHelper';

const CAMERA: MyMapCamera = { center: { lat: 52.2799, lng: 8.0472 }, zoom: 16, pitch: 20 };
const SNAPSHOT = { dataUrl: 'data:image/jpeg;base64,AAAA', camera: CAMERA };

describe('MyMapLastViewHelper', () => {
	it('parses a stored view and rejects broken data', () => {
		expect(parseMyMapLastView(JSON.stringify({ camera: CAMERA, snapshot: SNAPSHOT }))).toEqual({ camera: CAMERA, snapshot: SNAPSHOT });
		expect(parseMyMapLastView(JSON.stringify({ camera: CAMERA, snapshot: { ...SNAPSHOT, dataUrl: 'javascript:x' } }))).toEqual({ camera: CAMERA });
		expect(parseMyMapLastView('{oops')).toBeNull();
		expect(parseMyMapLastView(JSON.stringify({ camera: { center: { lat: 100, lng: 0 }, zoom: 3 } }))).toBeNull();
	});

	it('opens at the stored camera only without an explicit center', () => {
		const explicit = { center: { lat: 1, lng: 2 }, zoom: 17 };
		expect(resolveMyMapInitialView(explicit, { camera: CAMERA })).toBe(explicit);
		expect(resolveMyMapInitialView({ zoom: 17 }, { camera: CAMERA })).toEqual(CAMERA);
		expect(resolveMyMapInitialView({ zoom: 5 }, null)).toEqual({ zoom: 5 });
	});

	it('uses a picture only near the opening position and zoom', () => {
		expect(isSnapshotNearView(SNAPSHOT, { center: { lat: 52.2803, lng: 8.0475 }, zoom: 16.5 })).toBe(true);
		expect(isSnapshotNearView(SNAPSHOT, { center: { lat: 52.3, lng: 8.0472 } })).toBe(false);
		expect(isSnapshotNearView(SNAPSHOT, { center: CAMERA.center, zoom: 19 })).toBe(false);
		expect(isSnapshotNearView(SNAPSHOT, {})).toBe(false);
	});

	it('measures distances', () => {
		expect(getDistanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111_195, -2);
	});
});
