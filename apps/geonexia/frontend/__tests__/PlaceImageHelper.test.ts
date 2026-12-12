jest.mock('repo-depkit-common-ui', () => ({ getStorageItem: jest.fn(async () => null), setStorageItem: jest.fn(async () => undefined) }));

import { normalizeCardBackdropMode, pickBestPage } from '../helpers/PlaceImageHelper';

describe('PlaceImageHelper', () => {
	it('maps stored backdrop modes, including the removed satellite mode', () => {
		expect(normalizeCardBackdropMode('satellite')).toBe('map');
		expect(normalizeCardBackdropMode('map')).toBe('map');
		expect(normalizeCardBackdropMode('drawn')).toBe('drawn');
		expect(normalizeCardBackdropMode(undefined)).toBe('photo');
	});

	it('prefers an article matching the route name and skips maps and coats of arms', () => {
		const pages = [
			{ pageid: 1, title: 'Bramsche', pageimage: 'Wappen_Bramsche.svg', thumbnail: { source: 'a', width: 1, height: 1 }, coordinates: [{ lat: 52.4, lon: 7.98 }] },
			{ pageid: 2, title: 'Kirche', pageimage: 'Kirche.jpg', thumbnail: { source: 'b', width: 1, height: 1 }, coordinates: [{ lat: 52.401, lon: 7.981 }] },
			{ pageid: 3, title: 'Burgwald (Bramsche)', pageimage: 'Burgwald.jpg', thumbnail: { source: 'c', width: 1, height: 1 }, coordinates: [{ lat: 52.42, lon: 7.99 }] },
		];
		expect(pickBestPage(pages, 52.4, 7.98, 'Burgwald')?.pageid).toBe(3);
		expect(pickBestPage(pages, 52.4, 7.98, 'Runde')?.pageid).toBe(2);
		expect(pickBestPage([pages[0]], 52.4, 7.98)).toBeNull();
	});
});
