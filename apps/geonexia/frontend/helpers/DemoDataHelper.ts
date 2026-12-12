/**
 * DemoDataHelper – fills an empty install with a few realistic routes and
 * activities, so screens can be previewed (and screenshotted) with content.
 *
 * Only reachable from the Experimental screen. The loops are generated around
 * the Osnabrück castle garden: a smooth, slightly wobbly closed path sampled
 * every few seconds, so distance, hex tiles and enclosed tiles are computed by
 * the same helpers a real recording uses.
 */

import { saveActivity, type RoutePoint, type SavedActivity } from './ActivityStorage';
import { saveRoute, type SavedRoute } from './RouteStorage';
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

/** Samples one closed loop as GPS points starting at `startedAt`. */
function buildLoopPoints(spec: LoopSpec, startedAt: number, seed: number): RoutePoint[] {
	const metresPerDegLat = 111_320;
	const metresPerDegLng = metresPerDegLat * Math.cos((spec.centerLat * Math.PI) / 180);
	const circumferenceM = 2 * Math.PI * Math.sqrt((spec.radiusEastM ** 2 + spec.radiusNorthM ** 2) / 2) * (1 + spec.wobble / 2);
	const speedMs = spec.speedKmh / 3.6;
	const sampleCount = Math.max(40, Math.round(circumferenceM / speedMs / SAMPLE_INTERVAL_SECONDS));
	return Array.from({ length: sampleCount + 1 }, (_, i) => {
		const t = (i / sampleCount) * 2 * Math.PI;
		const wobble = 1 + spec.wobble * Math.sin(3 * t + seed) * 0.6 + spec.wobble * Math.cos(5 * t + seed * 2) * 0.4;
		const east = Math.cos(t) * spec.radiusEastM * wobble;
		const north = Math.sin(t) * spec.radiusNorthM * wobble;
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

function buildActivity(spec: LoopSpec, startedAt: number, seed: number): SavedActivity {
	const resolution = H3_RESOLUTION_FALLBACK;
	const routePoints = buildLoopPoints(spec, startedAt, seed);
	const distanceKm = routePoints.slice(1).reduce((sum, point, i) => sum + haversineKm(routePoints[i], point), 0);
	const durationSeconds = (routePoints[routePoints.length - 1].timestamp - startedAt) / 1000;
	const hexTilesOrdered = toOrderedHexTiles(routePoints, resolution);
	const enclosedHexTiles = hexTilesOrdered.length >= MIN_TILES_FOR_ENCLOSED_POLYGON ? findEnclosedCellsFromHexTiles(hexTilesOrdered, resolution) : [];
	const avgSpeedKmh = durationSeconds > 0 ? (distanceKm / durationSeconds) * 3600 : 0;
	const activity: SavedActivity = {
		id: `${startedAt}-demo${seed}`,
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
