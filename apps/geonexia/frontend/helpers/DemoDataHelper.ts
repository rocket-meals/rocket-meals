/**
 * DemoDataHelper – test routes and test activities for the dev mode and for
 * screenshots.
 *
 * Every route is made the way a user makes one: somebody "runs" a loop on the
 * forest paths of the Burgwald in Dinklage, the run is saved as an activity
 * with GPS points, and the route is created from that first activity (same
 * fields as "create route from activity"). Further activities run the same
 * loop again with a little GPS drift.
 *
 * The paths are drawn from the castle area by hand (straight forest rides with
 * corners), so they are close to the real paths but not exact.
 */

import { getActivityIds, deleteAllActivities, saveActivity, type RoutePoint, type SavedActivity } from './ActivityStorage';
import { deleteAllRoutes, getRouteIds, saveRoute, type SavedRoute } from './RouteStorage';
import { isAvailable as isH3Available, latLngToCell } from './H3Helper';
import { computeActivityData, findEnclosedCellsFromHexTiles, H3_RESOLUTION_FALLBACK, MIN_TILES_FOR_ENCLOSED_POLYGON, RED_LINE_GRID_RESOLUTION } from './ActivityMapRebuildHelper';
import { computeEdgesFromRoutePoints } from './RouteDisplayHelper';
import { DevDataSpace } from './DevDataSpace';
import { getStorageItem, setStorageItem } from 'repo-depkit-common-ui';
import type { SportType } from '../store/sportTypeSlice';

const EARTH_RADIUS_KM = 6371;
const SAMPLE_INTERVAL_SECONDS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const METRES_PER_DEG_LAT = 111_320;

type LoopSpec = {
	name: string;
	sportType: SportType;
	speedKmh: number;
	/** Corners of the loop as [lat, lng]. The run goes back to the first one. */
	waypoints: [number, number][];
};

/** Parking place at the Burgwald, north of Burg Dinklage. All loops start here or at the castle. */
const BURGWALD_LOOPS = {
	round: {
		name: 'Burgwald Runde',
		sportType: 'run',
		speedKmh: 10.2,
		waypoints: [
			[52.6592, 8.1382],
			[52.656, 8.1345],
			[52.6515, 8.133],
			[52.648, 8.1375],
			[52.6475, 8.1455],
			[52.6515, 8.15],
			[52.6565, 8.147],
			[52.659, 8.1425],
		],
	},
	castle: {
		name: 'Burg Schleife',
		sportType: 'walk',
		speedKmh: 5.1,
		waypoints: [
			[52.6575, 8.137],
			[52.6548, 8.1335],
			[52.6522, 8.136],
			[52.6525, 8.1405],
			[52.6555, 8.142],
		],
	},
	big: {
		name: 'Großer Burgwald Lauf',
		sportType: 'run',
		speedKmh: 11,
		waypoints: [
			[52.6592, 8.1382],
			[52.654, 8.13],
			[52.647, 8.131],
			[52.6425, 8.139],
			[52.643, 8.15],
			[52.648, 8.157],
			[52.655, 8.156],
			[52.66, 8.148],
		],
	},
} satisfies Record<string, LoopSpec>;

/**
 * Small, smooth sideways drift from the path, like GPS drift or running on
 * the other side of the path. `amplitudeM` is the largest offset.
 */
type LoopDeviation = {
	amplitudeM: number;
	phase: number;
	/** Extra per point noise in metres. */
	noiseM: number;
};

/** Every recorded run has a bit of GPS noise. */
const NORMAL_RUN: LoopDeviation = { amplitudeM: 3, phase: 0.5, noiseM: 2 };

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
	const toRad = (deg: number) => (deg * Math.PI) / 180;
	const dLat = toRad(b.lat - a.lat);
	const dLng = toRad(b.lng - a.lng);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
	return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

type PathPoint = { lat: number; lng: number; dirLat: number; dirLng: number };

/** Points every `stepM` metres along the closed loop, with the walking direction (unit vector in metres). */
function samplePath(spec: LoopSpec, stepM: number): PathPoint[] {
	const metresPerDegLng = METRES_PER_DEG_LAT * Math.cos((spec.waypoints[0][0] * Math.PI) / 180);
	const corners = [...spec.waypoints, spec.waypoints[0]];
	return corners.slice(1).flatMap((end, i) => {
		const start = corners[i];
		const northM = (end[0] - start[0]) * METRES_PER_DEG_LAT;
		const eastM = (end[1] - start[1]) * metresPerDegLng;
		const lengthM = Math.hypot(northM, eastM);
		const steps = Math.max(1, Math.round(lengthM / stepM));
		return Array.from({ length: steps }, (_, s) => ({
			lat: start[0] + ((end[0] - start[0]) * s) / steps,
			lng: start[1] + ((end[1] - start[1]) * s) / steps,
			dirLat: northM / lengthM,
			dirLng: eastM / lengthM,
		}));
	});
}

/** Simulates a GPS recording of somebody running the loop, starting at `startedAt`. */
function simulateRun(spec: LoopSpec, startedAt: number, deviation: LoopDeviation, paceFactor: number): RoutePoint[] {
	const speedMs = (spec.speedKmh / 3.6) * paceFactor;
	const path = samplePath(spec, speedMs * SAMPLE_INTERVAL_SECONDS);
	const metresPerDegLng = METRES_PER_DEG_LAT * Math.cos((spec.waypoints[0][0] * Math.PI) / 180);
	const closed = [...path, path[0]];
	return closed.map((point, i) => {
		const t = (i / path.length) * 2 * Math.PI;
		// GPS noise drifts slowly instead of jumping from point to point, so the
		// measured distance stays close to the real path length.
		const sideM = deviation.amplitudeM * (0.6 * Math.sin(4 * t + deviation.phase) + 0.4 * Math.sin(9 * t + deviation.phase * 3)) + deviation.noiseM * Math.sin(i * 0.31 + deviation.phase * 17);
		const alongM = 0.5 * deviation.noiseM * Math.sin(i * 0.17 + deviation.phase * 5);
		// Sideways means perpendicular to the walking direction (rotate by 90 degrees).
		const northM = -point.dirLng * sideM + point.dirLat * alongM;
		const eastM = point.dirLat * sideM + point.dirLng * alongM;
		return {
			lat: point.lat + northM / METRES_PER_DEG_LAT,
			lng: point.lng + eastM / metresPerDegLng,
			altitude: 31 + 3 * Math.sin(t * 2 + deviation.phase),
			speed: speedMs * (1 + 0.06 * Math.sin(i * 0.37 + deviation.phase)),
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

/** Builds the activity exactly like a finished recording would save it. */
function buildActivity(spec: LoopSpec, startedAt: number, routeId: string, deviation: LoopDeviation, paceFactor: number, idSuffix: string): SavedActivity {
	const resolution = H3_RESOLUTION_FALLBACK;
	const routePoints = simulateRun(spec, startedAt, deviation, paceFactor);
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
			maxSpeedKmh: avgSpeedKmh * 1.12,
			minSpeedKmh: avgSpeedKmh * 0.85,
			avgSpeedKmh,
			medianSpeedKmh: avgSpeedKmh,
			kcal: Math.round(distanceKm * 75 * 0.9),
			steps: Math.round((distanceKm * 1000) / 0.77),
			elevationGainM: 6,
			elevationLossM: 6,
			fluidNeedsMl: Math.round((durationSeconds / 3600) * 600),
		},
		routeId,
		h3Resolution: resolution,
		hexTilesOrdered,
		visitedTileCount: new Set(hexTilesOrdered).size,
		enclosedTileCount: enclosedHexTiles.length,
		enclosedHexTiles,
		walkedEdgesRedLine: computeEdgesFromRoutePoints(routePoints, RED_LINE_GRID_RESOLUTION),
		walkedEdgesRedLineResolution: RED_LINE_GRID_RESOLUTION,
		weatherTemperature: 4 + Math.round(paceFactor * 3),
	};
	activity.computed = computeActivityData(activity, enclosedHexTiles);
	return activity;
}

/** Same fields as "create route from activity" on the activity screen. */
function routeFromActivity(id: string, name: string, activity: SavedActivity): SavedRoute {
	const resolution = activity.h3Resolution ?? H3_RESOLUTION_FALLBACK;
	return {
		id,
		name,
		hexTiles: activity.hexTilesOrdered ?? [],
		h3Resolution: resolution,
		createdAt: activity.endedAt,
		sportType: activity.sportType,
		walkedEdges: computeEdgesFromRoutePoints(activity.routePoints, resolution),
		walkedEdgesRedLine: computeEdgesFromRoutePoints(activity.routePoints, RED_LINE_GRID_RESOLUTION),
		walkedEdgesRedLineResolution: RED_LINE_GRID_RESOLUTION,
		enclosedTiles: activity.enclosedHexTiles ?? [],
	};
}

type RunPlan = { daysAgo: number; hour: number; deviation: LoopDeviation; paceFactor: number };

/** Saves the route (made from the oldest run) and all its activities. Returns how many activities were saved. */
async function saveLoop(routeId: string, spec: LoopSpec, runs: RunPlan[], now: number): Promise<number> {
	const activities = runs.map((run, i) => {
		const start = new Date(now - run.daysAgo * DAY_MS);
		start.setHours(run.hour, 10 + i * 7, 0, 0);
		return buildActivity(spec, start.getTime(), routeId, run.deviation, run.paceFactor, `${routeId}-${i + 1}`);
	});
	const oldestFirst = [...activities].sort((a, b) => a.startedAt - b.startedAt);
	const route: SavedRoute = { ...routeFromActivity(routeId, spec.name, oldestFirst[0]), activityIds: oldestFirst.map((a) => a.id) };
	await saveRoute(route);
	// Sequential on purpose: every save reads and rewrites the shared index.
	for (const activity of oldestFirst) {
		await saveActivity(activity); // NOSONAR S9382 - sequential on purpose, see above
	}
	return activities.length;
}

/** Saves two Burgwald routes with a few runs each. Returns how many activities were added. */
export async function addDemoData(now: number = Date.now()): Promise<number> {
	if (!isH3Available()) return 0;
	const castle = await saveLoop(
		'demo-route-burg-schleife',
		BURGWALD_LOOPS.castle,
		[
			{ daysAgo: 9, hour: 15, deviation: NORMAL_RUN, paceFactor: 1 },
			{ daysAgo: 3, hour: 16, deviation: { amplitudeM: 5, phase: 2.2, noiseM: 3 }, paceFactor: 1.05 },
		],
		now,
	);
	const big = await saveLoop(
		'demo-route-grosser-burgwald',
		BURGWALD_LOOPS.big,
		[
			{ daysAgo: 12, hour: 8, deviation: NORMAL_RUN, paceFactor: 0.95 },
			{ daysAgo: 5, hour: 7, deviation: { amplitudeM: 6, phase: 3.4, noiseM: 3 }, paceFactor: 1 },
		],
		now,
	);
	return castle + big;
}

/** Sideways drift of each debug run, between 3 and 18 metres. */
const DEBUG_ROUTE_DEVIATIONS: LoopDeviation[] = [
	NORMAL_RUN,
	{ amplitudeM: 8, phase: 1.7, noiseM: 3 },
	{ amplitudeM: 12, phase: 2.9, noiseM: 3 },
	{ amplitudeM: 6, phase: 4.1, noiseM: 4 },
	{ amplitudeM: 18, phase: 5.2, noiseM: 4 },
	{ amplitudeM: 10, phase: 0.9, noiseM: 6 },
];

/**
 * Debug helper: the "Burgwald Runde", created from a first run, plus five more
 * runs of the same loop with small sideways drift (up to 18 m). Useful to check
 * how tiles, borders and the walk path handle near matches.
 * Returns how many activities were added.
 */
export async function addRouteVariationDemoData(now: number = Date.now()): Promise<number> {
	if (!isH3Available()) return 0;
	const runs = DEBUG_ROUTE_DEVIATIONS.map((deviation, i) => ({ daysAgo: 13 - i * 2, hour: 17, deviation, paceFactor: 0.94 + i * 0.03 }));
	return saveLoop('demo-route-burgwald-runde', BURGWALD_LOOPS.round, runs, now);
}

/** Bump when the dev test data changes, so existing dev data is replaced once. */
const DEV_TEST_DATA_VERSION = 2;
const DEV_TEST_DATA_VERSION_KEY = 'geonexia-dev-test-data-version.json';

/**
 * Dev mode: fills the (separate) dev data space with the Burgwald test routes
 * and their runs. Runs when the dev data space is empty or holds an older test
 * data version: then all dev routes and dev activities are deleted first. Real
 * data is never touched because the dev mode stores under its own keys
 * (DevDataSpace). Returns true when test data was (re)created.
 */
export async function ensureDevTestData(): Promise<boolean> {
	if (!(await DevDataSpace.isActive()) || !isH3Available()) return false;
	const [activityIds, routeIds, storedVersion] = await Promise.all([getActivityIds(), getRouteIds(), getStorageItem(DEV_TEST_DATA_VERSION_KEY)]);
	const isCurrent = storedVersion === String(DEV_TEST_DATA_VERSION);
	if (isCurrent && (activityIds.length > 0 || routeIds.length > 0)) return false;
	await deleteAllActivities();
	await deleteAllRoutes();
	await addRouteVariationDemoData();
	await addDemoData();
	await setStorageItem(DEV_TEST_DATA_VERSION_KEY, String(DEV_TEST_DATA_VERSION));
	return true;
}
