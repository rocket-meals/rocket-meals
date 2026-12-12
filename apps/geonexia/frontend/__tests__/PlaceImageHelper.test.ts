jest.mock('repo-depkit-common-ui', () => ({ getStorageItem: jest.fn(async () => null), setStorageItem: jest.fn(async () => undefined) }));

import { latToTileY, layoutSatelliteTiles, lngToTileX, pickBestPage, tileXToLng, tileYToLat } from '../helpers/PlaceImageHelper';

describe('PlaceImageHelper', () => {
	it('converts tile coordinates back and forth', () => {
		const z = 14;
		const x = lngToTileX(8.047, z);
		const y = latToTileY(52.279, z);
		expect(tileXToLng(x, z)).toBeCloseTo(8.047, 6);
		expect(tileYToLat(y, z)).toBeCloseTo(52.279, 6);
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

	it('covers the whole box with satellite tiles', () => {
		const lngScale = Math.cos((52.28 * Math.PI) / 180);
		const scale = 20000; // px per projected degree
		const minX = 8.04 * lngScale;
		const minY = -52.29;
		const toScreen = (lat: number, lng: number) => ({ x: (lng * lngScale - minX) * scale, y: (-lat - minY) * scale });
		const fromScreen = (x: number, y: number) => ({ lng: (x / scale + minX) / lngScale, lat: -(y / scale + minY) });
		const tiles = layoutSatelliteTiles({ width: 360, height: 140, pixelsPerDegreeLng: scale * lngScale, toScreen, fromScreen });
		expect(tiles.length).toBeGreaterThan(0);
		expect(Math.min(...tiles.map((t) => t.left))).toBeLessThanOrEqual(0);
		expect(Math.min(...tiles.map((t) => t.top))).toBeLessThanOrEqual(0);
		expect(Math.max(...tiles.map((t) => t.left + t.width))).toBeGreaterThanOrEqual(360);
		expect(Math.max(...tiles.map((t) => t.top + t.height))).toBeGreaterThanOrEqual(140);
		expect(tiles[0].url).toContain('s2cloudless_3857');
	});
});
