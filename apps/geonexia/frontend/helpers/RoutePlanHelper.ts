/**
 * Pure helpers for the route planner (`app/routes/plan.tsx`): turning a
 * planned line into hex tiles and walk edges, estimating the duration, and
 * deriving editable checkpoints from a route that was recorded, not planned.
 */

import { cellToLatLng, gridPathCells, isAvailable as isH3Available, latLngToCell } from './H3Helper';
import { computeEdgesFromRoutePoints } from './RouteDisplayHelper';
import { distanceMeters, type LngLat } from './WalkRouter';
import type { SavedRoute } from './RouteStorage';
import type { SportType } from '../store/sportTypeSlice';

/** Hex resolution of new planned routes, the same as for recordings. */
export const PLAN_DEFAULT_H3_RESOLUTION = 10;

/** Same value as `RED_LINE_GRID_RESOLUTION` (kept local so this file stays free of the map rebuild module). */
export const PLAN_RED_LINE_RESOLUTION = 12;

/** Spacing of the sample points along a planned line, small enough to hit every hex on the way. */
const DENSIFY_STEP_METERS = 5;

/** Typical speeds used for the time estimate, in km/h. */
export const PLAN_SPEED_KMH: Record<SportType, number> = {
	walk: 5,
	run: 10,
	bicycle: 18,
	motorcycle: 45,
	swim: 2.5,
};

export function estimateDurationMinutes(distanceKm: number, sportType: SportType | undefined): number {
	const speed = PLAN_SPEED_KMH[sportType ?? 'walk'];
	return distanceKm <= 0 ? 0 : (distanceKm / speed) * 60;
}

/** Adds points every few metres along the line, so no hex on the way is skipped. */
export function densifyPath(path: LngLat[], stepMeters: number = DENSIFY_STEP_METERS): LngLat[] {
	if (path.length < 2) return [...path];
	const inner = path.slice(1).flatMap((b, idx) => {
		const a = path[idx]!;
		const steps = Math.max(1, Math.ceil(distanceMeters(a, b) / stepMeters));
		return Array.from({ length: steps }, (_, s): LngLat => {
			const t = (s + 1) / steps;
			return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
		});
	});
	return [path[0]!, ...inner];
}

/** Hex tiles along a line, in walking order, each step to a neighbour (gaps filled on the grid). */
export function hexTilesAlongPath(path: LngLat[], resolution: number): string[] {
	if (!isH3Available() || path.length === 0) return [];
	const cells = densifyPath(path)
		.map(([lng, lat]) => latLngToCell(lat, lng, resolution))
		.filter((cell) => cell !== '');
	return cells.reduce<string[]>((acc, cell) => {
		const last = acc.at(-1);
		if (last === undefined) return [cell];
		if (last === cell) return acc;
		const between = safeGridPath(last, cell);
		return [...acc, ...between.slice(1)];
	}, []);
}

function safeGridPath(a: string, b: string): string[] {
	try {
		const path = gridPathCells(a, b);
		return path.length > 0 ? path : [a, b];
	} catch {
		return [a, b];
	}
}

/** All fields a planned route stores, computed from the planned line. */
export function buildPlannedRouteGeometry(
	path: LngLat[],
	checkpoints: LngLat[],
	resolution: number,
): Pick<SavedRoute, 'hexTiles' | 'walkedEdges' | 'walkedEdgesRedLine' | 'walkedEdgesRedLineResolution' | 'plannedPath' | 'plannedCheckpoints' | 'enclosedTiles'> {
	const points = densifyPath(path).map(([lng, lat]) => ({ lat, lng }));
	return {
		hexTiles: hexTilesAlongPath(path, resolution),
		walkedEdges: computeEdgesFromRoutePoints(points, resolution),
		walkedEdgesRedLine: computeEdgesFromRoutePoints(points, PLAN_RED_LINE_RESOLUTION),
		walkedEdgesRedLineResolution: PLAN_RED_LINE_RESOLUTION,
		plannedPath: path,
		plannedCheckpoints: checkpoints,
		// The shape changed, the detail screen computes the enclosed area again.
		enclosedTiles: undefined,
	};
}

// ─── Checkpoints from a recorded route ──────────────────────────────────────

/** Points closer than this to the simplified line are dropped. */
const SIMPLIFY_TOLERANCE_METERS = 35;
/** Upper limit so a long recorded route stays editable by hand. */
const MAX_DERIVED_CHECKPOINTS = 40;

function perpendicularDistance(p: LngLat, a: LngLat, b: LngLat): number {
	const cosLat = Math.cos((p[1] * Math.PI) / 180);
	const abx = (b[0] - a[0]) * cosLat;
	const aby = b[1] - a[1];
	const lenSq = abx * abx + aby * aby;
	if (lenSq === 0) return distanceMeters(p, a);
	const t = Math.max(0, Math.min(1, (((p[0] - a[0]) * cosLat) * abx + (p[1] - a[1]) * aby) / lenSq));
	return distanceMeters(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
}

/** Douglas-Peucker line simplification. */
export function simplifyLine(points: LngLat[], toleranceMeters: number): LngLat[] {
	if (points.length <= 2) return [...points];
	const first = points[0]!;
	const last = points.at(-1)!;
	const farthest = points.slice(1, -1).reduce(
		(best, p, i) => {
			const d = perpendicularDistance(p, first, last);
			return d > best.distance ? { index: i + 1, distance: d } : best;
		},
		{ index: -1, distance: -1 },
	);
	if (farthest.distance <= toleranceMeters) return [first, last];
	const left = simplifyLine(points.slice(0, farthest.index + 1), toleranceMeters);
	const right = simplifyLine(points.slice(farthest.index), toleranceMeters);
	return [...left.slice(0, -1), ...right];
}

/**
 * Checkpoints for editing a route. A planned route keeps its own checkpoints,
 * a recorded one gets a simplified version of its hex centre line.
 */
export function deriveCheckpoints(route: Pick<SavedRoute, 'hexTiles' | 'plannedCheckpoints'>): LngLat[] {
	if (route.plannedCheckpoints && route.plannedCheckpoints.length > 0) return route.plannedCheckpoints;
	if (!isH3Available()) return [];
	const centres = route.hexTiles.map((cell): LngLat => {
		const [lat, lng] = cellToLatLng(cell);
		return [lng, lat];
	});
	const tolerances = [1, 2, 3, 5, 8].map((f) => SIMPLIFY_TOLERANCE_METERS * f);
	const fitting = tolerances.map((tol) => simplifyLine(centres, tol)).find((line) => line.length <= MAX_DERIVED_CHECKPOINTS);
	return fitting ?? simplifyLine(centres, SIMPLIFY_TOLERANCE_METERS * 13);
}
