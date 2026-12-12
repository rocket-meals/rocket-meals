/**
 * DemoDataHelper – fills an empty install with a few realistic routes and
 * activities, so screens can be previewed (and screenshotted) with content.
 *
 * Only reachable from the Experimental screen. The loops are generated around
 * the Osnabrück castle garden: a smooth, slightly wobbly closed path sampled
 * every few seconds, so distance, hex tiles and enclosed tiles are computed by
 * the same helpers a real recording uses.
 */

import { getActivityIds, saveActivity, type RoutePoint, type SavedActivity } from './ActivityStorage';
import { getRouteIds, saveRoute, type SavedRoute } from './RouteStorage';
import { isAvailable as isH3Available, latLngToCell } from './H3Helper';
import { computeActivityData, findEnclosedCellsFromHexTiles, H3_RESOLUTION_FALLBACK, MIN_TILES_FOR_ENCLOSED_POLYGON } from './ActivityMapRebuildHelper';
import type { SportType } from '../store/sportTypeSlice';

const EARTH_RADIUS_KM = 6371;
const SAMPLE_INTERVAL_SECONDS = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

type LoopSpec = {
	routeId: string;
	name: string;
	centerLat: number;
	centerLng: number;
	/** Radius of the loop in metres (east-west, north-south). */
	radiusEastM: number;
	radiusNorthM: number;
	/** Wobble that makes the loop look hand drawn instead of a perfect ellipse. */
	wobble: number;
	sportType: SportType;
	speedKmh: number;
};

const LOOPS: LoopSpec[] = [
	{ routeId: 'demo-route-castle', name: 'Schlossgarten Runde', centerLat: 52.2716, centerLng: 8.0434, radiusEastM: 420, radiusNorthM: 300, wobble: 0.18, sportType: 'run', speedKmh: 10.4 },
	{ routeId: 'demo-route-westerberg', name: 'Westerberg Schleife', centerLat: 52.2826, centerLng: 8.0205, radiusEastM: 700, radiusNorthM: 520, wobble: 0.24, sportType: 'bicycle', speedKmh: 21.5 },
	{ routeId: 'demo-route-hase', name: 'Hase Ufer', centerLat: 52.2795, centerLng: 8.0571, radiusEastM: 360, radiusNorthM: 470, wobble: 0.3, sportType: 'walk', speedKmh: 5.2 },
];

function haversineKm(a: RoutePoint, b: RoutePoint): number {
	const toRad = (deg: number) => (deg * Math.PI) / 180;
	const dLat = toRad(b.lat - a.lat);
	const dLng = toRad(b.lng - a.lng);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
	return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/**
 * Small, smooth offset from the planned loop, like GPS drift or taking the
 * other side of the path. `amplitudeM` is the largest sideways offset.
 */
type LoopDeviation = {
	amplitudeM: number;
	phase: number;
	/** Extra per point noise in metres. */
	noiseM: number;
};

const NO_DEVIATION: LoopDeviation = { amplitudeM: 0, phase: 0, noiseM: 0 };

function deviationMetres(deviation: LoopDeviation, t: number, i: number): number {
	const drift = deviation.amplitudeM * (0.6 * Math.sin(4 * t + deviation.phase) + 0.4 * Math.sin(9 * t + deviation.phase * 3));
	const noise = deviation.noiseM * Math.sin(i * 78.233 + deviation.phase * 17);
	return drift + noise;
}

/** Samples one closed loop as GPS points starting at `startedAt`. */
function buildLoopPoints(spec: LoopSpec, startedAt: number, seed: number, deviation: LoopDeviation = NO_DEVIATION): RoutePoint[] {
	const metresPerDegLat = 111_320;
	const metresPerDegLng = metresPerDegLat * Math.cos((spec.centerLat * Math.PI) / 180);
	const circumferenceM = 2 * Math.PI * Math.sqrt((spec.radiusEastM ** 2 + spec.radiusNorthM ** 2) / 2) * (1 + spec.wobble / 2);
	const speedMs = spec.speedKmh / 3.6;
	const sampleCount = Math.max(40, Math.round(circumferenceM / speedMs / SAMPLE_INTERVAL_SECONDS));
	return Array.from({ length: sampleCount + 1 }, (_, i) => {
		const t = (i / sampleCount) * 2 * Math.PI;
		const wobble = 1 + spec.wobble * Math.sin(3 * t + seed) * 0.6 + spec.wobble * Math.cos(5 * t + seed * 2) * 0.4;
		const offsetM = deviationMetres(deviation, t, i);
		const east = Math.cos(t) * (spec.radiusEastM * wobble + offsetM);
		const north = Math.sin(t) * (spec.radiusNorthM * wobble + offsetM);
		const jitter = Math.sin(i * 12.9898 + seed) * 0.4;
		return {
			lat: spec.centerLat + north / metresPerDegLat,
			lng: spec.centerLng + east / metresPerDegLng,
			altitude: 65 + 12 * Math.sin(t + seed),
			speed: speedMs * (1 + 0.08 * jitter),
			timestamp: startedAt + i * SAMPLE_INTERVAL_SECONDS * 1000,
		};
	});
}

function toOrderedHexTiles(points: RoutePoint[], resolution: number): string[] {
	return points.reduce<string[]>((tiles, point) => {
		const cell = latLngToCell(point.lat, point.lng, resolution);
		if (tiles[tiles.length - 1] !== cell) tiles.push(cell);
		return tiles;
	}, []);
}

function buildActivity(spec: LoopSpec, startedAt: number, seed: number, deviation: LoopDeviation = NO_DEVIATION, idSuffix: string = `demo${seed}`): SavedActivity {
	const resolution = H3_RESOLUTION_FALLBACK;
	const routePoints = buildLoopPoints(spec, startedAt, seed, deviation);
	const distanceKm = routePoints.slice(1).reduce((sum, point, i) => sum + haversineKm(routePoints[i], point), 0);
	const durationSeconds = (routePoints[routePoints.length - 1].timestamp - startedAt) / 1000;
	const hexTilesOrdered = toOrderedHexTiles(routePoints, resolution);
	const enclosedHexTiles = hexTilesOrdered.length >= MIN_TILES_FOR_ENCLOSED_POLYGON ? findEnclosedCellsFromHexTiles(hexTilesOrdered, resolution) : [];
	const avgSpeedKmh = durationSeconds > 0 ? (distanceKm / durationSeconds) * 3600 : 0;
	const activity: SavedActivity = {
		id: `${startedAt}-${idSuffix}`,
		startedAt,
		endedAt: startedAt + durationSeconds * 1000,
		routePoints,
		sportType: spec.sportType,
		stats: {
			distanceKm,
			durationSeconds,
			paceMinPerKm: distanceKm > 0 ? durationSeconds / 60 / distanceKm : 0,
			maxSpeedKmh: spec.speedKmh * 1.15,
			minSpeedKmh: spec.speedKmh * 0.8,
			avgSpeedKmh,
			medianSpeedKmh: avgSpeedKmh,
			kcal: Math.round(distanceKm * 75 * 0.9),
			steps: Math.round((distanceKm * 1000) / 0.77),
			elevationGainM: 24,
			elevationLossM: 24,
			fluidNeedsMl: Math.round((durationSeconds / 3600) * 600),
		},
		routeId: spec.routeId,
		h3Resolution: resolution,
		hexTilesOrdered,
		visitedTileCount: hexTilesOrdered.length,
		enclosedTileCount: enclosedHexTiles.length,
		enclosedHexTiles,
		weatherTemperature: 7 + (seed % 5),
	};
	activity.computed = computeActivityData(activity, enclosedHexTiles);
	return activity;
}

/** Saves three demo routes with two to three activities each. Returns how many activities were added. */
export async function addDemoData(now: number = Date.now()): Promise<number> {
	if (!isH3Available()) return 0;
	const plan: Array<{ loop: LoopSpec; daysAgo: number[] }> = [
		{ loop: LOOPS[0], daysAgo: [1, 4, 9] },
		{ loop: LOOPS[1], daysAgo: [2, 12] },
		{ loop: LOOPS[2], daysAgo: [6] },
	];
	const counter = { activities: 0 };
	// Sequential on purpose: every save reads and rewrites the shared index.
	for (const [loopIndex, { loop, daysAgo }] of plan.entries()) {
		const activities = daysAgo.map((days, i) => {
			const start = new Date(now - days * DAY_MS);
			start.setHours(7 + ((loopIndex + i) % 3) * 5, 15 + i * 7, 0, 0);
			return buildActivity(loop, start.getTime(), loopIndex * 10 + i + 1);
		});
		const first = activities[0];
		const route: SavedRoute = {
			id: loop.routeId,
			name: loop.name,
			hexTiles: first.hexTilesOrdered ?? [],
			h3Resolution: first.h3Resolution ?? H3_RESOLUTION_FALLBACK,
			createdAt: activities[activities.length - 1].startedAt,
			activityIds: activities.map((a) => a.id),
			sportType: loop.sportType,
			enclosedTiles: first.enclosedHexTiles,
		};
		await saveRoute(route); // NOSONAR S9382 - sequential on purpose, see above
		for (const activity of activities) {
			await saveActivity(activity); // NOSONAR S9382 - sequential on purpose, see above
		}
		counter.activities += activities.length;
	}
	return counter.activities;
}

const DEBUG_ROUTE_LOOP: LoopSpec = {
	routeId: 'debug-route-variations',
	name: 'Debug Strecke',
	centerLat: 52.2662,
	centerLng: 8.0478,
	radiusEastM: 520,
	radiusNorthM: 380,
	wobble: 0.2,
	sportType: 'run',
	speedKmh: 9.8,
};
const DEBUG_ROUTE_SEED = 7;
/** Sideways drift of each debug activity, between 4 and 18 metres. */
const DEBUG_ROUTE_DEVIATIONS: LoopDeviation[] = [
	{ amplitudeM: 4, phase: 0.3, noiseM: 2 },
	{ amplitudeM: 8, phase: 1.7, noiseM: 3 },
	{ amplitudeM: 12, phase: 2.9, noiseM: 3 },
	{ amplitudeM: 6, phase: 4.1, noiseM: 4 },
	{ amplitudeM: 18, phase: 5.2, noiseM: 4 },
	{ amplitudeM: 10, phase: 0.9, noiseM: 6 },
];

/**
 * Debug helper: saves one route and several activities that run along it with
 * small sideways drift (4 to 18 m), like real GPS tracks of the same lap.
 * Useful to check how tiles, borders and the walk path handle near matches.
 * Returns how many activities were added.
 */
export async function addRouteVariationDemoData(now: number = Date.now()): Promise<number> {
	if (!isH3Available()) return 0;
	const resolution = H3_RESOLUTION_FALLBACK;
	const plannedPoints = buildLoopPoints(DEBUG_ROUTE_LOOP, now, DEBUG_ROUTE_SEED);
	const plannedTiles = toOrderedHexTiles(plannedPoints, resolution);
	const activities = DEBUG_ROUTE_DEVIATIONS.map((deviation, i) => {
		const start = new Date(now - (i + 1) * DAY_MS);
		start.setHours(17, 30 + i * 3, 0, 0);
		return buildActivity(DEBUG_ROUTE_LOOP, start.getTime(), DEBUG_ROUTE_SEED, deviation, `debug-route-${i + 1}`);
	});
	const route: SavedRoute = {
		id: DEBUG_ROUTE_LOOP.routeId,
		name: DEBUG_ROUTE_LOOP.name,
		hexTiles: plannedTiles,
		h3Resolution: resolution,
		createdAt: activities[activities.length - 1].startedAt,
		activityIds: activities.map((a) => a.id),
		sportType: DEBUG_ROUTE_LOOP.sportType,
		enclosedTiles: plannedTiles.length >= MIN_TILES_FOR_ENCLOSED_POLYGON ? findEnclosedCellsFromHexTiles(plannedTiles, resolution) : [],
	};
	await saveRoute(route);
	// Sequential on purpose: every save reads and rewrites the shared index.
	for (const activity of activities) {
		await saveActivity(activity); // NOSONAR S9382 - sequential on purpose, see above
	}
	return activities.length;
}

/**
 * Dev mode: fills the (separate) dev data space with test routes and test
 * activities with GPS points, but only while it is still empty. Real data is
 * never touched because the dev mode stores under its own keys (DevDataSpace).
 * Returns true when test data was added.
 */
export async function ensureDevTestData(): Promise<boolean> {
	const [activityIds, routeIds] = await Promise.all([getActivityIds(), getRouteIds()]);
	if (activityIds.length > 0 || routeIds.length > 0) return false;
	const added = (await addDemoData()) + (await addRouteVariationDemoData());
	return added > 0;
}
