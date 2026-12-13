/**
 * Tests for the on-device walking router (helpers/WalkRouter.ts) and the
 * route planner helpers (helpers/RoutePlanHelper.ts).
 *
 * The street network is a small synthetic grid near Osnabrück, about 100 m
 * between streets, so the expected paths are easy to reason about.
 */

import {
	buildWalkGraph,
	clipLineToBox,
	distanceMeters,
	routeInGraph,
	walkCostFactor,
	type LngLat,
	type WalkWay,
} from '../helpers/WalkRouter';
import {
	deriveCheckpoints,
	densifyPath,
	estimateDurationMinutes,
	hexTilesAlongPath,
	simplifyLine,
} from '../helpers/RoutePlanHelper';
import { areNeighborCells, latLngToCell } from '../helpers/H3Helper';

const LNG0 = 8.04;
const LAT0 = 52.27;
/** About 100 m in each direction at this latitude. */
const STEP_LNG = 0.00147;
const STEP_LAT = 0.0009;

function at(col: number, row: number): LngLat {
	return [LNG0 + col * STEP_LNG, LAT0 + row * STEP_LAT];
}

function way(points: LngLat[], costFactor = 1): WalkWay {
	return { points, costFactor };
}

describe('walkCostFactor', () => {
	it('excludes ways that cannot be walked', () => {
		expect(walkCostFactor({ class: 'motorway' })).toBeNull();
		expect(walkCostFactor({ class: 'rail' })).toBeNull();
		expect(walkCostFactor({ class: 'path', foot: 'no' })).toBeNull();
		expect(walkCostFactor({ class: 'minor_construction' })).toBeNull();
	});

	it('prefers footpaths over busy roads', () => {
		expect(walkCostFactor({ class: 'path', subclass: 'footway' })).toBe(1);
		expect(walkCostFactor({ class: 'primary' })).toBeGreaterThan(1);
		expect(walkCostFactor({ class: 'trunk' })).toBeGreaterThan(walkCostFactor({ class: 'primary' })!);
	});
});

describe('clipLineToBox', () => {
	const box = { minLng: 0, minLat: 0, maxLng: 1, maxLat: 1 };

	it('cuts a line at the box edge', () => {
		expect(clipLineToBox([[-1, 0.5], [0.5, 0.5]], box)).toEqual([[[0, 0.5], [0.5, 0.5]]]);
	});

	it('splits a line that leaves and enters again', () => {
		const pieces = clipLineToBox([[0.2, 0.2], [0.2, 2], [0.8, 2], [0.8, 0.2]], box);
		expect(pieces).toHaveLength(2);
	});

	it('drops lines completely outside', () => {
		expect(clipLineToBox([[2, 2], [3, 3]], box)).toEqual([]);
	});
});

describe('routeInGraph', () => {
	// An L shaped street: east along row 0, then north along column 3.
	// A walk from (0,0) to (3,3) has to go around the corner.
	const lShape = [way([at(0, 0), at(1, 0), at(2, 0), at(3, 0)]), way([at(3, 0), at(3, 1), at(3, 2), at(3, 3)])];

	it('follows the streets around a corner instead of a straight line', () => {
		const leg = routeInGraph(buildWalkGraph(lShape), at(0, 0), at(3, 3));
		expect(leg.routed).toBe(true);
		expect(leg.path).toContainEqual(at(3, 0));
		expect(leg.distanceMeters).toBeGreaterThan(distanceMeters(at(0, 0), at(3, 3)) * 1.3);
		expect(leg.distanceMeters).toBeCloseTo(600, -2);
	});

	it('snaps taps next to a street onto it', () => {
		const offStreet: LngLat = [at(1, 0)[0], at(1, 0)[1] + STEP_LAT * 0.2];
		const leg = routeInGraph(buildWalkGraph(lShape), offStreet, at(3, 2));
		expect(leg.routed).toBe(true);
		expect(leg.path[0]![1]).toBeCloseTo(LAT0, 6);
	});

	it('joins way pieces whose ends are a metre apart (tile edges)', () => {
		const nudged: LngLat = [at(3, 0)[0] + 0.00001, at(3, 0)[1]];
		const split = [way([at(0, 0), at(3, 0)]), way([nudged, at(3, 3)])];
		const leg = routeInGraph(buildWalkGraph(split), at(0, 0), at(3, 3));
		expect(leg.routed).toBe(true);
		expect(leg.distanceMeters).toBeCloseTo(600, -2);
	});

	it('takes the cheaper quiet street when a busy road is only a little shorter', () => {
		// Busy road straight east, quiet road with a small bend through row 1.
		const ways = [
			way([at(0, 0), at(2, 0), at(4, 0)], 2),
			way([at(0, 0), at(0, 0.3), at(4, 0.3), at(4, 0)]),
		];
		const leg = routeInGraph(buildWalkGraph(ways), at(0, 0), at(4, 0));
		expect(leg.path).toContainEqual(at(0, 0.3));
	});

	it('connects streets that cross without a shared vertex (tiles drop straight-line vertices)', () => {
		// A plus sign: both streets are single segments, the junction is not a vertex.
		const plus = [way([at(0, 1), at(2, 1)]), way([at(1, 0), at(1, 2)])];
		const leg = routeInGraph(buildWalkGraph(plus), at(0, 1), at(1, 2));
		expect(leg.routed).toBe(true);
		expect(leg.distanceMeters).toBeCloseTo(200, -1);
	});

	it('connects a street that ends next to another one (T junction)', () => {
		const tee = [way([at(0, 0), at(2, 0)]), way([at(1, 0.01), at(1, 2)])];
		const leg = routeInGraph(buildWalkGraph(tee), at(0, 0), at(1, 2));
		expect(leg.routed).toBe(true);
		expect(leg.distanceMeters).toBeLessThan(320);
	});

	it('does not connect a bridge to the street below it', () => {
		const ways = [
			way([at(0, 1), at(2, 1)]),
			{ points: [at(1, 0), at(1, 2)], costFactor: 1, crossesWithoutJunction: true },
			// The only real connection is far away.
			way([at(2, 1), at(2, 3), at(1, 3), at(1, 2)]),
		];
		const leg = routeInGraph(buildWalkGraph(ways), at(0, 1), at(1, 2));
		expect(leg.routed).toBe(true);
		expect(leg.distanceMeters).toBeGreaterThan(400);
	});

	it('falls back to a straight line when no street is near', () => {
		const far = at(30, 30);
		const leg = routeInGraph(buildWalkGraph(lShape), at(0, 0), far);
		expect(leg.routed).toBe(false);
		expect(leg.path).toEqual([at(0, 0), far]);
	});
});

describe('RoutePlanHelper', () => {
	it('densifies a line to small steps', () => {
		const dense = densifyPath([at(0, 0), at(1, 0)], 10);
		expect(dense.length).toBeGreaterThanOrEqual(10);
		expect(dense[0]).toEqual(at(0, 0));
		expect(dense.at(-1)).toEqual(at(1, 0));
	});

	it('lists the hex tiles along a line as a chain of neighbours', () => {
		const tiles = hexTilesAlongPath([at(0, 0), at(5, 0), at(5, 5)], 10);
		expect(tiles.length).toBeGreaterThan(3);
		expect(tiles[0]).toBe(latLngToCell(LAT0, LNG0, 10));
		for (const [i, cell] of tiles.entries()) {
			if (i > 0) expect(areNeighborCells(tiles[i - 1]!, cell)).toBe(true);
		}
	});

	it('simplifies a straight line to its ends and keeps corners', () => {
		expect(simplifyLine([at(0, 0), at(1, 0), at(2, 0)], 10)).toEqual([at(0, 0), at(2, 0)]);
		expect(simplifyLine([at(0, 0), at(2, 0), at(2, 2)], 10)).toEqual([at(0, 0), at(2, 0), at(2, 2)]);
	});

	it('keeps the checkpoints of a planned route and derives some for a recorded one', () => {
		expect(deriveCheckpoints({ hexTiles: [], plannedCheckpoints: [at(0, 0), at(1, 1)] })).toEqual([at(0, 0), at(1, 1)]);
		const recorded = hexTilesAlongPath([at(0, 0), at(8, 0), at(8, 8)], 10);
		const derived = deriveCheckpoints({ hexTiles: recorded });
		expect(derived.length).toBeGreaterThanOrEqual(3);
		expect(derived.length).toBeLessThan(recorded.length);
	});

	it('estimates the time from distance and sport type', () => {
		expect(estimateDurationMinutes(5, 'walk')).toBeCloseTo(60);
		expect(estimateDurationMinutes(5, 'run')).toBeCloseTo(30);
	});
});
