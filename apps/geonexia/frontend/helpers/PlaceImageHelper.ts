import { getStorageItem, setStorageItem } from 'repo-depkit-common-ui';
import { StringHelper } from 'repo-depkit-common';

/**
 * PlaceImageHelper – finds a real, freely licensed photo for the place of a
 * route or activity and provides satellite tiles as a fallback backdrop for
 * the activity and route cards.
 *
 * Sources (both legally usable with visible attribution):
 *  - Photo: the lead image of the nearest Wikipedia article (Wikipedia
 *    geosearch, only images under a free license, `pilicense=free`). Author
 *    and license come from the file's Wikimedia Commons metadata and must be
 *    shown next to the image.
 *  - Satellite: "Sentinel-2 cloudless 2016" by EOX IT Services GmbH, released
 *    under CC BY 4.0 (https://cloudless.eox.at). Later years are
 *    non-commercial only, so only the 2016 layer may be used.
 *
 * Only the rounded centre of a route (about 100 m precision) is sent to
 * Wikipedia. Results (including "nothing found") are cached on the device.
 */

export type CardBackdropMode = 'photo' | 'satellite' | 'drawn';

export type PlacePhoto = {
	/** Thumbnail URL of the image. */
	url: string;
	/** Title of the Wikipedia article the image belongs to. */
	articleTitle: string;
	/** Author of the image, as plain text. */
	author: string;
	/** Short license name, e.g. "CC BY-SA 4.0". */
	license: string;
};

type CachedPhotoEntry = { photo: PlacePhoto | null; checkedAt: number };

type GeoSearchPage = {
	pageid: number;
	title: string;
	index?: number;
	pageimage?: string;
	thumbnail?: { source: string; width: number; height: number };
	coordinates?: { lat: number; lon: number }[];
};

/** Search radius around the route centre. */
const SEARCH_RADIUS_M = 3000;
/** How long a "no photo found" result is trusted before searching again. */
const NEGATIVE_CACHE_MS = 14 * 24 * 60 * 60 * 1000;
const THUMB_WIDTH = 800;
const STORAGE_PREFIX = 'geonexia_place_photo_v1_';
const FETCH_TIMEOUT_MS = 8000;
const API_USER_AGENT = 'Geonexia/1.0 (https://rocket-meals.de)';

/** File names that are rarely a nice picture of the place (maps, coats of arms, logos, diagrams). */
const UNSUITABLE_FILE_PATTERN = /(wappen|coat[_ ]of[_ ]arms|karte|[_ ]map|locator|lageplan|grundriss|logo|flag|flagge|diagram|\.svg$|\.tif|\.gif$)/i;

/** Satellite tile service, Sentinel-2 cloudless 2016 (CC BY 4.0) in Web Mercator. */
export const SATELLITE_TILE_URL_TEMPLATE = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg';
export const SATELLITE_MAX_ZOOM = 15;
export const SATELLITE_MIN_ZOOM = 3;

/** In-memory state shared by all cards (no module level `let`). */
class PlacePhotoCache {
	static readonly memory = new Map<string, PlacePhoto | null>();
	static readonly pending = new Map<string, Promise<PlacePhoto | null>>();
}

function roundCoord(value: number): string {
	return value.toFixed(3);
}

function cacheKey(lat: number, lng: number, name: string | undefined, language: string): string {
	const nameKey = (name ?? '').trim().toLowerCase();
	return `${STORAGE_PREFIX}${language}_${roundCoord(lat)}_${roundCoord(lng)}_${nameKey}`;
}

function stripHtml(html: string): string {
	const withoutTags = StringHelper.replaceAllWithOptions({ str: html, find: '<[^>]*>', replace: '' });
	return StringHelper.replaceAllWithOptions({ str: withoutTags, find: '\\s+', replace: ' ' }).trim();
}

async function fetchJson<T>(url: string): Promise<T | null> {
	const controller = typeof AbortController === 'undefined' ? null : new AbortController();
	const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
	try {
		const response = await fetch(url, { headers: { 'Api-User-Agent': API_USER_AGENT }, signal: controller?.signal });
		if (!response.ok) return null;
		return (await response.json()) as T;
	} catch {
		return null;
	} finally {
		if (timer) clearTimeout(timer);
	}
}

function distanceSquared(page: GeoSearchPage, lat: number, lng: number): number {
	const coord = page.coordinates?.[0];
	if (!coord) return Number.MAX_VALUE;
	const dLat = coord.lat - lat;
	const dLng = (coord.lon - lng) * Math.cos((lat * Math.PI) / 180);
	return dLat * dLat + dLng * dLng;
}

/** Picks the best article: one matching the route name first, otherwise the nearest one with a suitable image. */
export function pickBestPage(pages: GeoSearchPage[], lat: number, lng: number, name?: string): GeoSearchPage | null {
	const usable = pages.filter((page) => !!page.thumbnail?.source && !!page.pageimage && !UNSUITABLE_FILE_PATTERN.test(page.pageimage));
	if (usable.length === 0) return null;
	const needle = (name ?? '').trim().toLowerCase();
	const byName = needle.length >= 3 ? usable.find((page) => page.title.toLowerCase().includes(needle) || needle.includes(page.title.toLowerCase())) : undefined;
	if (byName) return byName;
	return [...usable].sort((a, b) => distanceSquared(a, lat, lng) - distanceSquared(b, lat, lng))[0] ?? null;
}

async function loadAttribution(host: string, fileName: string): Promise<{ author: string; license: string } | null> {
	type ImageInfoResponse = {
		query?: { pages?: Record<string, { imageinfo?: { extmetadata?: Record<string, { value?: string }> }[] }> };
	};
	const url = `https://${host}/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|LicenseShortName&titles=${encodeURIComponent(`File:${fileName}`)}`;
	const data = await fetchJson<ImageInfoResponse>(url);
	const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
	const meta = pages[0]?.imageinfo?.[0]?.extmetadata;
	const license = stripHtml(meta?.LicenseShortName?.value ?? '');
	const author = stripHtml(meta?.Artist?.value ?? '');
	if (!license) return null;
	return { author: author || 'Wikimedia Commons', license };
}

async function searchPhoto(lat: number, lng: number, name: string | undefined, language: string): Promise<PlacePhoto | null> {
	type GeoSearchResponse = { query?: { pages?: Record<string, GeoSearchPage> } };
	const host = `${language === 'de' ? 'de' : 'en'}.wikipedia.org`;
	const coord = `${roundCoord(lat)}|${roundCoord(lng)}`;
	const url =
		`https://${host}/w/api.php?action=query&format=json&origin=*&generator=geosearch&ggscoord=${encodeURIComponent(coord)}` +
		`&ggsradius=${SEARCH_RADIUS_M}&ggslimit=20&prop=pageimages|coordinates&piprop=thumbnail|name&pithumbsize=${THUMB_WIDTH}&pilicense=free&colimit=20`;
	const data = await fetchJson<GeoSearchResponse>(url);
	if (!data) throw new Error('place photo search failed');
	const pages = data.query?.pages ? Object.values(data.query.pages) : [];
	const best = pickBestPage(pages, lat, lng, name);
	if (!best?.thumbnail || !best.pageimage) return null;
	const attribution = await loadAttribution(host, best.pageimage);
	// Without a known license the image must not be shown.
	if (!attribution) return null;
	return { url: best.thumbnail.source, articleTitle: best.title, author: attribution.author, license: attribution.license };
}

async function readCached(key: string): Promise<CachedPhotoEntry | null> {
	try {
		const raw = await getStorageItem(key);
		if (!raw) return null;
		const entry = JSON.parse(raw) as CachedPhotoEntry;
		if (!entry.photo && Date.now() - entry.checkedAt > NEGATIVE_CACHE_MS) return null;
		return entry;
	} catch {
		return null;
	}
}

/**
 * Returns a freely licensed photo of the place around the given centre, or
 * null when there is none. Results are cached in memory and on disk.
 */
export function loadPlacePhoto(lat: number, lng: number, name: string | undefined, language: string): Promise<PlacePhoto | null> {
	const key = cacheKey(lat, lng, name, language);
	if (PlacePhotoCache.memory.has(key)) return Promise.resolve(PlacePhotoCache.memory.get(key) ?? null);
	const running = PlacePhotoCache.pending.get(key);
	if (running) return running;

	const task = (async () => {
		const cached = await readCached(key);
		if (cached) {
			PlacePhotoCache.memory.set(key, cached.photo);
			return cached.photo;
		}
		try {
			const photo = await searchPhoto(lat, lng, name, language);
			PlacePhotoCache.memory.set(key, photo);
			await setStorageItem(key, JSON.stringify({ photo, checkedAt: Date.now() } satisfies CachedPhotoEntry));
			return photo;
		} catch {
			// Network problem: do not cache, try again next time.
			return null;
		} finally {
			PlacePhotoCache.pending.delete(key);
		}
	})();
	PlacePhotoCache.pending.set(key, task);
	return task;
}

/** Synchronous lookup of an already loaded photo (avoids a flash on remount). */
export function getLoadedPlacePhoto(lat: number, lng: number, name: string | undefined, language: string): PlacePhoto | null | undefined {
	const key = cacheKey(lat, lng, name, language);
	return PlacePhotoCache.memory.has(key) ? (PlacePhotoCache.memory.get(key) ?? null) : undefined;
}

// ─── Satellite tiles ─────────────────────────────────────────────────────────

export type TileRect = { key: string; url: string; left: number; top: number; width: number; height: number };

/** Longitude of the left edge of tile column x at zoom z. */
export function tileXToLng(x: number, z: number): number {
	return (x / 2 ** z) * 360 - 180;
}

/** Latitude of the top edge of tile row y at zoom z (Web Mercator). */
export function tileYToLat(y: number, z: number): number {
	const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
	return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

export function lngToTileX(lng: number, z: number): number {
	return ((lng + 180) / 360) * 2 ** z;
}

export function latToTileY(lat: number, z: number): number {
	const rad = (lat * Math.PI) / 180;
	return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z;
}

/**
 * Lays out satellite tiles so they cover a box of width × height pixels.
 * `toScreen` maps lat/lng to box pixels (the same mapping the route uses),
 * `pixelsPerDegreeLng` is the horizontal scale of that mapping.
 */
export function layoutSatelliteTiles(options: {
	width: number;
	height: number;
	pixelsPerDegreeLng: number;
	fromScreen: (x: number, y: number) => { lat: number; lng: number };
	toScreen: (lat: number, lng: number) => { x: number; y: number };
}): TileRect[] {
	const { width, height, pixelsPerDegreeLng, fromScreen, toScreen } = options;
	if (width <= 0 || height <= 0 || !Number.isFinite(pixelsPerDegreeLng) || pixelsPerDegreeLng <= 0) return [];
	// Pick the zoom whose tiles are drawn at roughly 256 px or more (sharp on retina screens).
	const idealZoom = Math.log2((pixelsPerDegreeLng * 360) / 256);
	const zoom = Math.max(SATELLITE_MIN_ZOOM, Math.min(SATELLITE_MAX_ZOOM, Math.ceil(idealZoom)));
	const topLeft = fromScreen(0, 0);
	const bottomRight = fromScreen(width, height);
	const minX = Math.floor(lngToTileX(topLeft.lng, zoom));
	const maxX = Math.floor(lngToTileX(bottomRight.lng, zoom));
	const minY = Math.floor(latToTileY(topLeft.lat, zoom));
	const maxY = Math.floor(latToTileY(bottomRight.lat, zoom));
	if (maxX - minX > 8 || maxY - minY > 8) return [];
	const tiles: TileRect[] = [];
	for (const x of Array.from({ length: maxX - minX + 1 }, (_, i) => minX + i)) {
		for (const y of Array.from({ length: maxY - minY + 1 }, (_, i) => minY + i)) {
			const a = toScreen(tileYToLat(y, zoom), tileXToLng(x, zoom));
			const b = toScreen(tileYToLat(y + 1, zoom), tileXToLng(x + 1, zoom));
			const url = StringHelper.replaceAllLiteralWithOptions({
				str: StringHelper.replaceAllLiteralWithOptions({
					str: StringHelper.replaceAllLiteralWithOptions({ str: SATELLITE_TILE_URL_TEMPLATE, find: '{z}', replace: String(zoom) }),
					find: '{x}',
					replace: String(x),
				}),
				find: '{y}',
				replace: String(y),
			});
			// Round outwards by half a pixel so neighbouring tiles never show a seam.
			tiles.push({ key: `${zoom}/${x}/${y}`, url, left: Math.floor(a.x) - 0.5, top: Math.floor(a.y) - 0.5, width: Math.ceil(b.x - a.x) + 1, height: Math.ceil(b.y - a.y) + 1 });
		}
	}
	return tiles;
}
