import { parseMyMapCameraJson, resolveMyMapInitialView, type MyMapCamera } from '../components/MyMap/MyMapLastViewHelper';

const CAMERA: MyMapCamera = { center: { lat: 52.2799, lng: 8.0472 }, zoom: 16, pitch: 20 };

describe('MyMapLastViewHelper', () => {
	it('parses a stored camera and rejects broken data', () => {
		expect(parseMyMapCameraJson(JSON.stringify(CAMERA))).toEqual(CAMERA);
		expect(parseMyMapCameraJson(JSON.stringify({ center: { lat: 1, lng: 2 }, zoom: 3 }))).toEqual({ center: { lat: 1, lng: 2 }, zoom: 3, pitch: 0 });
		expect(parseMyMapCameraJson('{oops')).toBeNull();
		expect(parseMyMapCameraJson(null)).toBeNull();
		expect(parseMyMapCameraJson(JSON.stringify({ center: { lat: 100, lng: 0 }, zoom: 3 }))).toBeNull();
	});

	it('opens at the stored camera only without an explicit center', () => {
		const explicit = { center: { lat: 1, lng: 2 }, zoom: 17 };
		expect(resolveMyMapInitialView(explicit, CAMERA)).toBe(explicit);
		expect(resolveMyMapInitialView({ zoom: 17 }, CAMERA)).toEqual(CAMERA);
		expect(resolveMyMapInitialView({ zoom: 5 }, null)).toEqual({ zoom: 5 });
	});
});
