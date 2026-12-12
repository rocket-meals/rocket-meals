import { getStorageItem, setStorageItem } from 'repo-depkit-common-ui';
import { StringHelper } from 'repo-depkit-common';

/**
 * PlaceImageHelper – finds a real, freely licensed photo for the place of a
 * route or activity, shown as the background of the activity and route cards.
 *
 * Source: the lead image of the nearest Wikipedia article (Wikipedia
 * geosearch, only images under a free license, `pilicense=free`). Author and
 * license come from the file's Wikimedia Commons metadata and must be shown
 * next to the image. Without a photo the card shows the real map instead
 * (RouteMapSnapshotRenderer).
 *
 * Only the rounded centre of a route (about 100 m precision) is sent to
 * Wikipedia. Results (including "nothing found") are cached on the device.
 */

export type CardBackdropMode = 'photo' | 'map' | 'drawn';

/** Maps stored values (also the removed 'satellite' mode) to a supported mode. */
export function normalizeCardBackdropMode(value: string | undefined | null): CardBackdropMode {
	if (value === 'drawn' || value === 'photo') return value;
	if (value === 'map' || value === 'satellite') return 'map';
	return 'photo';
}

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
