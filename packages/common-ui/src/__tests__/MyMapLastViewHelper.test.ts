import {
	getDistanceMeters,
	getMyMapLastViewStorageName,
	getPlaceholderSnapshot,
	parseMyMapCamera,
	parseMyMapLastView,
	resolveMyMapInitialView,
	shouldStoreSnapshot,
	type MyMapCamera,
	type MyMapLastView,
} from '../components/MyMap/MyMapLastViewHelper';

const OSNABRUECK: MyMapCamera = { center: { lat: 52.2799, lng: 8.0472 }, zoom: 16, pitch: 20, bearing: 0 };
const DATA_URL = 'data:image/jpeg;base64,AAAA';

const lastView = (overrides: Partial<MyMapLastView> = {}): MyMapLastView => ({
	camera: OSNABRUECK,
	snapshot: { dataUrl: DATA_URL, camera: OSNABRUECK },
	savedAt: 1,
	...overrides,
});

describe('parseMyMapLastView', () => {
	it('round trips a stored view', () => {
		expect(parseMyMapLastView(JSON.stringify(lastView()))).toEqual(lastView());
	});

	it('returns null for missing, broken or incomplete data', () => {
		expect(parseMyMapLastView(null)).toBeNull();
		expect(parseMyMapLastView('{oops')).toBeNull();
		expect(parseMyMapLastView(JSON.stringify({ camera: { center: { lat: 1 }, zoom: 3 } }))).toBeNull();
		expect(parseMyMapLastView(JSON.stringify({ camera: { center: { lat: 100, lng: 0 }, zoom: 3 } }))).toBeNull();
	});

	it('drops a snapshot that is not an image data url', () => {
		const parsed = parseMyMapLastView(JSON.stringify(lastView({ snapshot: { dataUrl: 'javascript:alert(1)', camera: OSNABRUECK } })));
		expect(parsed?.snapshot).toBeUndefined();
		expect(parsed?.camera).toEqual(OSNABRUECK);
	});

	it('defaults pitch and bearing', () => {
		expect(parseMyMapCamera({ center: { lat: 1, lng: 2 }, zoom: 3 })).toEqual({ center: { lat: 1, lng: 2 }, zoom: 3, pitch: 0, bearing: 0 });
	});
});

describe('resolveMyMapInitialView', () => {
	it('keeps an explicit center', () => {
		const explicit = { center: { lat: 1, lng: 2 }, zoom: 17 };
		expect(resolveMyMapInitialView(explicit, lastView())).toBe(explicit);
	});

	it('uses the stored camera as a whole when no center is given', () => {
		expect(resolveMyMapInitialView({ zoom: 17, pitch: 45 }, lastView())).toEqual({ center: OSNABRUECK.center, zoom: 16, pitch: 20 });
		expect(resolveMyMapInitialView({}, lastView())).toEqual({ center: OSNABRUECK.center, zoom: 16, pitch: 20 });
	});

	it('changes nothing without a stored view', () => {
		expect(resolveMyMapInitialView({ zoom: 5 }, null)).toEqual({ zoom: 5 });
	});
});

describe('getPlaceholderSnapshot', () => {
	it('shows the picture near the opening position', () => {
		expect(getPlaceholderSnapshot(lastView(), { center: { lat: 52.2803, lng: 8.0475 }, zoom: 16.5 })?.dataUrl).toBe(DATA_URL);
	});

	it('hides the picture when the map opens elsewhere or much closer', () => {
		expect(getPlaceholderSnapshot(lastView(), { center: { lat: 52.3, lng: 8.0472 } })).toBeNull();
		expect(getPlaceholderSnapshot(lastView(), { center: OSNABRUECK.center, zoom: 19 })).toBeNull();
		expect(getPlaceholderSnapshot(lastView(), {})).toBeNull();
		expect(getPlaceholderSnapshot(null, { center: OSNABRUECK.center })).toBeNull();
	});
});

describe('shouldStoreSnapshot', () => {
	const far = { dataUrl: DATA_URL, camera: { ...OSNABRUECK, center: { lat: 52.3, lng: 8.1 } } };

	it('always stores when the map opens at the stored camera', () => {
		expect(shouldStoreSnapshot(far, null)).toBe(true);
	});

	it('only stores pictures near a fixed opening position', () => {
		expect(shouldStoreSnapshot(far, { center: OSNABRUECK.center })).toBe(false);
		expect(shouldStoreSnapshot({ dataUrl: DATA_URL, camera: OSNABRUECK }, { center: OSNABRUECK.center })).toBe(true);
	});
});

describe('helpers', () => {
	it('measures distances', () => {
		expect(getDistanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111_195, -2);
	});

	it('builds safe storage names', () => {
		expect(getMyMapLastViewStorageName('record/screen 1')).toBe('mymap_last_view_record_screen_1');
	});
});
