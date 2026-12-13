/**
 * Hex-tile overlay script for Geonexia.
 *
 * This self-contained IIFE is injected into the MapLibre map HTML via the
 * `injectScript` prop on the `MyMap` component. It hooks into the map's
 * `_mapExtensions` API to:
 *   – Render an H3-based hexagonal grid over the map viewport.
 *   – Notify React Native of viewport changes so that it can compute H3 cells
 *     using H3Helper and send back the GeoJSON via a `hexTileGeoJson` message.
 *   – Handle `hexTileLayer` messages to activate/configure/deactivate the grid.
 *   – Fire `{ tag: 'HexTileClicked', h3Index }` to React Native when the user
 *     taps a hex cell.
 *
 * Hex cell computation is intentionally kept on the React Native side so that
 * the existing H3Helper (helpers/H3Helper.ts) can be reused directly.
 */
export const HEX_TILE_SCRIPT = `
(function () {
  // ── Configuration (can be overridden via hexTileLayer message) ─────────────
  // hexTileActive starts as true because injecting this script means the caller
  // wants the hex-tile grid shown immediately. Send { hexTileLayer: null } to
  // hide it or { hexTileLayer: { color, strokeColor } } to reconfigure.
  // H3 resolution and cell computation are controlled on the React Native side
  // via the H3Helper; this script only renders the GeoJSON it receives.
  var hexTileActive = true;
  var hexDebugPointsVisible = false;
  var hexTileColor = 'rgba(0, 0, 0, 0)';
  // Hex border: light gray, low opacity
  var hexTileStrokeColor = '#d1d5db';
  // Level-based fill colours: transparent by default; hex textures replace the coloured fill.
  var HEX_COLOR_LEVEL_MIN = 'rgba(0,0,0,0)';
  var HEX_COLOR_LEVEL_MAX = 'rgba(0,0,0,0)';
  var HEX_OPACITY_LEVEL_MIN = 0.0;
  var HEX_OPACITY_LEVEL_MAX = 0.0;
  // Hex grid line appearance (user-adjustable via hexLineOpacity / hexLineWidth messages)
  var HEX_LINE_OPACITY_SCALE = 1.0;  // multiplier applied to the zoom-dependent base opacity
  var HEX_LINE_WIDTH_SCALE = 1.0;    // multiplier applied to the zoom-dependent base width
  // Territory border: deep green line between level-0 and level>0 tiles.
  // It always follows the exact hex edges (no smoothing) so the territory
  // shows which tiles belong to it. A soft white halo underneath keeps it
  // readable on any map style.
  var HEX_BORDER_COLOR = '#166534';
  var HEX_BORDER_WIDTH = ['interpolate', ['linear'], ['zoom'], 10, 1.6, 14, 2.6, 17, 3.6];
  var HEX_BORDER_OPACITY = 0.9;
  var HEX_BORDER_HALO_COLOR = '#ffffff';
  var HEX_BORDER_HALO_WIDTH = ['interpolate', ['linear'], ['zoom'], 10, 4, 14, 6, 17, 8];
  var HEX_BORDER_HALO_OPACITY = 0.45;
  // Territory area: light green fill on every tile inside the border.
  var HEX_TERRITORY_FILL_LAYER = 'hex-territory-fill';
  var HEX_TERRITORY_FILL_COLOR = '#22c55e';
  var HEX_TERRITORY_FILL_OPACITY = 0.18;
  // Walk path: red line for the way the user has physically walked. Drawn on a
  // white casing with rounded curves (Chaikin smoothing of the cell-centre chain).
  var WALK_PATH_COLOR = '#e11d48';
  var WALK_PATH_WIDTH = ['interpolate', ['linear'], ['zoom'], 10, 2, 14, 3, 17, 5];
  var WALK_PATH_CASING_COLOR = '#ffffff';
  var WALK_PATH_CASING_WIDTH = ['interpolate', ['linear'], ['zoom'], 10, 3.5, 14, 5.5, 17, 8.5];
  var WALK_PATH_CASING_OPACITY = 0.85;
  var WALK_PATH_SMOOTH_ITERATIONS = 3;
  var WALK_PATH_AVERAGE_RADIUS = 2;
  // User option "smooth map lines" (hexSmoothLines message). Only the walk
  // path is smoothed. When off, it is drawn as the raw cell-centre chain.
  var smoothLinesEnabled = true;
  var lastBorderEdges = null;
  var lastWalkPath = null;
  function applyBorderData() {
    var borderSrc = map && map.getSource(HEX_BORDER_SOURCE);
    if (!borderSrc || !lastBorderEdges) return;
    borderSrc.setData(lastBorderEdges);
  }
  // Normal mode: only explored tiles (level > 0) form the territory.
  // Route outline mode: every tile of the route belongs to the area.
  function territoryFillFilter() {
    var notColored = ['!', ['has', 'colorIndex']];
    if (routeOutlineMode) return notColored;
    return ['all', notColored, ['>', ['coalesce', ['get', 'level'], 0], 0]];
  }
  function applyWalkPathData() {
    var walkSrc = map && map.getSource(HEX_WALK_PATH_SOURCE);
    if (!walkSrc || !lastWalkPath) return;
    walkSrc.setData(smoothLinesEnabled ? smoothLineCollection(lastWalkPath, WALK_PATH_SMOOTH_ITERATIONS, WALK_PATH_AVERAGE_RADIUS) : lastWalkPath);
  }

  // ── MapLibre source / layer IDs ───────────────────────────────────────────
  var HEX_TILE_SOURCE = 'hex-tile-source';
  var HEX_TILE_FILL_LAYER = 'hex-tile-fill';
  var HEX_TILE_STROKE_LAYER = 'hex-tile-stroke';
  var HEX_BORDER_SOURCE = 'hex-border-source';
  var HEX_BORDER_LAYER = 'hex-border-layer';
  var HEX_BORDER_HALO_LAYER = 'hex-border-halo-layer';
  var HEX_WALK_PATH_SOURCE = 'hex-walk-path-source';
  var HEX_WALK_PATH_LAYER = 'hex-walk-path-layer';
  var HEX_WALK_PATH_CASING_LAYER = 'hex-walk-path-casing-layer';
  var HEX_VERTICES_SOURCE = 'hex-vertices-source';
  var HEX_VERTICES_LAYER = 'hex-vertices-layer';
  var HEX_CENTERS_SOURCE = 'hex-centers-source';
  var HEX_CENTERS_LAYER = 'hex-centers-layer';
  var HEX_MIDPOINTS_SOURCE = 'hex-midpoints-source';
  var HEX_MIDPOINTS_LAYER = 'hex-midpoints-layer';
  // Enclosed area: tiles inside the loop that were not walked on. A lighter
  // green than the walked tiles (territory fill) so both stay recognisable.
  var HEX_ENCLOSED_SOURCE = 'hex-enclosed-source';
  var HEX_ENCLOSED_FILL_LAYER = 'hex-enclosed-fill';
  var HEX_ENCLOSED_STROKE_LAYER = 'hex-enclosed-stroke';
  var HEX_ENCLOSED_FILL_COLOR = '#86efac'; // light green
  var HEX_ENCLOSED_FILL_OPACITY = 0.22;
  var HEX_ENCLOSED_STROKE_COLOR = '#16a34a'; // green
  // Measure mode: draw tapped waypoints and the connecting polyline
  var MEASURE_ROUTE_SOURCE = 'measure-route-source';
  var MEASURE_ROUTE_LAYER = 'measure-route-layer';
  var MEASURE_POINTS_SOURCE = 'measure-points-source';
  var MEASURE_POINTS_LAYER = 'measure-points-layer';
  var MEASURE_ROUTE_COLOR = '#f97316'; // orange
  var measureModeActive = false;
  // Colours assigned to midpoints between the hex centre and each corner vertex,
  // cycling through: red, orange, yellow, blue, white, black.
  var MIDPOINT_COLORS = ['#ef4444', '#f97316', '#eab308', '#3b82f6', '#ffffff', '#000000'];
  // Route outline mode: when enabled (routes/[id] screen), border edges are
  // computed from tile count alone (outer-boundary only, ignoring level), and
  // the enclosed-area stroke is hidden.
  var routeOutlineMode = false;
  // ── Search highlight: red border for tiles matching the active search ─────
  var HEX_SEARCH_HIGHLIGHT_SOURCE = 'hex-search-highlight-source';
  var HEX_SEARCH_HIGHLIGHT_LAYER = 'hex-search-highlight-layer';
  var HEX_SEARCH_HIGHLIGHT_COLOR = '#ef4444'; // red
  // ── Route edit overlay: neighbor highlight + action labels ───────────────
  var ROUTE_EDIT_NEIGHBOR_SOURCE = 'route-edit-neighbor-source';
  var ROUTE_EDIT_NEIGHBOR_FILL_LAYER = 'route-edit-neighbor-fill';
  var ROUTE_EDIT_NEIGHBOR_STROKE_LAYER = 'route-edit-neighbor-stroke';
  var ROUTE_EDIT_LABELS_SOURCE = 'route-edit-labels-source';
  var ROUTE_EDIT_LABELS_LAYER = 'route-edit-labels';

  // ── Empty FeatureCollection used as initial / cleared state ───────────────
  var EMPTY_FC = { type: 'FeatureCollection', features: [] };

  // Route planner (app/routes/plan.tsx): start point and checkpoints.
  var ROUTE_PLAN_POINTS_SOURCE = 'route-plan-points-source';
  var ROUTE_PLAN_POINTS_LAYER = 'route-plan-points';
  var ROUTE_PLAN_LABELS_LAYER = 'route-plan-labels';
  var routePlanModeActive = false;

  // ── Build GeoJSON FeatureCollection of unique hex polygon vertices ───────
  // Extracts every corner point from the polygon rings and deduplicates them.
  // Used to render green dots at all hex tile corner positions.
  function buildVerticesGeoJson(features) {
    var PRECISION = 6;
    var seen = {};
    var points = [];
    for (var i = 0; i < features.length; i++) {
      var ring = features[i].geometry && features[i].geometry.coordinates && features[i].geometry.coordinates[0];
      if (!ring) continue;
      // Polygon rings are closed (last vertex === first); skip the last to avoid duplicates.
      for (var j = 0; j < ring.length - 1; j++) {
        var key = ring[j][0].toFixed(PRECISION) + ',' + ring[j][1].toFixed(PRECISION);
        if (!seen[key]) {
          seen[key] = true;
          points.push({ type: 'Feature', geometry: { type: 'Point', coordinates: ring[j] }, properties: {} });
        }
      }
    }
    return { type: 'FeatureCollection', features: points };
  }

  // ── Compute territory border edges ────────────────────────────────────────
  // Returns a GeoJSON FeatureCollection of LineString features representing
  // the edges that lie between a level-0 tile and a level>0 tile.
  // The GeoJSON received from React Native includes ALL tiles in the viewport
  // (level 0 and above), so shared edges between adjacent tiles appear twice.
  // A border edge is therefore one that appears exactly twice and where one
  // tile is level 0 and the other is level > 0.
  function buildBorderEdges(features) {
    // 6 decimal places ≈ 0.1 m precision at the equator – sufficient to
    // uniquely identify shared hex polygon vertices without floating-point drift.
    var PRECISION = 6;
    function edgeKey(v1, v2) {
      var s1 = v1[0].toFixed(PRECISION) + ',' + v1[1].toFixed(PRECISION);
      var s2 = v2[0].toFixed(PRECISION) + ',' + v2[1].toFixed(PRECISION);
      return s1 < s2 ? s1 + '|' + s2 : s2 + '|' + s1;
    }

    var edgeMap = {};
    for (var i = 0; i < features.length; i++) {
      var feature = features[i];
      var level = (feature.properties && feature.properties.level) || 0;
      var ring = feature.geometry && feature.geometry.coordinates && feature.geometry.coordinates[0];
      if (!ring) continue;
      for (var j = 0; j < ring.length - 1; j++) {
        var key = edgeKey(ring[j], ring[j + 1]);
        if (!edgeMap[key]) {
          edgeMap[key] = { coords: [ring[j], ring[j + 1]], minLevel: level, maxLevel: level, count: 0 };
        }
        if (level < edgeMap[key].minLevel) edgeMap[key].minLevel = level;
        if (level > edgeMap[key].maxLevel) edgeMap[key].maxLevel = level;
        edgeMap[key].count += 1;
      }
    }

    var borderFeatures = [];
    for (var k in edgeMap) {
      var entry = edgeMap[k];
      // Interior border: shared by exactly two tiles, one level-0 and one level>0.
      // Outer boundary: the edge belongs to only one tile in the viewport (count===1)
      // because the neighbouring tile lies outside the rendered disk – that
      // neighbour is implicitly unvisited (level 0), so the edge is still a border.
      var isInteriorBorder = entry.count === 2 && entry.minLevel === 0 && entry.maxLevel > 0;
      var isOuterBorder = entry.count === 1 && entry.maxLevel > 0;
      if (isInteriorBorder || isOuterBorder) {
        borderFeatures.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: entry.coords },
          properties: {},
        });
      }
    }

    return { type: 'FeatureCollection', features: borderFeatures };
  }

  // ── Rounded line rendering ───────────────────────────────────────────────
  // Border edges and walk-path edges arrive as many tiny two-point segments.
  // chainLineSegments joins them into continuous polylines (stopping at
  // junctions and dead ends, detecting closed rings), and chaikinSmooth rounds
  // the corners so the map shows smooth curves instead of hard hex zig-zags.
  function chainLineSegments(features) {
    var PRECISION = 7;
    function pointKey(pt) {
      return pt[0].toFixed(PRECISION) + ',' + pt[1].toFixed(PRECISION);
    }
    var segments = [];
    var adjacency = {};
    var points = {};
    for (var i = 0; i < features.length; i++) {
      var coords = features[i] && features[i].geometry && features[i].geometry.coordinates;
      if (!coords || coords.length < 2) continue;
      for (var c = 0; c < coords.length - 1; c++) {
        var ka = pointKey(coords[c]);
        var kb = pointKey(coords[c + 1]);
        if (ka === kb) continue;
        points[ka] = coords[c];
        points[kb] = coords[c + 1];
        var idx = segments.length;
        segments.push([ka, kb]);
        (adjacency[ka] = adjacency[ka] || []).push(idx);
        (adjacency[kb] = adjacency[kb] || []).push(idx);
      }
    }
    var used = new Array(segments.length);
    function walk(startKey, firstSeg) {
      var line = [points[startKey]];
      var current = startKey;
      var seg = firstSeg;
      while (seg !== -1) {
        used[seg] = true;
        var next = segments[seg][0] === current ? segments[seg][1] : segments[seg][0];
        line.push(points[next]);
        current = next;
        seg = -1;
        var nextEdges = adjacency[current];
        if (current !== startKey && nextEdges.length === 2) {
          for (var n = 0; n < 2; n++) {
            if (!used[nextEdges[n]]) seg = nextEdges[n];
          }
        }
      }
      return { coords: line, closed: current === startKey && line.length > 3 };
    }
    var lines = [];
    // Open chains: start at every dead end or junction
    for (var key in adjacency) {
      if (adjacency[key].length === 2) continue;
      for (var e = 0; e < adjacency[key].length; e++) {
        if (!used[adjacency[key][e]]) lines.push(walk(key, adjacency[key][e]));
      }
    }
    // Remaining segments form closed rings
    for (var s = 0; s < segments.length; s++) {
      if (!used[s]) lines.push(walk(segments[s][0], s));
    }
    return lines;
  }

  // Moving average over the chain: removes the small stair steps of the
  // cell-centre path before the corners get rounded. Open chains keep their
  // end points so junctions still meet exactly.
  function movingAverage(coords, closed, radius) {
    if (radius <= 0 || coords.length < 3) return coords;
    var ring = closed ? coords.slice(0, coords.length - 1) : coords;
    var n = ring.length;
    var out = [];
    for (var i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) { out.push(ring[i]); continue; }
      var sx = 0, sy = 0, count = 0;
      for (var k = -radius; k <= radius; k++) {
        var j = i + k;
        if (closed) j = ((j % n) + n) % n;
        else if (j < 0 || j >= n) continue;
        sx += ring[j][0];
        sy += ring[j][1];
        count++;
      }
      out.push([sx / count, sy / count]);
    }
    if (closed) out.push(out[0]);
    return out;
  }

  function chaikinSmooth(coords, closed, iterations) {
    var result = coords;
    for (var it = 0; it < iterations; it++) {
      if (result.length < 3) return result;
      var out = [];
      var count = result.length - 1;
      if (!closed) out.push(result[0]);
      for (var i = 0; i < count; i++) {
        var p = result[i];
        var q = result[i + 1];
        var isFirst = !closed && i === 0;
        var isLast = !closed && i === count - 1;
        if (!isFirst) out.push([0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]]);
        if (!isLast) out.push([0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]);
      }
      if (closed) out.push(out[0]);
      else out.push(result[result.length - 1]);
      result = out;
    }
    return result;
  }

  function smoothLineCollection(fc, iterations, averageRadius) {
    var features = (fc && fc.features) || [];
    if (features.length === 0 || iterations <= 0) return fc || EMPTY_FC;
    var lines = chainLineSegments(features);
    var smoothed = [];
    for (var i = 0; i < lines.length; i++) {
      smoothed.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: chaikinSmooth(movingAverage(lines[i].coords, lines[i].closed, averageRadius || 0), lines[i].closed, iterations) },
        properties: {},
      });
    }
    return { type: 'FeatureCollection', features: smoothed };
  }

  // ── Compute route-tile outer-boundary edges ───────────────────────────────
  // Returns a GeoJSON FeatureCollection of LineString features for every edge
  // that belongs to exactly ONE tile in the provided feature set (i.e. the
  // outer perimeter of the tile group). Level is ignored so this works even
  // when all tiles share the same level value.
  function buildRouteBorderEdges(features) {
    var PRECISION = 6;
    function edgeKey(v1, v2) {
      var s1 = v1[0].toFixed(PRECISION) + ',' + v1[1].toFixed(PRECISION);
      var s2 = v2[0].toFixed(PRECISION) + ',' + v2[1].toFixed(PRECISION);
      return s1 < s2 ? s1 + '|' + s2 : s2 + '|' + s1;
    }
    var edgeCount = {};
    var edgeCoords = {};
    for (var i = 0; i < features.length; i++) {
      var ring = features[i].geometry && features[i].geometry.coordinates && features[i].geometry.coordinates[0];
      if (!ring) continue;
      for (var j = 0; j < ring.length - 1; j++) {
        var key = edgeKey(ring[j], ring[j + 1]);
        edgeCoords[key] = [ring[j], ring[j + 1]];
        edgeCount[key] = (edgeCount[key] || 0) + 1;
      }
    }
    var borderFeatures = [];
    for (var k in edgeCount) {
      if (edgeCount[k] === 1) {
        borderFeatures.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: edgeCoords[k] },
          properties: {},
        });
      }
    }
    return { type: 'FeatureCollection', features: borderFeatures };
  }

  // ── Build GeoJSON FeatureCollection of hex polygon centroids ─────────────
  // Computes the centroid of each polygon by averaging its vertices (excluding
  // the closing duplicate). The result is a Point feature at the exact centre
  // of each hex tile, used to render a small purple dot per hexagon.
  function buildCentersGeoJson(features) {
    var points = [];
    for (var i = 0; i < features.length; i++) {
      var feature = features[i];
      var ring = feature.geometry && feature.geometry.coordinates && feature.geometry.coordinates[0];
      if (!ring || ring.length < 2) continue;
      // Polygon rings are closed (last === first); exclude the last vertex.
      var n = ring.length - 1;
      var sumLng = 0, sumLat = 0;
      for (var j = 0; j < n; j++) {
        sumLng += ring[j][0];
        sumLat += ring[j][1];
      }
      points.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [sumLng / n, sumLat / n] },
        properties: {},
      });
    }
    return { type: 'FeatureCollection', features: points };
  }

  // ── Build GeoJSON FeatureCollection of midpoints between centre and corners ─
  // For each hex polygon, computes the centroid and then the midpoint between
  // the centroid and each of the 6 corner vertices. Each midpoint is assigned
  // one of six colours in order: red, orange, yellow, blue, white, black.
  function buildMidpointsGeoJson(features) {
    var points = [];
    for (var i = 0; i < features.length; i++) {
      var feature = features[i];
      var ring = feature.geometry && feature.geometry.coordinates && feature.geometry.coordinates[0];
      if (!ring || ring.length < 2) continue;
      // Polygon rings are closed (last === first); exclude the last vertex.
      var n = ring.length - 1;
      var sumLng = 0, sumLat = 0;
      for (var j = 0; j < n; j++) {
        sumLng += ring[j][0];
        sumLat += ring[j][1];
      }
      var centerLng = sumLng / n;
      var centerLat = sumLat / n;
      for (var j = 0; j < n; j++) {
        var color = MIDPOINT_COLORS[j % MIDPOINT_COLORS.length];
        points.push({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [(centerLng + ring[j][0]) / 2, (centerLat + ring[j][1]) / 2],
          },
          properties: { midpointColor: color },
        });
      }
    }
    return { type: 'FeatureCollection', features: points };
  }

  // ── Measure route layer ───────────────────────────────────────────────────
  // Draws the tapped waypoints (circles) and connecting polyline for measure mode.
  function updateMeasureRouteLayer(coords) {
    if (!map) return;
    var fc = {
      type: 'FeatureCollection',
      features: coords && coords.length >= 2 ? [{
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: {}
      }] : []
    };
    if (map.getSource(MEASURE_ROUTE_SOURCE)) {
      map.getSource(MEASURE_ROUTE_SOURCE).setData(fc);
    } else {
      map.addSource(MEASURE_ROUTE_SOURCE, { type: 'geojson', data: fc });
      map.addLayer({
        id: MEASURE_ROUTE_LAYER,
        type: 'line',
        source: MEASURE_ROUTE_SOURCE,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': MEASURE_ROUTE_COLOR,
          'line-width': 3,
          'line-dasharray': [2, 1],
          'line-opacity': 0.9,
        }
      });
    }
  }

  function updateMeasurePointsLayer(points) {
    if (!map) return;
    var features = (points || []).map(function(p) {
      return { type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: {} };
    });
    var fc = { type: 'FeatureCollection', features: features };
    if (map.getSource(MEASURE_POINTS_SOURCE)) {
      map.getSource(MEASURE_POINTS_SOURCE).setData(fc);
    } else {
      map.addSource(MEASURE_POINTS_SOURCE, { type: 'geojson', data: fc });
      map.addLayer({
        id: MEASURE_POINTS_LAYER,
        type: 'circle',
        source: MEASURE_POINTS_SOURCE,
        paint: {
          'circle-radius': 6,
          'circle-color': MEASURE_ROUTE_COLOR,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 1,
        }
      });
    }
  }

  // ── Notify React Native about the current viewport ────────────────────────
  function notifyViewport() {
    if (!hexTileActive || !map) return;
    var bounds = map.getBounds();
    sendToRN({
      tag: 'MapViewportChanged',
      bounds: {
        north: bounds.getNorth(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        west: bounds.getWest(),
      },
      zoom: map.getZoom(),
    });
  }

  // ── Layer management ──────────────────────────────────────────────────────
  // ── Route edit overlay layers ─────────────────────────────────────────────
  // Added lazily when the first routeEditLabels/routeEditNeighbors message
  // arrives so they are always rendered on top of the base hex tile layers.
  function addRouteEditLayers() {
    if (!map || map.getSource(ROUTE_EDIT_NEIGHBOR_SOURCE)) return;
    map.addSource(ROUTE_EDIT_NEIGHBOR_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: ROUTE_EDIT_NEIGHBOR_FILL_LAYER,
      type: 'fill',
      source: ROUTE_EDIT_NEIGHBOR_SOURCE,
      paint: {
        'fill-color': '#3b82f6',
        'fill-opacity': 0.45,
      },
    });
    map.addLayer({
      id: ROUTE_EDIT_NEIGHBOR_STROKE_LAYER,
      type: 'line',
      source: ROUTE_EDIT_NEIGHBOR_SOURCE,
      paint: {
        'line-color': '#1d4ed8',
        'line-width': 2,
        'line-opacity': 0.9,
      },
    });
    map.addSource(ROUTE_EDIT_LABELS_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: ROUTE_EDIT_LABELS_LAYER,
      type: 'symbol',
      source: ROUTE_EDIT_LABELS_SOURCE,
      layout: {
        'text-field': ['get', 'label'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 12, 13, 18, 16, 24],
        'text-anchor': 'center',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': '#000000',
        'text-halo-width': 2,
      },
    });
  }

  // Circles with a number for the planner's points. Feature properties:
  // index (position in the list), label, color, radius.
  function ensureRoutePlanLayers() {
    if (!map || map.getSource(ROUTE_PLAN_POINTS_SOURCE)) return;
    map.addSource(ROUTE_PLAN_POINTS_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: ROUTE_PLAN_POINTS_LAYER,
      type: 'circle',
      source: ROUTE_PLAN_POINTS_SOURCE,
      paint: {
        'circle-radius': ['coalesce', ['get', 'radius'], 11],
        'circle-color': ['coalesce', ['get', 'color'], '#2563eb'],
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#ffffff',
        'circle-pitch-alignment': 'map',
      },
    });
    // Labels need the style's glyphs. Without them the circles still work.
    try {
      map.addLayer({
        id: ROUTE_PLAN_LABELS_LAYER,
        type: 'symbol',
        source: ROUTE_PLAN_POINTS_SOURCE,
        layout: {
          'text-field': ['get', 'label'],
          'text-size': 12,
          'text-anchor': 'center',
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        },
        paint: { 'text-color': '#ffffff' },
      });
    } catch (labelError) {
      // Style without glyphs: keep the circles only.
    }
  }

  function removeRouteEditLayers() {
    if (!map) return;
    if (map.getLayer(ROUTE_EDIT_LABELS_LAYER)) map.removeLayer(ROUTE_EDIT_LABELS_LAYER);
    if (map.getSource(ROUTE_EDIT_LABELS_SOURCE)) map.removeSource(ROUTE_EDIT_LABELS_SOURCE);
    if (map.getLayer(ROUTE_EDIT_NEIGHBOR_STROKE_LAYER)) map.removeLayer(ROUTE_EDIT_NEIGHBOR_STROKE_LAYER);
    if (map.getLayer(ROUTE_EDIT_NEIGHBOR_FILL_LAYER)) map.removeLayer(ROUTE_EDIT_NEIGHBOR_FILL_LAYER);
    if (map.getSource(ROUTE_EDIT_NEIGHBOR_SOURCE)) map.removeSource(ROUTE_EDIT_NEIGHBOR_SOURCE);
  }

  function addHexTileLayer() {
    if (!map || map.getSource(HEX_TILE_SOURCE)) return;
    // Enclosed area layer rendered first (below the main hex tile fill)
    map.addSource(HEX_ENCLOSED_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_ENCLOSED_FILL_LAYER,
      type: 'fill',
      source: HEX_ENCLOSED_SOURCE,
      paint: { 'fill-color': HEX_ENCLOSED_FILL_COLOR, 'fill-opacity': HEX_ENCLOSED_FILL_OPACITY, 'fill-antialias': false },
    });
    map.addLayer({
      id: HEX_ENCLOSED_STROKE_LAYER,
      type: 'line',
      source: HEX_ENCLOSED_SOURCE,
      paint: {
        'line-color': HEX_ENCLOSED_STROKE_COLOR,
        'line-width': 0.5,
        'line-opacity': routeOutlineMode ? 0 : 0.4,
      },
    });
    map.addSource(HEX_TILE_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_TILE_FILL_LAYER,
      type: 'fill',
      source: HEX_TILE_SOURCE,
      paint: {
        'fill-color': ['case',
          ['has', 'colorIndex'],
          ['match', ['get', 'colorIndex'],
            0, '#ffffff',
            1, '#ef4444',
            2, '#eab308',
            3, '#22c55e',
            4, '#3b82f6',
            5, '#a855f7',
            6, '#f97316',
            '#ffffff'
          ],
          ['case',
            ['==', ['get', 'level'], 0], hexTileColor,
            ['interpolate', ['linear'], ['get', 'level'],
              1, HEX_COLOR_LEVEL_MIN,
              10, HEX_COLOR_LEVEL_MAX
            ]
          ]
        ],
        'fill-opacity': ['case',
          ['has', 'colorIndex'],
          0.75,
          ['case',
            ['==', ['get', 'level'], 0], 0,
            ['interpolate', ['linear'], ['get', 'level'],
              1, HEX_OPACITY_LEVEL_MIN,
              10, HEX_OPACITY_LEVEL_MAX
            ]
          ]
        ],
      },
    });
    map.addLayer({
      id: HEX_TERRITORY_FILL_LAYER,
      type: 'fill',
      source: HEX_TILE_SOURCE,
      filter: territoryFillFilter(),
      paint: {
        'fill-color': HEX_TERRITORY_FILL_COLOR,
        'fill-opacity': HEX_TERRITORY_FILL_OPACITY,
        'fill-antialias': false,
      },
    });
    map.addLayer({
      id: HEX_TILE_STROKE_LAYER,
      type: 'line',
      source: HEX_TILE_SOURCE,
      paint: {
        'line-color': hexTileStrokeColor,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.8 * HEX_LINE_WIDTH_SCALE, 12, 2.0 * HEX_LINE_WIDTH_SCALE, 15, 1.4 * HEX_LINE_WIDTH_SCALE],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.5 * HEX_LINE_OPACITY_SCALE, 12, 0.4 * HEX_LINE_OPACITY_SCALE, 15, 0.3 * HEX_LINE_OPACITY_SCALE],
      },
    });
    // Territory border: separate source/layer for thick dark boundary lines
    map.addSource(HEX_BORDER_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_BORDER_HALO_LAYER,
      type: 'line',
      source: HEX_BORDER_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': HEX_BORDER_HALO_COLOR,
        'line-width': HEX_BORDER_HALO_WIDTH,
        'line-opacity': HEX_BORDER_HALO_OPACITY,
        'line-blur': 1.5,
      },
    });
    map.addLayer({
      id: HEX_BORDER_LAYER,
      type: 'line',
      source: HEX_BORDER_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': HEX_BORDER_COLOR,
        'line-width': HEX_BORDER_WIDTH,
        'line-opacity': HEX_BORDER_OPACITY,
      },
    });
    // Walk path: red lines connecting centres of adjacent visited tiles
    map.addSource(HEX_WALK_PATH_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_WALK_PATH_CASING_LAYER,
      type: 'line',
      source: HEX_WALK_PATH_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WALK_PATH_CASING_COLOR,
        'line-width': WALK_PATH_CASING_WIDTH,
        'line-opacity': WALK_PATH_CASING_OPACITY,
      },
    });
    map.addLayer({
      id: HEX_WALK_PATH_LAYER,
      type: 'line',
      source: HEX_WALK_PATH_SOURCE,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': WALK_PATH_COLOR,
        'line-width': WALK_PATH_WIDTH,
        'line-opacity': 1,
      },
    });
    // Hex tile corner vertices: green dots at every polygon vertex
    map.addSource(HEX_VERTICES_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_VERTICES_LAYER,
      type: 'circle',
      source: HEX_VERTICES_SOURCE,
      layout: { visibility: hexDebugPointsVisible ? 'visible' : 'none' },
      paint: {
        'circle-radius': 4,
        'circle-color': '#22c55e',
        'circle-stroke-width': 1,
        'circle-stroke-color': '#166534',
        'circle-opacity': 0.9,
      },
    });
    // Hex tile centres: small purple dot at the exact centre of each hexagon
    map.addSource(HEX_CENTERS_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_CENTERS_LAYER,
      type: 'circle',
      source: HEX_CENTERS_SOURCE,
      layout: { visibility: hexDebugPointsVisible ? 'visible' : 'none' },
      paint: {
        'circle-radius': 5,
        'circle-color': '#a855f7',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#6b21a8',
        'circle-opacity': 0.9,
      },
    });
    // Hex tile midpoints: coloured dots halfway between centre and each corner
    // Colours cycle through red, orange, yellow, blue, white, black per vertex.
    map.addSource(HEX_MIDPOINTS_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_MIDPOINTS_LAYER,
      type: 'circle',
      source: HEX_MIDPOINTS_SOURCE,
      layout: { visibility: hexDebugPointsVisible ? 'visible' : 'none' },
      paint: {
        'circle-radius': 4,
        'circle-color': ['get', 'midpointColor'],
        'circle-stroke-width': 1,
        'circle-stroke-color': 'rgba(0, 0, 0, 0.5)',
        'circle-opacity': 0.9,
      },
    });
    // Search highlight: red border drawn on top of hex tiles for tiles matching
    // the active debug search filter. Raised above hex layers but below routes.
    map.addSource(HEX_SEARCH_HIGHLIGHT_SOURCE, { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: HEX_SEARCH_HIGHLIGHT_LAYER,
      type: 'line',
      source: HEX_SEARCH_HIGHLIGHT_SOURCE,
      paint: {
        'line-color': HEX_SEARCH_HIGHLIGHT_COLOR,
        'line-width': 3,
        'line-opacity': 0.9,
      },
    });
    // Raise any route track / segment layers above the hex tile layers so the
    // Raise the speed-coloured route-segments layers (activity detail view)
    // above the hex tile layers.  The live GPS route track is now drawn on an
    // HTML canvas overlay and has no MapLibre layers to move.
    var ROUTE_LAYER_IDS = [
      'route-seg-border-layer',
      'route-seg-color-layer',
      'road-match-border-layer',
      'road-match-color-layer',
    ];
    for (var ri = 0; ri < ROUTE_LAYER_IDS.length; ri++) {
      if (map.getLayer(ROUTE_LAYER_IDS[ri])) map.moveLayer(ROUTE_LAYER_IDS[ri]);
    }
    // Raise the billboard 3D layer above hex tile layers so billboards are
    // always rendered on top of the grid, even after hex tile layer recreation.
    // NOTE: Must match BILLBOARD_LAYER_ID in the MapLibre HTML (index.html).
    var BILLBOARD_LAYER_REF = 'billboard-3d-layer';
    if (map.getLayer(BILLBOARD_LAYER_REF)) {
      map.moveLayer(BILLBOARD_LAYER_REF);
    }
    // Marker-like point layers (route start, raw GPS points, replay player)
    // must always stay above route/road lines and billboards so the user/player
    // marker is never covered. NOTE: ids must match the MapLibre HTML
    // (index.html) and REPLAY_PLAYER_LAYER below.
    var MARKER_LAYER_IDS = [
      'route-start-layer',
      'debug-gps-points-layer',
      REPLAY_PLAYER_LAYER,
    ];
    for (var mi = 0; mi < MARKER_LAYER_IDS.length; mi++) {
      if (map.getLayer(MARKER_LAYER_IDS[mi])) map.moveLayer(MARKER_LAYER_IDS[mi]);
    }
    notifyViewport();
  }

  function removeHexTileLayer() {
    if (!map) return;
    if (map.getLayer(HEX_CENTERS_LAYER)) map.removeLayer(HEX_CENTERS_LAYER);
    if (map.getSource(HEX_CENTERS_SOURCE)) map.removeSource(HEX_CENTERS_SOURCE);
    if (map.getLayer(HEX_MIDPOINTS_LAYER)) map.removeLayer(HEX_MIDPOINTS_LAYER);
    if (map.getSource(HEX_MIDPOINTS_SOURCE)) map.removeSource(HEX_MIDPOINTS_SOURCE);
    if (map.getLayer(HEX_VERTICES_LAYER)) map.removeLayer(HEX_VERTICES_LAYER);
    if (map.getSource(HEX_VERTICES_SOURCE)) map.removeSource(HEX_VERTICES_SOURCE);
    if (map.getLayer(HEX_WALK_PATH_LAYER)) map.removeLayer(HEX_WALK_PATH_LAYER);
    if (map.getLayer(HEX_WALK_PATH_CASING_LAYER)) map.removeLayer(HEX_WALK_PATH_CASING_LAYER);
    if (map.getSource(HEX_WALK_PATH_SOURCE)) map.removeSource(HEX_WALK_PATH_SOURCE);
    if (map.getLayer(HEX_BORDER_LAYER)) map.removeLayer(HEX_BORDER_LAYER);
    if (map.getLayer(HEX_BORDER_HALO_LAYER)) map.removeLayer(HEX_BORDER_HALO_LAYER);
    if (map.getSource(HEX_BORDER_SOURCE)) map.removeSource(HEX_BORDER_SOURCE);
    if (map.getLayer(HEX_TILE_STROKE_LAYER)) map.removeLayer(HEX_TILE_STROKE_LAYER);
    if (map.getLayer(HEX_TERRITORY_FILL_LAYER)) map.removeLayer(HEX_TERRITORY_FILL_LAYER);
    if (map.getLayer(HEX_TILE_FILL_LAYER)) map.removeLayer(HEX_TILE_FILL_LAYER);
    if (map.getSource(HEX_TILE_SOURCE)) map.removeSource(HEX_TILE_SOURCE);
    if (map.getLayer(HEX_ENCLOSED_STROKE_LAYER)) map.removeLayer(HEX_ENCLOSED_STROKE_LAYER);
    if (map.getLayer(HEX_ENCLOSED_FILL_LAYER)) map.removeLayer(HEX_ENCLOSED_FILL_LAYER);
    if (map.getSource(HEX_ENCLOSED_SOURCE)) map.removeSource(HEX_ENCLOSED_SOURCE);
    if (map.getLayer(HEX_SEARCH_HIGHLIGHT_LAYER)) map.removeLayer(HEX_SEARCH_HIGHLIGHT_LAYER);
    if (map.getSource(HEX_SEARCH_HIGHLIGHT_SOURCE)) map.removeSource(HEX_SEARCH_HIGHLIGHT_SOURCE);
  }

  // ── Replay Animation (Rückblenden-Modus) ─────────────────────────────────
  //
  // ZUSAMMENFASSUNG DER BISHERIGEN VERSUCHE (warum der Marker sich nicht bewegt hat):
  //
  // Versuch 1 (PR #2457, #2460): Die Animation lief auf der React-Native-Seite
  //   per setTimeout-Kette. Jedes Frame sendete einzeln userLocation + userHeading
  //   über die React-Native ↔ WebView-Bridge. Die Kamera folgte per easeTo.
  //   Problem: Die auto-rotate Funktion (setBearing in einer Schleife) hat die
  //   camera-follow easeTo-Animationen kontinuierlich abgebrochen, sodass der
  //   Marker optisch stehen blieb.
  //
  // Versuch 2 (PR #2463): Die Kamera wurde auf fitBounds (Übersicht der ganzen
  //   Route) umgestellt, statt der Kamera dem Marker zu folgen. Die Animation
  //   lief weiterhin per React-Native setTimeout + userLocation-Messages.
  //   Problem: Bei Overview-Zoom (fitBounds) ist die Positionsänderung pro Frame
  //   sub-pixel (<0.03 px/Frame), sodass der Marker visuell stehen bleibt.
  //
  // Versuch 3 (PR #2466): Die Animation wurde in die WebView verschoben
  //   (hexTileScript, setInterval + source.setData, Timestamp-basiert). Dazu
  //   wurde auch in index.html eine zweite Replay-Animation mit
  //   CAR_SPEED_DEG_PER_FRAME (räumliche Geschwindigkeit) eingebaut.
  //   Problem: Die index.html-Version hatte einen Bug (replayParticle wurde durch
  //   removeReplayLayer() auf null gesetzt bevor addReplayLayer() aufgerufen
  //   wurde), sodass sie nie gerendert wurde. Die hexTileScript-Version war
  //   korrekt, aber die [id].tsx-Seite sendete fitBounds (Overview-Zoom) → wieder
  //   sub-pixel Bewegung, visuell unsichtbar.
  //
  // Versuch 4 (PR #2469): Weitere Duplicate-Replay-Code in index.html mit
  //   falschem Algorithmus (CAR_SPEED_DEG_PER_FRAME statt Zeitstempel).
  //   Gleicher Bug: replayParticle = null vor addReplayLayer. Gleiche Konsequenz.
  //
  // AKTUELLE LÖSUNG:
  //   - Der doppelte Replay-Code in index.html wurde entfernt (war toter Code).
  //   - Die Animation läuft nur hier in hexTileScript mit Timestamp-Interpolation.
  //   - Die Kamera bleibt beim Replay-Start unverändert (kein flyTo/easeTo).
  //     Der Marker bewegt sich auf der Karte, aber die Kamera dreht sich wie im
  //     Übersichtsmodus weiterhin automatisch um die Route-Mitte (auto-rotate).
  //   - [id].tsx sendet weiterhin fitBounds für die Übersicht; die Kamera
  //     wird nach dem Replay-Start nicht vom WebView verändert.
  //
  var REPLAY_PLAYER_SOURCE = 'replay-player-source';
  var REPLAY_PLAYER_LAYER = 'replay-player-layer';
  var REPLAY_PLAYER_COLOR = '#7c3aed';
  var REPLAY_PLAYER_RADIUS = 8;
  var REPLAY_PLAYER_STROKE_COLOR = '#ffffff';
  var REPLAY_PLAYER_STROKE_WIDTH = 2;
  var REPLAY_ANIM_MS = 50; // ~20 fps

  var replayAnimInterval = null;
  var replayAnimState = null;

  function replayPointToGeoJSON(lng, lat) {
    return {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lng, lat] },
        properties: {}
      }]
    };
  }

  /** Returns compass bearing in degrees (0-360) from point A to point B. */
  function replayBearingTo(lat1, lng1, lat2, lng2) {
    var toRad = Math.PI / 180;
    var phi1 = lat1 * toRad;
    var phi2 = lat2 * toRad;
    var dLambda = (lng2 - lng1) * toRad;
    var y = Math.sin(dLambda) * Math.cos(phi2);
    var x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
    return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
  }

  function stopReplayAnimation() {
    if (replayAnimInterval) { clearInterval(replayAnimInterval); replayAnimInterval = null; }
    replayAnimState = null;
    if (map) {
      if (map.getLayer(REPLAY_PLAYER_LAYER)) map.removeLayer(REPLAY_PLAYER_LAYER);
      if (map.getSource(REPLAY_PLAYER_SOURCE)) map.removeSource(REPLAY_PLAYER_SOURCE);
    }
  }

  function startReplayAnimation(points, speed) {
    stopReplayAnimation();
    if (!points || points.length < 2 || !map) return;
    var duration = points[points.length - 1].timestamp - points[0].timestamp;
    if (duration <= 0) return;
    replayAnimState = {
      points: points,
      speed: speed,
      startWallTime: Date.now(),
      startReplayTime: points[0].timestamp,
      duration: duration,
    };
    var geojson = replayPointToGeoJSON(points[0].lng, points[0].lat);
    if (map.getSource(REPLAY_PLAYER_SOURCE)) {
      map.getSource(REPLAY_PLAYER_SOURCE).setData(geojson);
    } else {
      map.addSource(REPLAY_PLAYER_SOURCE, { type: 'geojson', data: geojson });
      map.addLayer({
        id: REPLAY_PLAYER_LAYER,
        type: 'circle',
        source: REPLAY_PLAYER_SOURCE,
        paint: {
          'circle-radius': REPLAY_PLAYER_RADIUS,
          'circle-color': REPLAY_PLAYER_COLOR,
          'circle-opacity': 0.9,
          'circle-stroke-width': REPLAY_PLAYER_STROKE_WIDTH,
          'circle-stroke-color': REPLAY_PLAYER_STROKE_COLOR,
        },
      });
    }
    // Do not move the camera when replay starts. The map stays at the overview
    // fitBounds position so the auto-rotate continues to spin around the route
    // center, exactly as in the non-replay overview mode.
    replayAnimInterval = setInterval(function () {
      if (!replayAnimState || !map || !map.getSource(REPLAY_PLAYER_SOURCE)) return;
      var pts = replayAnimState.points;
      var dur = replayAnimState.duration;
      var elapsed = Date.now() - replayAnimState.startWallTime;
      var replayOffset = (elapsed * replayAnimState.speed) % dur;
      var replayTime = replayAnimState.startReplayTime + replayOffset;
      // Binary search for the segment containing replayTime
      var lo = 0, hi = pts.length - 2;
      while (lo < hi) {
        var mid = Math.floor((lo + hi + 1) / 2);
        if (pts[mid].timestamp <= replayTime) { lo = mid; } else { hi = mid - 1; }
      }
      var p1 = pts[lo];
      var p2 = pts[lo + 1] || p1;
      var segDur = p2.timestamp - p1.timestamp;
      var t = segDur > 0 ? (replayTime - p1.timestamp) / segDur : 0;
      t = Math.max(0, Math.min(1, t));
      var lng = p1.lng + (p2.lng - p1.lng) * t;
      var lat = p1.lat + (p2.lat - p1.lat) * t;
      // Only update the marker position. The camera is not moved so the
      // auto-rotate keeps spinning around the map center (overview behaviour).
      map.getSource(REPLAY_PLAYER_SOURCE).setData(replayPointToGeoJSON(lng, lat));
    }, REPLAY_ANIM_MS);
  }
  // ─────────────────────────────────────────────────────────────────────────

  // ── Extension hooks ───────────────────────────────────────────────────────
  window._mapExtensions = window._mapExtensions || {};

  window._mapExtensions.onMapReady = function (m) {
    addHexTileLayer();
    m.on('moveend', notifyViewport);
    m.on('zoomend', notifyViewport);
    m.on('styledata', function () {
      if (hexTileActive && !m.getSource(HEX_TILE_SOURCE)) addHexTileLayer();
    });
  };

  window._mapExtensions.onMessage = function (data) {
    if (data.hexTileLayer !== undefined) {
      if (data.hexTileLayer) {
        if (data.hexTileLayer.color) hexTileColor = data.hexTileLayer.color;
        if (data.hexTileLayer.strokeColor) hexTileStrokeColor = data.hexTileLayer.strokeColor;
        if (typeof data.hexTileLayer.opacityMax === 'number') {
          HEX_OPACITY_LEVEL_MAX = data.hexTileLayer.opacityMax;
          HEX_OPACITY_LEVEL_MIN = data.hexTileLayer.opacityMax * 0.7;
        }
        if (typeof data.hexTileLayer.lineOpacity === 'number') {
          HEX_LINE_OPACITY_SCALE = Math.min(1, Math.max(0, data.hexTileLayer.lineOpacity));
        }
        if (typeof data.hexTileLayer.lineWidth === 'number') {
          HEX_LINE_WIDTH_SCALE = Math.min(3, Math.max(0, data.hexTileLayer.lineWidth));
        }
        hexTileActive = true;
        removeHexTileLayer();
        addHexTileLayer();
      } else {
        hexTileActive = false;
        removeHexTileLayer();
      }
      return;
    }
    if (data.hexLineOpacity !== undefined) {
      HEX_LINE_OPACITY_SCALE = Math.min(1, Math.max(0, data.hexLineOpacity));
      if (map && map.getLayer(HEX_TILE_STROKE_LAYER)) {
        map.setPaintProperty(HEX_TILE_STROKE_LAYER, 'line-opacity', ['interpolate', ['linear'], ['zoom'],
          9, 0.5 * HEX_LINE_OPACITY_SCALE,
          12, 0.4 * HEX_LINE_OPACITY_SCALE,
          15, 0.3 * HEX_LINE_OPACITY_SCALE
        ]);
      }
      return;
    }
    if (data.hexLineWidth !== undefined) {
      HEX_LINE_WIDTH_SCALE = Math.min(3, Math.max(0, data.hexLineWidth));
      if (map && map.getLayer(HEX_TILE_STROKE_LAYER)) {
        map.setPaintProperty(HEX_TILE_STROKE_LAYER, 'line-width', ['interpolate', ['linear'], ['zoom'],
          9, 2.8 * HEX_LINE_WIDTH_SCALE,
          12, 2.0 * HEX_LINE_WIDTH_SCALE,
          15, 1.4 * HEX_LINE_WIDTH_SCALE
        ]);
      }
      return;
    }
    if (data.hexSmoothLines !== undefined) {
      var nextSmooth = data.hexSmoothLines !== false;
      if (nextSmooth !== smoothLinesEnabled) {
        smoothLinesEnabled = nextSmooth;
        applyWalkPathData();
      }
      return;
    }
    if (data.hexRouteOutlineMode !== undefined) {
      routeOutlineMode = !!data.hexRouteOutlineMode;
      if (map && map.getLayer(HEX_ENCLOSED_STROKE_LAYER)) {
        map.setPaintProperty(HEX_ENCLOSED_STROKE_LAYER, 'line-opacity', routeOutlineMode ? 0 : 0.4);
      }
      if (map && map.getLayer(HEX_TERRITORY_FILL_LAYER)) {
        map.setFilter(HEX_TERRITORY_FILL_LAYER, territoryFillFilter());
      }
      return;
    }
    if (data.hexTileGeoJson !== undefined) {
      if (!hexTileActive) return;
      var src = map && map.getSource(HEX_TILE_SOURCE);
      var fc = data.hexTileGeoJson || EMPTY_FC;
      if (src) src.setData(fc);
      // Recompute territory border edges whenever tile data changes
      lastBorderEdges = routeOutlineMode ? buildRouteBorderEdges(fc.features || []) : buildBorderEdges(fc.features || []);
      applyBorderData();
      // Update green corner-vertex dots
      var verticesSrc = map && map.getSource(HEX_VERTICES_SOURCE);
      if (verticesSrc) verticesSrc.setData(buildVerticesGeoJson(fc.features || []));
      // Update purple centre dots
      var centersSrc = map && map.getSource(HEX_CENTERS_SOURCE);
      if (centersSrc) centersSrc.setData(buildCentersGeoJson(fc.features || []));
      // Update midpoint dots between centre and each corner
      var midpointsSrc = map && map.getSource(HEX_MIDPOINTS_SOURCE);
      if (midpointsSrc) midpointsSrc.setData(buildMidpointsGeoJson(fc.features || []));
    }
    if (data.hexWalkPathGeoJson !== undefined) {
      if (!hexTileActive) return;
      lastWalkPath = data.hexWalkPathGeoJson || EMPTY_FC;
      applyWalkPathData();
    }
    if (data.hexEnclosedGeoJson !== undefined) {
      if (!hexTileActive) return;
      var enclosedSrc = map && map.getSource(HEX_ENCLOSED_SOURCE);
      if (enclosedSrc) enclosedSrc.setData(data.hexEnclosedGeoJson || EMPTY_FC);
    }
    if (data.hexSearchHighlightGeoJson !== undefined) {
      var searchSrc = map && map.getSource(HEX_SEARCH_HIGHLIGHT_SOURCE);
      if (searchSrc) searchSrc.setData(data.hexSearchHighlightGeoJson || EMPTY_FC);
    }
    if (data.hexDebugPoints !== undefined) {
      hexDebugPointsVisible = data.hexDebugPoints;
      var visibility = hexDebugPointsVisible ? 'visible' : 'none';
      var debugLayers = [HEX_VERTICES_LAYER, HEX_CENTERS_LAYER, HEX_MIDPOINTS_LAYER];
      for (var di = 0; di < debugLayers.length; di++) {
        if (map && map.getLayer(debugLayers[di])) {
          map.setLayoutProperty(debugLayers[di], 'visibility', visibility);
        }
      }
    }
    if (data.routeEditLabels !== undefined) {
      if (!map) return;
      if (!map.getSource(ROUTE_EDIT_LABELS_SOURCE)) addRouteEditLayers();
      var editLabelsSrc = map.getSource(ROUTE_EDIT_LABELS_SOURCE);
      if (editLabelsSrc) editLabelsSrc.setData(data.routeEditLabels || EMPTY_FC);
      // Clearing labels also clears neighbors (edit mode exited)
      if (!data.routeEditLabels) {
        var clearNeighborSrc = map.getSource(ROUTE_EDIT_NEIGHBOR_SOURCE);
        if (clearNeighborSrc) clearNeighborSrc.setData(EMPTY_FC);
      }
      return;
    }
    if (data.routeEditNeighbors !== undefined) {
      if (!map) return;
      if (!map.getSource(ROUTE_EDIT_NEIGHBOR_SOURCE)) addRouteEditLayers();
      var editNeighborSrc = map.getSource(ROUTE_EDIT_NEIGHBOR_SOURCE);
      if (editNeighborSrc) editNeighborSrc.setData(data.routeEditNeighbors || EMPTY_FC);
      return;
    }
    if (data.routePlanMode !== undefined) {
      routePlanModeActive = !!data.routePlanMode;
      if (!routePlanModeActive && map && map.getSource(ROUTE_PLAN_POINTS_SOURCE)) {
        map.getSource(ROUTE_PLAN_POINTS_SOURCE).setData(EMPTY_FC);
      }
    }
    if (data.routePlanPoints !== undefined) {
      if (!map) return;
      ensureRoutePlanLayers();
      var planSrc = map.getSource(ROUTE_PLAN_POINTS_SOURCE);
      if (planSrc) planSrc.setData(data.routePlanPoints || EMPTY_FC);
    }
    if (data.measureMode !== undefined) {
      measureModeActive = data.measureMode;
      if (!measureModeActive) {
        updateMeasureRouteLayer([]);
        updateMeasurePointsLayer([]);
      }
    }
    if (data.measureRouteCoords !== undefined) {
      updateMeasureRouteLayer(data.measureRouteCoords);
    }
    if (data.measurePoints !== undefined) {
      updateMeasurePointsLayer(data.measurePoints);
    }
    // ── Batch tile-feature query ─────────────────────────────────────────
    // Receives an array of { id, polygon: [[lng,lat], ...] } objects,
    // projects each polygon to screen space, queries all rendered map
    // features within the bounding box and returns the results grouped by id.
    if (data.queryTileFeatures) {
      var req = data.queryTileFeatures;
      var requestId = req.requestId || '';
      var tiles = req.tiles || [];
      if (!map) { sendToRN({ tag: 'TileFeaturesResult', requestId: requestId, features: {} }); return; }
      var hexOverlayLayersQuery = {};
      hexOverlayLayersQuery[HEX_TILE_FILL_LAYER] = true;
      hexOverlayLayersQuery[HEX_TILE_STROKE_LAYER] = true;
      hexOverlayLayersQuery[HEX_BORDER_LAYER] = true;
      hexOverlayLayersQuery[HEX_WALK_PATH_LAYER] = true;
      hexOverlayLayersQuery[HEX_WALK_PATH_CASING_LAYER] = true;
      hexOverlayLayersQuery[HEX_BORDER_HALO_LAYER] = true;
      hexOverlayLayersQuery[HEX_VERTICES_LAYER] = true;
      hexOverlayLayersQuery[HEX_CENTERS_LAYER] = true;
      hexOverlayLayersQuery[HEX_MIDPOINTS_LAYER] = true;
      hexOverlayLayersQuery[MEASURE_ROUTE_LAYER] = true;
      hexOverlayLayersQuery[MEASURE_POINTS_LAYER] = true;
      hexOverlayLayersQuery[ROUTE_EDIT_NEIGHBOR_FILL_LAYER] = true;
      hexOverlayLayersQuery[ROUTE_EDIT_NEIGHBOR_STROKE_LAYER] = true;
      hexOverlayLayersQuery[ROUTE_EDIT_LABELS_LAYER] = true;

      var result = {};
      for (var ti = 0; ti < tiles.length; ti++) {
        var tile = tiles[ti];
        var tileId = tile.id;
        var poly = tile.polygon;
        if (!poly || poly.length === 0) { result[tileId] = []; continue; }

        var qMinX = Infinity, qMinY = Infinity, qMaxX = -Infinity, qMaxY = -Infinity;
        for (var pi = 0; pi < poly.length; pi++) {
          var qPt = map.project([poly[pi][0], poly[pi][1]]);
          if (qPt.x < qMinX) qMinX = qPt.x;
          if (qPt.y < qMinY) qMinY = qPt.y;
          if (qPt.x > qMaxX) qMaxX = qPt.x;
          if (qPt.y > qMaxY) qMaxY = qPt.y;
        }

        var qRendered = map.queryRenderedFeatures([[qMinX, qMinY], [qMaxX, qMaxY]]);
        var qFeatures = [];
        var qSeen = {};
        for (var qi = 0; qi < qRendered.length; qi++) {
          var qf = qRendered[qi];
          if (qf.layer && hexOverlayLayersQuery[qf.layer.id]) continue;
          var qfp = qf.properties || {};
          var qKey = (qfp.name || '') + '|' + (qfp['class'] || '') + '|' + (qfp.subclass || '') + '|'
            + (qfp.highway || '') + '|' + (qfp.waterway || '') + '|'
            + (qfp.building || '') + '|' + (qfp.natural || '') + '|' + (qfp.landuse || '') + '|'
            + (qfp.amenity || '') + '|' + ((qf.layer && qf.layer.id) || '');
          if (qSeen[qKey]) continue;
          qSeen[qKey] = true;
          qFeatures.push({
            layerId: (qf.layer && qf.layer.id) || null,
            name: qfp.name || qfp['name:de'] || null,
            'class': qfp['class'] || null,
            subclass: qfp.subclass || null,
            highway: qfp.highway || null,
            waterway: qfp.waterway || null,
            building: qfp.building || null,
            natural: qfp.natural || null,
            landuse: qfp.landuse || null,
            amenity: qfp.amenity || null,
          });
        }
        result[tileId] = qFeatures;
      }
      sendToRN({ tag: 'TileFeaturesResult', requestId: requestId, features: result });
    }
    if (data.replayAnimation !== undefined) {
      if (data.replayAnimation) {
        startReplayAnimation(data.replayAnimation.points, data.replayAnimation.speed);
      } else {
        stopReplayAnimation();
      }
    }
    // ── Road Snap V2 ─────────────────────────────────────────────────────────
    // Snaps GPS coordinates to actual road geometry from loaded vector tiles.
    // 1. Finds the source that exposes the 'transportation' source layer.
    // 2. Queries all road segments via querySourceFeatures.
    // 3. For each GPS point, projects it onto the nearest road segment.
    // 4. For consecutive snapped points on different segments, inserts the
    //    shared intersection endpoint between them so the drawn line follows
    //    the actual road network through junctions.
    // Sends back: { tag: 'roadSnapV2Result', requestId, coords: [[lng,lat],...] }
    if (data.roadSnapV2 !== undefined) {
      var v2RequestId = data.roadSnapV2.requestId;
      var v2RawCoords = data.roadSnapV2.coords;
      if (!map || !v2RawCoords || v2RawCoords.length === 0) {
        sendToRN({ tag: 'roadSnapV2Result', requestId: v2RequestId, coords: v2RawCoords || [] });
        return;
      }
      // ── Find the vector source that has a 'transportation' source layer ──
      var v2SourceName = null;
      var v2Style = map.getStyle();
      if (v2Style && v2Style.layers) {
        for (var v2Li = 0; v2Li < v2Style.layers.length; v2Li++) {
          var v2Sl = v2Style.layers[v2Li];
          if (v2Sl['source-layer'] === 'transportation' && v2Sl.type === 'line') {
            v2SourceName = v2Sl.source;
            break;
          }
        }
      }
      // ── Collect road segments from loaded vector tiles ───────────────────
      var v2Segments = []; // [{ p1:[lng,lat], p2:[lng,lat] }, ...]
      if (v2SourceName) {
        var v2Features = map.querySourceFeatures(v2SourceName, { sourceLayer: 'transportation' });
        for (var v2Fi = 0; v2Fi < v2Features.length; v2Fi++) {
          var v2Geom = v2Features[v2Fi].geometry;
          if (!v2Geom) continue;
          var v2Lines = v2Geom.type === 'LineString'      ? [v2Geom.coordinates]
                      : v2Geom.type === 'MultiLineString' ? v2Geom.coordinates
                      : [];
          for (var v2Gi = 0; v2Gi < v2Lines.length; v2Gi++) {
            var v2Line = v2Lines[v2Gi];
            for (var v2Pi = 0; v2Pi < v2Line.length - 1; v2Pi++) {
              v2Segments.push({ p1: v2Line[v2Pi], p2: v2Line[v2Pi + 1] });
            }
          }
        }
      }
      // ── Helper: project point p onto segment [a,b], return nearest point ─
      function v2Project(p, a, b) {
        var dx = b[0] - a[0], dy = b[1] - a[1];
        var lenSq = dx * dx + dy * dy;
        if (lenSq === 0) return [a[0], a[1]];
        var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
        return [a[0] + t * dx, a[1] + t * dy];
      }
      function v2DistSq(a, b) {
        var dx = b[0] - a[0], dy = b[1] - a[1];
        return dx * dx + dy * dy;
      }
      // ── Snap each GPS point to nearest road segment ──────────────────────
      // Max snap radius: 0.0005 degrees ≈ 55 m at the equator (cos-scaled at
      // higher latitudes, but sufficient for typical pedestrian/cycling routes).
      var V2_MAX_DIST_SQ = 0.0005 * 0.0005;
      // Intersection threshold: 0.0001 degrees ≈ 11 m.  Two segment endpoints
      // are treated as a shared junction when they are closer than this.
      var V2_INTERSECT_SQ = 0.0001 * 0.0001;
      var v2Snapped    = [];
      var v2SnapSegIdx = [];
      if (v2Segments.length === 0) {
        // No road data available – return GPS coords unchanged
        sendToRN({ tag: 'roadSnapV2Result', requestId: v2RequestId, coords: v2RawCoords });
        return;
      }
      for (var v2Ii = 0; v2Ii < v2RawCoords.length; v2Ii++) {
        var v2Pt = v2RawCoords[v2Ii];
        var v2BestDist = Infinity;
        var v2BestPt   = v2Pt;
        var v2BestIdx  = -1;
        for (var v2Ji = 0; v2Ji < v2Segments.length; v2Ji++) {
          var v2Proj = v2Project(v2Pt, v2Segments[v2Ji].p1, v2Segments[v2Ji].p2);
          var v2D    = v2DistSq(v2Pt, v2Proj);
          if (v2D < v2BestDist) {
            v2BestDist = v2D;
            v2BestPt   = v2Proj;
            v2BestIdx  = v2Ji;
          }
        }
        if (v2BestDist <= V2_MAX_DIST_SQ) {
          v2Snapped.push(v2BestPt);
          v2SnapSegIdx.push(v2BestIdx);
        } else {
          // Point too far from any road – keep original
          v2Snapped.push(v2Pt);
          v2SnapSegIdx.push(-1);
        }
      }
      // ── Build result, routing through intersections between segments ─────
      var v2Result = [v2Snapped[0]];
      for (var v2Ki = 0; v2Ki < v2Snapped.length - 1; v2Ki++) {
        var v2SA = v2SnapSegIdx[v2Ki];
        var v2SB = v2SnapSegIdx[v2Ki + 1];
        if (v2SA >= 0 && v2SB >= 0 && v2SA !== v2SB) {
          // Find the closest pair of endpoints between the two segments.
          // If they are close enough, treat it as an intersection and insert it.
          var v2EndptsA = [v2Segments[v2SA].p1, v2Segments[v2SA].p2];
          var v2EndptsB = [v2Segments[v2SB].p1, v2Segments[v2SB].p2];
          var v2BestIntDist  = Infinity;
          var v2Intersection = null;
          for (var v2Ea = 0; v2Ea < 2; v2Ea++) {
            for (var v2Eb = 0; v2Eb < 2; v2Eb++) {
              var v2IntD = v2DistSq(v2EndptsA[v2Ea], v2EndptsB[v2Eb]);
              if (v2IntD < v2BestIntDist) {
                v2BestIntDist  = v2IntD;
                v2Intersection = v2EndptsA[v2Ea];
              }
            }
          }
          if (v2Intersection && v2BestIntDist < V2_INTERSECT_SQ) {
            v2Result.push(v2Intersection);
          }
        }
        v2Result.push(v2Snapped[v2Ki + 1]);
      }
      sendToRN({ tag: 'roadSnapV2Result', requestId: v2RequestId, coords: v2Result });
      return;
    }
  };

  window._mapExtensions.onMapClick = function (e, m) {
    // Route planner: a tap on a point selects it, any other tap is a new position.
    if (routePlanModeActive) {
      if (m.getLayer(ROUTE_PLAN_POINTS_LAYER)) {
        var tapPad = 14;
        var hits = m.queryRenderedFeatures(
          [[e.point.x - tapPad, e.point.y - tapPad], [e.point.x + tapPad, e.point.y + tapPad]],
          { layers: [ROUTE_PLAN_POINTS_LAYER] }
        );
        if (hits && hits.length > 0) {
          sendToRN({ tag: 'RoutePlanPointClicked', index: (hits[0].properties || {}).index });
          return true;
        }
      }
      sendToRN({ tag: 'RoutePlanMapTap', lat: e.lngLat.lat, lng: e.lngLat.lng });
      return true;
    }
    // Measure mode: capture tap coordinates and send back to React Native
    if (measureModeActive) {
      sendToRN({ tag: 'MapMeasurePoint', lat: e.lngLat.lat, lng: e.lngLat.lng });
      return true;
    }
    // Route edit neighbor layer takes priority: tapping a highlighted candidate
    // tile fires HexNeighborClicked so the React Native side can insert it.
    if (m.getSource(ROUTE_EDIT_NEIGHBOR_SOURCE) && m.getLayer(ROUTE_EDIT_NEIGHBOR_FILL_LAYER)) {
      var neighborFeatures = m.queryRenderedFeatures(e.point, { layers: [ROUTE_EDIT_NEIGHBOR_FILL_LAYER] });
      if (neighborFeatures && neighborFeatures.length > 0) {
        var nProps = neighborFeatures[0].properties || {};
        sendToRN({ tag: 'HexNeighborClicked', h3Index: nProps.h3Index });
        return true;
      }
    }
    if (!hexTileActive || !m.getSource(HEX_TILE_SOURCE)) return false;
    var features = m.queryRenderedFeatures(e.point, { layers: [HEX_TILE_FILL_LAYER] });
    if (features && features.length > 0) {
      var props = features[0].properties || {};

      // Compute screen-space bounding box from the hex polygon geometry so we
      // query ALL map features that fall within the hexagon, not just at the
      // single click point.
      var hexOverlayLayers = {};
      hexOverlayLayers[HEX_TILE_FILL_LAYER] = true;
      hexOverlayLayers[HEX_TILE_STROKE_LAYER] = true;
      hexOverlayLayers[HEX_BORDER_LAYER] = true;
      hexOverlayLayers[HEX_WALK_PATH_LAYER] = true;
      hexOverlayLayers[HEX_WALK_PATH_CASING_LAYER] = true;
      hexOverlayLayers[HEX_BORDER_HALO_LAYER] = true;
      hexOverlayLayers[HEX_VERTICES_LAYER] = true;
      hexOverlayLayers[HEX_CENTERS_LAYER] = true;
      hexOverlayLayers[HEX_MIDPOINTS_LAYER] = true;
      hexOverlayLayers[MEASURE_ROUTE_LAYER] = true;
      hexOverlayLayers[MEASURE_POINTS_LAYER] = true;
      hexOverlayLayers[ROUTE_EDIT_NEIGHBOR_FILL_LAYER] = true;
      hexOverlayLayers[ROUTE_EDIT_NEIGHBOR_STROKE_LAYER] = true;
      hexOverlayLayers[ROUTE_EDIT_LABELS_LAYER] = true;

      var allRendered;
      var geometry = features[0].geometry;
      var coords = geometry && geometry.coordinates && geometry.coordinates[0];
      if (coords && coords.length > 0) {
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (var ci = 0; ci < coords.length; ci++) {
          var pt = m.project([coords[ci][0], coords[ci][1]]);
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        allRendered = m.queryRenderedFeatures([[minX, minY], [maxX, maxY]]);
      } else {
        allRendered = m.queryRenderedFeatures(e.point);
      }

      var mapFeatures = [];
      var seen = {};
      for (var fi = 0; fi < allRendered.length; fi++) {
        var f = allRendered[fi];
        // Skip our own hex overlay layers
        if (f.layer && hexOverlayLayers[f.layer.id]) continue;
        var fp = f.properties || {};
        // Deduplicate by building a simple key from the interesting properties
        var dedupeKey = (fp.name || '') + '|' + (fp['class'] || '') + '|' + (fp.subclass || '') + '|'
          + (fp.highway || '') + '|' + (fp.waterway || '') + '|'
          + (fp.building || '') + '|' + (fp.natural || '') + '|' + (fp.landuse || '') + '|'
          + (fp.amenity || '') + '|' + ((f.layer && f.layer.id) || '');
        if (seen[dedupeKey]) continue;
        seen[dedupeKey] = true;
        mapFeatures.push({
          layerId: (f.layer && f.layer.id) || null,
          name: fp.name || fp['name:de'] || null,
          'class': fp['class'] || null,
          subclass: fp.subclass || null,
          highway: fp.highway || null,
          waterway: fp.waterway || null,
          building: fp.building || null,
          natural: fp.natural || null,
          landuse: fp.landuse || null,
          amenity: fp.amenity || null,
        });
      }
      sendToRN({ tag: 'HexTileClicked', h3Index: props.h3Index, mapFeatures: mapFeatures });
      return true;
    }
    return false;
  };

  // Fallback for the web iframe case: if the map already loaded before this
  // script was injected, call onMapReady immediately.
  if (typeof mapReady !== 'undefined' && mapReady && map) {
    window._mapExtensions.onMapReady(map);
  }
})();
`;
