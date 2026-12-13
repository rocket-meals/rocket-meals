/**
 * On-device walking router for the route planner.
 *
 * Finds the path between two points along real roads and footpaths, using the
 * very same OpenFreeMap vector tiles the map already shows (source layer
 * `transportation`). No routing server is involved: nothing leaves the device
 * except the tile downloads the map does anyway, and the data is the same
 * OpenStreetMap data (ODbL) that is already credited on the map.
 *
 * When no path can be found (no network data nearby, tiles not reachable,
 * points too far apart) the caller gets a straight line with `routed: false`,
 * so planning always keeps working.
 */

import Pbf from 'pbf';
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';

import { DEFAULT_STYLE_URL, getTilesForBounds, resolveTileUrl } from './TileFeatureHelper';
import { StringHelper } from 'repo-depkit-common';

// ─── Types ──────────────────────────────────────────────────────────────────

/** Longitude, latitude (GeoJSON order). */
export type LngLat = [number, number];

/** One walkable line from the tiles, with a cost factor (1 = preferred, higher = avoid). */
export type WalkWay = {
	points: LngLat[];
	costFactor: number;
	/** Bridges and tunnels cross other ways without a junction. */
	crossesWithoutJunction?: boolean;
};

export type WalkGraph = {
	nodes: LngLat[];
	adjacency: { to: number; cost: number; length: number }[][];
	/** Spatial index of the graph's segments, for snapping a point onto the nearest way. */
	segmentGrid: Map<string, GraphSegment[]>;
};

type GraphSegment = { a: number; b: number; costFactor: number };

export type WalkLeg = {
	/** The path from `from` to `to`, starting and ending at the snapped points. */
	path: LngLat[];
	/** Length of `path` in metres. */
	distanceMeters: number;
	/** `true` when the path follows roads and footpaths, `false` for a straight line. */
	routed: boolean;
};

// ─── Distances ──────────────────────────────────────────────────────────────

const METERS_PER_DEG_LAT = 110_540;
const METERS_PER_DEG_LNG_AT_EQUATOR = 111_320;

/** Fast local distance in metres (equirectangular, accurate to well below 1 % over a few km). */
export function distanceMeters(a: LngLat, b: LngLat): number {
	const meanLatRad = (((a[1] + b[1]) / 2) * Math.PI) / 180;
	const dx = (b[0] - a[0]) * METERS_PER_DEG_LNG_AT_EQUATOR * Math.cos(meanLatRad);
	const dy = (b[1] - a[1]) * METERS_PER_DEG_LAT;
	return Math.hypot(dx, dy);
}

export function pathLengthMeters(path: LngLat[]): number {
	return path.reduce((sum, point, idx) => (idx === 0 ? 0 : sum + distanceMeters(path[idx - 1]!, point)), 0);
}

/** Projects `p` onto segment a-b, returns the closest point and its position (0..1). */
function projectOntoSegment(p: LngLat, a: LngLat, b: LngLat): { point: LngLat; t: number } {
	const cosLat = Math.cos((p[1] * Math.PI) / 180);
	const abx = (b[0] - a[0]) * cosLat;
	const aby = b[1] - a[1];
	const apx = (p[0] - a[0]) * cosLat;
	const apy = p[1] - a[1];
	const lenSq = abx * abx + aby * aby;
	const rawT = lenSq === 0 ? 0 : (apx * abx + apy * aby) / lenSq;
	const t = Math.max(0, Math.min(1, rawT));
	return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], t };
}

// ─── Which ways can be walked ───────────────────────────────────────────────

/** OpenMapTiles `transportation` classes that are never walkable. */
const EXCLUDED_CLASSES = new Set(['motorway', 'rail', 'transit', 'ferry', 'raceway', 'busway', 'bus_guideway', 'aerialway']);

/** Busy roads stay usable (often the only connection) but cost more, so quieter ways win. */
const CLASS_COST_FACTORS: Record<string, number> = {
	trunk: 2,
	primary: 1.3,
	secondary: 1.15,
	tertiary: 1.05,
};

/**
 * Returns the cost factor for a tile feature, or `null` when it cannot be walked.
 * Exported for tests.
 */
export function walkCostFactor(properties: Record<string, unknown>): number | null {
	const cls = typeof properties.class === 'string' ? properties.class : '';
	if (EXCLUDED_CLASSES.has(cls) || cls.endsWith('_construction')) return null;
	if (properties.foot === 'no' || properties.access === 'no') return null;
	return CLASS_COST_FACTORS[cls] ?? 1;
}

// ─── Tiles ──────────────────────────────────────────────────────────────────

/** Highest zoom of the OpenFreeMap tiles: only there all footpaths are included. */
export const ROUTING_TILE_ZOOM = 14;

/** More tiles than this for one leg (about 6 km × 6 km) and the leg falls back to a straight line. */
const MAX_TILES_PER_LEG = 36;

const GEOMETRY_TYPE_LINE = 2;

function tileXToLng(x: number, zoom: number): number {
	return (x / 2 ** zoom) * 360 - 180;
}

function tileYToLat(y: number, zoom: number): number {
	const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
	return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

type Box = { minLng: number; minLat: number; maxLng: number; maxLat: number };

/**
 * Clips a polyline to a box (Liang-Barsky per segment). Vector tiles carry a
 * buffer around each tile, so the same road shows up in two neighbouring
 * tiles. Clipping both to the exact tile edge makes the two halves meet at
 * one shared point instead of overlapping. Exported for tests.
 */
export function clipLineToBox(line: LngLat[], box: Box): LngLat[][] {
	const pieces: LngLat[][] = [];
	const current: { piece: LngLat[] } = { piece: [] };
	const flush = () => {
		if (current.piece.length >= 2) pieces.push(current.piece);
		current.piece = [];
	};

	for (const [idx, b] of line.entries()) {
		if (idx === 0) continue;
		const a = line[idx - 1]!;
		const clipped = clipSegment(a, b, box);
		if (!clipped) {
			flush();
			continue;
		}
		const [start, end] = clipped;
		const last = current.piece.at(-1);
		if (!last || last[0] !== start[0] || last[1] !== start[1]) {
			flush();
			current.piece.push(start);
		}
		current.piece.push(end);
	}
	flush();
	return pieces;
}

function clipSegment(a: LngLat, b: LngLat, box: Box): [LngLat, LngLat] | null {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const checks: [number, number][] = [
		[-dx, a[0] - box.minLng],
		[dx, box.maxLng - a[0]],
		[-dy, a[1] - box.minLat],
		[dy, box.maxLat - a[1]],
	];
	const range = { t0: 0, t1: 1 };
	for (const [p, q] of checks) {
		if (p === 0) {
			if (q < 0) return null;
			continue;
		}
		const r = q / p;
		if (p < 0) range.t0 = Math.max(range.t0, r);
		else range.t1 = Math.min(range.t1, r);
		if (range.t0 > range.t1) return null;
	}
	const at = (t: number): LngLat => (t === 0 ? a : t === 1 ? b : [a[0] + dx * t, a[1] + dy * t]);
	return [at(range.t0), at(range.t1)];
}

function featureLines(feature: VectorTileFeature, x: number, y: number, z: number): LngLat[][] {
	const geometry = feature.toGeoJSON(x, y, z).geometry;
	if (geometry.type === 'LineString') return [geometry.coordinates as LngLat[]];
	if (geometry.type === 'MultiLineString') return geometry.coordinates as LngLat[][];
	return [];
}

/** Turns one decoded tile into walkable ways, clipped to the tile's own area. Exported for tests. */
export function extractWalkWaysFromTile(tile: VectorTile, x: number, y: number, z: number): WalkWay[] {
	const layer = tile.layers.transportation;
	if (!layer) return [];
	const box: Box = {
		minLng: tileXToLng(x, z),
		maxLng: tileXToLng(x + 1, z),
		minLat: tileYToLat(y + 1, z),
		maxLat: tileYToLat(y, z),
	};
	const ways: WalkWay[] = [];
	for (const featureIndex of Array.from({ length: layer.length }, (_, i) => i)) {
		const feature = layer.feature(featureIndex);
		if (feature.type !== GEOMETRY_TYPE_LINE) continue;
		const properties = feature.properties as Record<string, unknown>;
		const costFactor = walkCostFactor(properties);
		if (costFactor === null) continue;
		const crossesWithoutJunction = properties.brunnel === 'bridge' || properties.brunnel === 'tunnel';
		for (const line of featureLines(feature, x, y, z)) {
			for (const piece of clipLineToBox(line, box)) {
				ways.push({ points: piece, costFactor, crossesWithoutJunction });
			}
		}
	}
	return ways;
}

/** Downloaded and parsed tiles, per tile URL. */
class WalkTileCache {
	static readonly ways = new Map<string, Promise<WalkWay[]>>();
}

async function loadTileWays(tileUrlTemplate: string, z: number, x: number, y: number): Promise<WalkWay[]> {
	const url = [['{z}', z], ['{x}', x], ['{y}', y]].reduce(
		(acc, [find, value]) => StringHelper.replaceAllLiteralWithOptions({ str: acc, find: String(find), replace: String(value) }),
		tileUrlTemplate,
	);
	const cached = WalkTileCache.ways.get(url);
	if (cached) return cached;
	const promise = (async () => {
		const res = await fetch(url);
		if (!res.ok) return [];
		const buffer = await res.arrayBuffer();
		return extractWalkWaysFromTile(new VectorTile(new Pbf(buffer)), x, y, z);
	})().catch((err: unknown) => {
		// Do not cache failures, the next attempt may be online again.
		WalkTileCache.ways.delete(url);
		throw err;
	});
	WalkTileCache.ways.set(url, promise);
	return promise;
}

/**
 * Downloads the walkable ways around two points. The box gets a margin so a
 * detour around a block or a river is still found.
 * Returns `null` when the area would need too many tiles.
 */
export async function fetchWalkWaysBetween(from: LngLat, to: LngLat, styleUrl: string = DEFAULT_STYLE_URL): Promise<WalkWay[] | null> {
	const marginMeters = Math.max(300, distanceMeters(from, to) * 0.3);
	const midLatRad = (((from[1] + to[1]) / 2) * Math.PI) / 180;
	const marginLat = marginMeters / METERS_PER_DEG_LAT;
	const marginLng = marginMeters / (METERS_PER_DEG_LNG_AT_EQUATOR * Math.max(0.1, Math.cos(midLatRad)));
	const tiles = getTilesForBounds(
		Math.min(from[1], to[1]) - marginLat,
		Math.min(from[0], to[0]) - marginLng,
		Math.max(from[1], to[1]) + marginLat,
		Math.max(from[0], to[0]) + marginLng,
		ROUTING_TILE_ZOOM,
	);
	if (tiles.length > MAX_TILES_PER_LEG) return null;
	const tileUrlTemplate = await resolveTileUrl(styleUrl);
	const results = await Promise.all(tiles.map((t) => loadTileWays(tileUrlTemplate, t.z, t.x, t.y)));
	return results.flat();
}

// ─── Graph ──────────────────────────────────────────────────────────────────

/** Way ends closer than this are joined (tiles quantize coordinates, so a shared point may differ slightly). */
const JOIN_ENDPOINTS_METERS = 2;

/** Bucket size of the spatial grids, in degrees (about 110 m north to south). */
const GRID_SIZE_DEG = 0.001;

function gridKey(cx: number, cy: number): string {
	return `${cx},${cy}`;
}

function gridCellOf(p: LngLat): [number, number] {
	return [Math.floor(p[0] / GRID_SIZE_DEG), Math.floor(p[1] / GRID_SIZE_DEG)];
}

function neighbourKeys(p: LngLat, radius: number): string[] {
	const [cx, cy] = gridCellOf(p);
	const offsets = Array.from({ length: radius * 2 + 1 }, (_, i) => i - radius);
	return offsets.flatMap((dx) => offsets.map((dy) => gridKey(cx + dx, cy + dy)));
}

function exactKey(p: LngLat): string {
	return `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
}

// ─── Junctions without a shared vertex ──────────────────────────────────────

/** A way ending this close to another way joins it there (T junction). */
const T_JUNCTION_METERS = 2;

type SegmentRef = { way: number; seg: number };

/** Intersection of segments p1-p2 and q1-q2 as positions along both, or null. */
function segmentIntersection(p1: LngLat, p2: LngLat, q1: LngLat, q2: LngLat): { t: number; u: number } | null {
	const rx = p2[0] - p1[0];
	const ry = p2[1] - p1[1];
	const sx = q2[0] - q1[0];
	const sy = q2[1] - q1[1];
	const denom = rx * sy - ry * sx;
	if (denom === 0) return null;
	const qpx = q1[0] - p1[0];
	const qpy = q1[1] - p1[1];
	const t = (qpx * sy - qpy * sx) / denom;
	const u = (qpx * ry - qpy * rx) / denom;
	return t > 0 && t < 1 && u > 0 && u < 1 ? { t, u } : null;
}

/**
 * Vector tiles drop vertices that lie on a straight line, and that includes
 * many junctions in the middle of a straight street. This puts them back:
 * crossing segments get a shared vertex (unless one is a bridge or tunnel),
 * and a way that ends right next to another way gets connected to it.
 * Exported for tests.
 */
export function splitWaysAtJunctions(ways: WalkWay[]): WalkWay[] {
	const grid = new Map<string, SegmentRef[]>();
	for (const [wayIdx, way] of ways.entries()) {
		for (const [segIdx, b] of way.points.entries()) {
			if (segIdx === 0) continue;
			const a = way.points[segIdx - 1]!;
			const ref: SegmentRef = { way: wayIdx, seg: segIdx - 1 };
			const [x0, y0] = gridCellOf([Math.min(a[0], b[0]), Math.min(a[1], b[1])]);
			const [x1, y1] = gridCellOf([Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
			for (const x of Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i)) {
				for (const y of Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i)) {
					const key = gridKey(x, y);
					grid.set(key, [...(grid.get(key) ?? []), ref]);
				}
			}
		}
	}

	// Extra vertices per segment ("way:seg"), with their position along the segment.
	const splits = new Map<string, { t: number; point: LngLat }[]>();
	const addSplit = (ref: SegmentRef, t: number, point: LngLat) => {
		const key = `${ref.way}:${ref.seg}`;
		splits.set(key, [...(splits.get(key) ?? []), { t, point }]);
	};
	const segmentPoints = (ref: SegmentRef): [LngLat, LngLat] => [ways[ref.way]!.points[ref.seg]!, ways[ref.way]!.points[ref.seg + 1]!];

	// Crossings.
	const checked = new Set<string>();
	for (const bucket of grid.values()) {
		for (const [i, first] of bucket.entries()) {
			for (const second of bucket.slice(i + 1)) {
				if (first.way === second.way) continue;
				const pairKey = `${first.way}:${first.seg}|${second.way}:${second.seg}`;
				if (checked.has(pairKey)) continue;
				checked.add(pairKey);
				if (ways[first.way]!.crossesWithoutJunction || ways[second.way]!.crossesWithoutJunction) continue;
				const [p1, p2] = segmentPoints(first);
				const [q1, q2] = segmentPoints(second);
				const hit = segmentIntersection(p1, p2, q1, q2);
				if (!hit) continue;
				const point: LngLat = [p1[0] + (p2[0] - p1[0]) * hit.t, p1[1] + (p2[1] - p1[1]) * hit.t];
				addSplit(first, hit.t, point);
				addSplit(second, hit.u, point);
			}
		}
	}

	// T junctions: a way end next to another way is moved onto it.
	const movedEnds = new Map<string, LngLat>();
	for (const [wayIdx, way] of ways.entries()) {
		for (const endIdx of [0, way.points.length - 1]) {
			const end = way.points[endIdx]!;
			const nearest = neighbourKeys(end, 1)
				.flatMap((key) => grid.get(key) ?? [])
				.filter((ref) => ref.way !== wayIdx)
				.map((ref) => {
					const [a, b] = segmentPoints(ref);
					const { point, t } = projectOntoSegment(end, a, b);
					return { ref, point, t, distance: distanceMeters(end, point) };
				})
				.filter((c) => c.t > 0 && c.t < 1 && c.distance <= T_JUNCTION_METERS)
				.sort((x, y) => x.distance - y.distance)[0];
			if (!nearest) continue;
			addSplit(nearest.ref, nearest.t, nearest.point);
			movedEnds.set(`${wayIdx}:${endIdx}`, nearest.point);
		}
	}

	if (splits.size === 0 && movedEnds.size === 0) return ways;
	return ways.map((way, wayIdx) => {
		const points = way.points.flatMap((p, idx) => {
			const own = movedEnds.get(`${wayIdx}:${idx}`) ?? p;
			const extra = (splits.get(`${wayIdx}:${idx}`) ?? []).sort((x, y) => x.t - y.t).map((sp) => sp.point);
			return [own, ...extra];
		});
		return { ...way, points };
	});
}

// ─── Graph building ─────────────────────────────────────────────────────────

/** Builds the routing graph. Nodes are way vertices, shared vertices connect ways. */
export function buildWalkGraph(rawWays: WalkWay[]): WalkGraph {
	const ways = splitWaysAtJunctions(rawWays);
	const nodes: LngLat[] = [];
	const adjacency: WalkGraph['adjacency'] = [];
	const nodeByKey = new Map<string, number>();
	const endpointGrid = new Map<string, number[]>();
	const segmentGrid = new Map<string, GraphSegment[]>();

	const addNode = (p: LngLat): number => {
		const key = exactKey(p);
		const existing = nodeByKey.get(key);
		if (existing !== undefined) return existing;
		nodes.push(p);
		adjacency.push([]);
		nodeByKey.set(key, nodes.length - 1);
		return nodes.length - 1;
	};

	/** Way ends snap onto a nearby existing way end, so pieces cut at tile edges join up. */
	const addEndpointNode = (p: LngLat): number => {
		const near = neighbourKeys(p, 1)
			.flatMap((key) => endpointGrid.get(key) ?? [])
			.find((idx) => distanceMeters(nodes[idx]!, p) <= JOIN_ENDPOINTS_METERS);
		if (near !== undefined) return near;
		const idx = addNode(p);
		const key = gridKey(...gridCellOf(p));
		endpointGrid.set(key, [...(endpointGrid.get(key) ?? []), idx]);
		return idx;
	};

	for (const way of ways) {
		const lastIndex = way.points.length - 1;
		const nodeIds = way.points.map((p, i) => (i === 0 || i === lastIndex ? addEndpointNode(p) : addNode(p)));
		for (const [i, b] of nodeIds.entries()) {
			if (i === 0) continue;
			const a = nodeIds[i - 1]!;
			if (a === b) continue;
			const length = distanceMeters(nodes[a]!, nodes[b]!);
			const cost = length * way.costFactor;
			adjacency[a]!.push({ to: b, cost, length });
			adjacency[b]!.push({ to: a, cost, length });
			addSegmentToGrid(segmentGrid, nodes, { a, b, costFactor: way.costFactor });
		}
	}
	return { nodes, adjacency, segmentGrid };
}

function addSegmentToGrid(grid: Map<string, GraphSegment[]>, nodes: LngLat[], segment: GraphSegment): void {
	const pa = nodes[segment.a]!;
	const pb = nodes[segment.b]!;
	const [x0, y0] = gridCellOf([Math.min(pa[0], pb[0]), Math.min(pa[1], pb[1])]);
	const [x1, y1] = gridCellOf([Math.max(pa[0], pb[0]), Math.max(pa[1], pb[1])]);
	for (const x of Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i)) {
		for (const y of Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i)) {
			const key = gridKey(x, y);
			const bucket = grid.get(key);
			if (bucket) bucket.push(segment);
			else grid.set(key, [segment]);
		}
	}
}

// ─── Snapping ───────────────────────────────────────────────────────────────

/** A tap further away than this from any way is not snapped (straight line instead). */
export const MAX_SNAP_METERS = 150;

type Snap = { segment: GraphSegment; point: LngLat; distance: number };

function snapToGraph(graph: WalkGraph, p: LngLat): Snap | null {
	const radius = Math.ceil(MAX_SNAP_METERS / 100);
	const seen = new Set<GraphSegment>();
	const best: { snap: Snap | null } = { snap: null };
	for (const key of neighbourKeys(p, radius)) {
		for (const segment of graph.segmentGrid.get(key) ?? []) {
			if (seen.has(segment)) continue;
			seen.add(segment);
			const { point } = projectOntoSegment(p, graph.nodes[segment.a]!, graph.nodes[segment.b]!);
			const distance = distanceMeters(p, point);
			if (distance <= MAX_SNAP_METERS && (!best.snap || distance < best.snap.distance)) {
				best.snap = { segment, point, distance };
			}
		}
	}
	return best.snap;
}

// ─── Shortest path (A*) ─────────────────────────────────────────────────────

type HeapEntry = { node: number; priority: number };

/** Minimal binary heap for the A* open set. */
class MinHeap {
	private readonly items: HeapEntry[] = [];

	get size(): number {
		return this.items.length;
	}

	push(entry: HeapEntry): void {
		this.items.push(entry);
		const pos = { i: this.items.length - 1 };
		while (pos.i > 0) {
			const parent = (pos.i - 1) >> 1;
			if (this.items[parent]!.priority <= this.items[pos.i]!.priority) break;
			this.swap(parent, pos.i);
			pos.i = parent;
		}
	}

	pop(): HeapEntry | undefined {
		const top = this.items[0];
		const last = this.items.pop();
		if (top === undefined || last === undefined || this.items.length === 0) return top;
		this.items[0] = last;
		const pos = { i: 0 };
		while (true) {
			const left = pos.i * 2 + 1;
			const right = left + 1;
			const smallestLeft = left < this.items.length && this.items[left]!.priority < this.items[pos.i]!.priority ? left : pos.i;
			const smallest = right < this.items.length && this.items[right]!.priority < this.items[smallestLeft]!.priority ? right : smallestLeft;
			if (smallest === pos.i) break;
			this.swap(smallest, pos.i);
			pos.i = smallest;
		}
		return top;
	}

	private swap(a: number, b: number): void {
		const tmp = this.items[a]!;
		this.items[a] = this.items[b]!;
		this.items[b] = tmp;
	}
}

/** Searching stops after this many settled nodes, a safety net for huge graphs. */
const MAX_SETTLED_NODES = 250_000;

/**
 * Shortest walking path between two snaps. Start and goal sit somewhere on a
 * segment, so both segment ends are seeded with their partial cost.
 */
function shortestPath(graph: WalkGraph, start: Snap, goal: Snap): LngLat[] | null {
	const goalPoint = goal.point;
	const heuristic = (node: number) => distanceMeters(graph.nodes[node]!, goalPoint);
	const goalCost = new Map<number, number>([
		[goal.segment.a, distanceMeters(graph.nodes[goal.segment.a]!, goalPoint) * goal.segment.costFactor],
		[goal.segment.b, distanceMeters(graph.nodes[goal.segment.b]!, goalPoint) * goal.segment.costFactor],
	]);

	const cost = new Map<number, number>();
	const prev = new Map<number, number>();
	const settled = new Set<number>();
	const heap = new MinHeap();
	for (const node of [start.segment.a, start.segment.b]) {
		const c = distanceMeters(start.point, graph.nodes[node]!) * start.segment.costFactor;
		if (c < (cost.get(node) ?? Infinity)) {
			cost.set(node, c);
			heap.push({ node, priority: c + heuristic(node) });
		}
	}

	const best: { node: number | null; total: number } = { node: null, total: Infinity };
	while (heap.size > 0 && settled.size < MAX_SETTLED_NODES) {
		const entry = heap.pop()!;
		if (entry.priority >= best.total) break;
		if (settled.has(entry.node)) continue;
		settled.add(entry.node);
		const nodeCost = cost.get(entry.node)!;
		const toGoal = goalCost.get(entry.node);
		if (toGoal !== undefined && nodeCost + toGoal < best.total) {
			best.node = entry.node;
			best.total = nodeCost + toGoal;
		}
		for (const edge of graph.adjacency[entry.node]!) {
			if (settled.has(edge.to)) continue;
			const next = nodeCost + edge.cost;
			if (next < (cost.get(edge.to) ?? Infinity)) {
				cost.set(edge.to, next);
				prev.set(edge.to, entry.node);
				heap.push({ node: edge.to, priority: next + heuristic(edge.to) });
			}
		}
	}
	if (best.node === null) return null;

	const nodePath: number[] = [best.node];
	while (prev.has(nodePath.at(-1)!)) nodePath.push(prev.get(nodePath.at(-1)!)!);
	nodePath.reverse();
	return [start.point, ...nodePath.map((n) => graph.nodes[n]!), goalPoint];
}

function dedupe(path: LngLat[]): LngLat[] {
	return path.filter((p, i) => i === 0 || p[0] !== path[i - 1]![0] || p[1] !== path[i - 1]![1]);
}

export function straightLeg(from: LngLat, to: LngLat): WalkLeg {
	return { path: [from, to], distanceMeters: distanceMeters(from, to), routed: false };
}

/** Finds the walking path between two points in an already built graph. */
export function routeInGraph(graph: WalkGraph, from: LngLat, to: LngLat): WalkLeg {
	const start = snapToGraph(graph, from);
	const goal = snapToGraph(graph, to);
	if (!start || !goal) return straightLeg(from, to);

	// Both points on the same piece of way: walk straight along it.
	const sameSegment = start.segment === goal.segment;
	const path = sameSegment ? [start.point, goal.point] : shortestPath(graph, start, goal);
	if (!path) return straightLeg(from, to);
	const cleaned = dedupe(path);
	if (cleaned.length < 2) return straightLeg(from, to);
	return { path: cleaned, distanceMeters: pathLengthMeters(cleaned), routed: true };
}

/**
 * Finds the walking path between two points, downloading the tiles it needs.
 * Never throws: any problem gives a straight line.
 */
export async function routeWalkingLeg(from: LngLat, to: LngLat): Promise<WalkLeg> {
	try {
		const ways = await fetchWalkWaysBetween(from, to);
		if (!ways || ways.length === 0) return straightLeg(from, to);
		return routeInGraph(buildWalkGraph(ways), from, to);
	} catch (err) {
		console.warn('[WalkRouter] Routing failed, using a straight line:', err);
		return straightLeg(from, to);
	}
}
