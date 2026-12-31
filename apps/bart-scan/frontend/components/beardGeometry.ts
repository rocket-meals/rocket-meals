/**
 * Beard lines and shaving zones, computed from a face mesh (ARKit topology, metres, head anchor space).
 * Nothing personal is stored in the app code: the lines come from the live face mesh plus a few
 * adjustable parameters (BeardParams). Everything here is JavaScript and can change with an OTA update.
 *
 * Point format shared with the native overlay, 7 numbers: [type, a, b, c, d, e, f]
 *   type 1: on the face mesh, vertex indices a b c with weights d e f (deforms with the face)
 *   type 0: fixed in head anchor space, x y z = a b c in metres
 */

export type Mesh = { vertices: number[]; triangles: number[] };
export type Vec3 = [number, number, number];

/** Adjustable shape of the target beard, all values in millimetres. */
export type BeardParams = {
  cheekStartDownMM: number; // sideburn end, positive = lower
  cheekEndDownMM: number; // end of the cheek line near the mouth, positive = lower
  cheekEndOutMM: number; // end of the cheek line, positive = further away from the mouth
  neckChinDownMM: number; // neck line below the chin
  neckJawDownMM: number; // neck line below the jaw angle
  neckBackMM: number; // how far the neck line sits behind the jaw edge
};

export const DEFAULT_BEARD_PARAMS: BeardParams = {
  cheekStartDownMM: 0,
  cheekEndDownMM: 0,
  cheekEndOutMM: 0,
  neckChinDownMM: 13,
  neckJawDownMM: 2,
  neckBackMM: 28,
};

// Fixed vertex indices of the ARKit face mesh topology (same for every face)
const SIDEBURN_VERTEX = 1028;
const MOUTH_CORNER_VERTEX = 823;
/** Lower edge of the face mesh (jaw and chin), from one jaw angle over the chin to the other. */
export const JAW_EDGE: number[] = [
  1215, 1216, 822, 906, 907, 908, 909, 910, 911, 912, 913, 914, 915, 916, 917, 918, 919, 920, 921, 922, 923,
  924, 1217,
];
const AXIS_Z = -0.03; // vertical axis inside the head used for casting rays onto the face

export type BeardGeometry = {
  cheekLine: number[];
  cheekZone: number[];
  neckLine: number[];
  neckZone: number[];
  skinRef: number[];
  /** Filled area where the beard stays (triangles: every three points form one), for the look preview. */
  beardArea: number[];
  /** Handles for editing (positions in head space, one side). */
  handles: { cheekStart: Vec3; cheekEnd: Vec3; neckChin: Vec3; neckJaw: Vec3 };
};

export function vertex(m: Mesh, i: number): Vec3 {
  return [m.vertices[i * 3] ?? 0, m.vertices[i * 3 + 1] ?? 0, m.vertices[i * 3 + 2] ?? 0];
}

/** Position of a point in the shared format for the given mesh. */
export function resolvePoint(m: Mesh, pts: number[], k: number): Vec3 {
  const o = k * 7;
  if ((pts[o] ?? 0) < 0.5) return [pts[o + 1] ?? 0, pts[o + 2] ?? 0, pts[o + 3] ?? 0];
  const a = vertex(m, pts[o + 1] ?? 0);
  const b = vertex(m, pts[o + 2] ?? 0);
  const c = vertex(m, pts[o + 3] ?? 0);
  const wa = pts[o + 4] ?? 0;
  const wb = pts[o + 5] ?? 0;
  const wc = pts[o + 6] ?? 0;
  return [a[0] * wa + b[0] * wb + c[0] * wc, a[1] * wa + b[1] * wb + c[1] * wc, a[2] * wa + b[2] * wb + c[2] * wc];
}

export function resolveAll(m: Mesh, pts: number[]): Vec3[] {
  return Array.from({ length: Math.floor(pts.length / 7) }, (_, k) => resolvePoint(m, pts, k));
}

const mirrorCache = new WeakMap<Mesh, number[]>();

/** Map each vertex to its mirror vertex (mesh is left/right symmetric). */
export function mirrorMap(m: Mesh): number[] {
  const hit = mirrorCache.get(m);
  if (hit) return hit;
  const V = m.vertices;
  const n = Math.floor(V.length / 3);
  const map = Array.from({ length: n }, (_, i) => {
    const x = -(V[i * 3] ?? 0), y = V[i * 3 + 1] ?? 0, z = V[i * 3 + 2] ?? 0;
    const best = { i, d: Infinity };
    Array.from({ length: n }, (_, j) => j).forEach(j => {
      const d = ((V[j * 3] ?? 0) - x) ** 2 + ((V[j * 3 + 1] ?? 0) - y) ** 2 + ((V[j * 3 + 2] ?? 0) - z) ** 2;
      if (d < best.d) {
        best.d = d;
        best.i = j;
      }
    });
    return best.i;
  });
  mirrorCache.set(m, map);
  return map;
}

type TriCache = { p0: Float64Array; e1: Float64Array; e2: Float64Array; n: number };
const triCache = new WeakMap<Mesh, TriCache>();

function trianglesOf(m: Mesh): TriCache {
  const hit = triCache.get(m);
  if (hit) return hit;
  const T = m.triangles;
  const n = Math.floor(T.length / 3);
  const p0 = new Float64Array(n * 3);
  const e1 = new Float64Array(n * 3);
  const e2 = new Float64Array(n * 3);
  const V = m.vertices;
  Array.from({ length: n }, (_, k) => k).forEach(k => {
    const a = (T[k * 3] ?? 0) * 3;
    const b = (T[k * 3 + 1] ?? 0) * 3;
    const c = (T[k * 3 + 2] ?? 0) * 3;
    [0, 1, 2].forEach(d => {
      p0[k * 3 + d] = V[a + d] ?? 0;
      e1[k * 3 + d] = (V[b + d] ?? 0) - (V[a + d] ?? 0);
      e2[k * 3 + d] = (V[c + d] ?? 0) - (V[a + d] ?? 0);
    });
  });
  const made = { p0, e1, e2, n };
  triCache.set(m, made);
  return made;
}

/** Outermost hit of a ray with the mesh, as a point in the shared format (type 1). */
function castOnMesh(m: Mesh, o: Vec3, d: Vec3): { pt: number[]; pos: Vec3 } | null {
  const { p0, e1, e2, n } = trianglesOf(m);
  const best = { t: -1, k: -1, u: 0, v: 0 };
  Array.from({ length: n }, (_, k) => k).forEach(k => {
    const i = k * 3;
    const e1x = e1[i]!, e1y = e1[i + 1]!, e1z = e1[i + 2]!;
    const e2x = e2[i]!, e2y = e2[i + 1]!, e2z = e2[i + 2]!;
    const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x;
    const a = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(a) < 1e-12) return;
    const f = 1 / a;
    const sx = o[0] - p0[i]!, sy = o[1] - p0[i + 1]!, sz = o[2] - p0[i + 2]!;
    const u = f * (sx * hx + sy * hy + sz * hz);
    if (u < 0 || u > 1) return;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = f * (d[0] * qx + d[1] * qy + d[2] * qz);
    if (v < 0 || u + v > 1) return;
    const t = f * (e2x * qx + e2y * qy + e2z * qz);
    if (t > best.t) {
      best.t = t;
      best.k = k;
      best.u = u;
      best.v = v;
    }
  });
  if (best.k < 0) return null;
  const T = m.triangles;
  const i = T[best.k * 3] ?? 0;
  const j = T[best.k * 3 + 1] ?? 0;
  const l = T[best.k * 3 + 2] ?? 0;
  const w0 = 1 - best.u - best.v;
  return {
    pt: [1, i, j, l, round4(w0), round4(best.u), round4(best.v)],
    pos: [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t],
  };
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

/** Ray from the vertical head axis through (x, y, z), hitting the face surface. */
function onFace(m: Mesh, x: number, y: number, z: number) {
  const th = Math.atan2(x, z - AXIS_Z);
  return castOnMesh(m, [0, y, AXIS_Z], [Math.sin(th), 0, Math.cos(th)]);
}

function mirrorPoints(pts: number[], mirror: number[]): number[] {
  const out: number[] = [];
  Array.from({ length: pts.length / 7 }, (_, k) => k * 7).forEach(o => {
    if ((pts[o] ?? 0) >= 0.5) {
      out.push(1, mirror[pts[o + 1] ?? 0] ?? 0, mirror[pts[o + 2] ?? 0] ?? 0, mirror[pts[o + 3] ?? 0] ?? 0);
      out.push(pts[o + 4] ?? 0, pts[o + 5] ?? 0, pts[o + 6] ?? 0);
    } else {
      out.push(0, -(pts[o + 1] ?? 0), pts[o + 2] ?? 0, pts[o + 3] ?? 0, 0, 0, 0);
    }
  });
  return out;
}

function nearestVertexZ(m: Mesh, x: number, y: number): number {
  const n = m.vertices.length / 3;
  const best = { d: Infinity, z: 0 };
  Array.from({ length: n }, (_, i) => vertex(m, i)).forEach(v => {
    const d = Math.abs(v[0] - x) + Math.abs(v[1] - y);
    if (d < best.d) {
      best.d = d;
      best.z = v[2];
    }
  });
  return best.z;
}

/** Side of the face with positive x (the generator works on one side and mirrors it). */
function cheekSide(m: Mesh, p: BeardParams) {
  const s0 = vertex(m, SIDEBURN_VERTEX);
  const side = s0[0] >= 0 ? 1 : -1;
  const mc0 = vertex(m, MOUTH_CORNER_VERTEX);
  const mc: Vec3 = [Math.abs(mc0[0]), mc0[1], mc0[2]];
  const S: Vec3 = [Math.abs(s0[0]), s0[1] - p.cheekStartDownMM / 1000, s0[2]];
  const E: Vec3 = [mc[0] + 0.013 + p.cheekEndOutMM / 1000, mc[1] + 0.011 - p.cheekEndDownMM / 1000, mc[2] - 0.006];
  const N: Vec3 = [0.021, -0.017 - (p.cheekEndDownMM / 1000) * 0.5, mc[2] + 0.008];
  return { side, S, E, N };
}

export function buildBeardGeometry(m: Mesh, p: BeardParams, mirror: number[]): BeardGeometry {
  const { side, S, E, N } = cheekSide(m, p);
  // Cheek line: polyline S -> E -> N, sampled every millimetre, projected onto the face
  const line: number[] = [];
  const linePos: Vec3[] = [];
  [
    [S, E],
    [E, N],
  ].forEach(([a, b]) => {
    if (!a || !b) return;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(2, Math.round(len / 0.001));
    Array.from({ length: n }, (_, s) => s / n).forEach(t => {
      const x = side * (a[0] + (b[0] - a[0]) * t);
      const hit = onFace(m, x, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
      if (hit) {
        line.push(...hit.pt);
        linePos.push(hit.pos);
      }
    });
  });
  // Cheek shaving zone: above the line up to 26 mm, not higher than the cheekbone
  const zone: number[] = [];
  Array.from({ length: 15 }, (_, k) => 0.024 + k * 0.004).forEach(ax => {
    const near = linePos
      .map(q => ({ q, d: Math.abs(Math.abs(q[0]) - ax) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    if (near.length === 0 || (near[0]?.d ?? 1) > 0.004) return;
    const yl = near.reduce((s, e) => s + e.q[1], 0) / near.length;
    const top = Math.min(yl + 0.026, 0.014);
    Array.from({ length: 7 }, (_, j) => yl + 0.003 + j * 0.004)
      .filter(y => y < top)
      .forEach(y => {
        const x = side * ax;
        const hit = onFace(m, x, y, nearestVertexZ(m, x, y));
        if (hit) zone.push(...hit.pt);
      });
  });
  // Skin reference on the forehead
  const ref: number[] = [];
  [-0.024, -0.018, -0.012, -0.006, 0, 0.006, 0.012, 0.018, 0.024].forEach(x => {
    [0.042, 0.05, 0.058].forEach(y => {
      const hit = onFace(m, x, y, nearestVertexZ(m, x, y));
      if (hit) ref.push(...hit.pt);
    });
  });
  // Beard area: mesh triangles below the cheek line, without the lips
  const lineYAt = (ax: number) => {
    if (ax >= E[0]) return E[1] + ((S[1] - E[1]) * (ax - E[0])) / Math.max(1e-6, S[0] - E[0]);
    if (ax >= N[0]) return N[1] + ((E[1] - N[1]) * (ax - N[0])) / Math.max(1e-6, E[0] - N[0]);
    return N[1];
  };
  const mouthY = vertex(m, MOUTH_CORNER_VERTEX)[1];
  const mouthX = Math.abs(vertex(m, MOUTH_CORNER_VERTEX)[0]) + 0.003;
  const area: number[] = [];
  Array.from({ length: m.triangles.length / 3 }, (_, k) => k).forEach(k => {
    const ia = m.triangles[k * 3] ?? 0;
    const ib = m.triangles[k * 3 + 1] ?? 0;
    const ic = m.triangles[k * 3 + 2] ?? 0;
    const a = vertex(m, ia);
    const b = vertex(m, ib);
    const c = vertex(m, ic);
    const cx = Math.abs(a[0] + b[0] + c[0]) / 3;
    const cy = (a[1] + b[1] + c[1]) / 3;
    if (cx > S[0] + 0.002 || cy > lineYAt(cx)) return;
    if ((cx / mouthX) ** 2 + ((cy - mouthY) / 0.01) ** 2 < 1) return;
    area.push(1, ia, ia, ia, 1, 0, 0, 1, ib, ib, ib, 1, 0, 0, 1, ic, ic, ic, 1, 0, 0);
  });
  const neck = neckFromMesh(m, p);
  return {
    beardArea: area,
    cheekLine: [...line, ...mirrorPoints(line, mirror)],
    cheekZone: [...zone, ...mirrorPoints(zone, mirror)],
    neckLine: neck.line,
    neckZone: neck.zone,
    skinRef: ref,
    handles: {
      cheekStart: linePos[0] ?? [S[0] * side, S[1], S[2]],
      cheekEnd: onFace(m, side * E[0], E[1], E[2])?.pos ?? [E[0] * side, E[1], E[2]],
      neckChin: neck.chin,
      neckJaw: neck.jaw,
    },
  };
}

/** Neck line and neck shaving zone (type 0 points), offset below the lower edge of the face mesh. */
export function neckFromMesh(m: Mesh, p: BeardParams) {
  const edge = JAW_EDGE.map(i => vertex(m, i));
  const ys = edge.map(q => q[1]);
  const yTop = Math.max(...ys);
  const yMin = Math.min(...ys);
  const dense: Vec3[] = [];
  edge.forEach((q, k) => {
    const r = edge[k + 1];
    if (!r) {
      dense.push(q);
      return;
    }
    const len = Math.hypot(r[0] - q[0], r[1] - q[1], r[2] - q[2]);
    const n = Math.max(1, Math.round(len / 0.002));
    Array.from({ length: n }, (_, s) => s / n).forEach(t => {
      dense.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t, q[2] + (r[2] - q[2]) * t]);
    });
  });
  const line: number[] = [];
  const zone: number[] = [];
  const pos: Vec3[] = [];
  dense.forEach((q, k) => {
    const w = yTop > yMin ? (yTop - q[1]) / (yTop - yMin) : 1;
    const down = (p.neckJawDownMM + (p.neckChinDownMM - p.neckJawDownMM) * w) / 1000;
    const x = q[0];
    const y = q[1] - down;
    const z = q[2] - p.neckBackMM / 1000;
    line.push(0, x, y, z, 0, 0, 0);
    pos.push([x, y, z]);
    if (k % 3 === 0) {
      Array.from({ length: 8 }, (_, j) => (j + 1) * 0.005).forEach(dd => {
        zone.push(0, x, y - dd, z - dd * 0.25, 0, 0, 0);
      });
    }
  });
  const chin = pos.reduce((a, b) => (b[1] < a[1] ? b : a), pos[0] ?? [0, 0, 0]);
  const jaw = pos[0] ?? [0, 0, 0];
  return { line, zone, chin, jaw };
}

/** Line segments of the face mesh outline and features (eyes, mouth), for overlays on photos. */
export function featureEdges(m: Mesh): [number, number][] {
  const count = new Map<string, number>();
  const T = m.triangles;
  Array.from({ length: T.length / 3 }, (_, k) => k).forEach(k => {
    const a = T[k * 3] ?? 0;
    const b = T[k * 3 + 1] ?? 0;
    const c = T[k * 3 + 2] ?? 0;
    [
      [a, b],
      [b, c],
      [c, a],
    ].forEach(([x, y]) => {
      const key = (x ?? 0) < (y ?? 0) ? `${x}_${y}` : `${y}_${x}`;
      count.set(key, (count.get(key) ?? 0) + 1);
    });
  });
  return [...count.entries()]
    .filter(([, c]) => c === 1)
    .map(([key]) => {
      const [a, b] = key.split('_');
      return [Number.parseInt(a ?? '0', 10), Number.parseInt(b ?? '0', 10)] as [number, number];
    });
}

/** Parse a Wavefront OBJ (vertices and faces). Millimetre files are converted to metres. */
export function parseObj(text: string): Mesh | null {
  const v: number[] = [];
  const t: number[] = [];
  text.split('\n').forEach(raw => {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const p = line.split(/\s+/);
      v.push(Number.parseFloat(p[1] ?? '0'), Number.parseFloat(p[2] ?? '0'), Number.parseFloat(p[3] ?? '0'));
    } else if (line.startsWith('f ')) {
      const p = line
        .split(/\s+/)
        .slice(1)
        .map(s => Number.parseInt(s.split('/')[0] ?? '0', 10) - 1);
      Array.from({ length: Math.max(0, p.length - 2) }, (_, k) => k).forEach(k => {
        t.push(p[0] ?? 0, p[k + 1] ?? 0, p[k + 2] ?? 0);
      });
    }
  });
  if (v.length < 9 || t.length < 3) return null;
  const maxAbs = v.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  const scale = maxAbs > 2 ? 0.001 : 1;
  return { vertices: v.map(x => x * scale), triangles: t };
}

/**
 * Face mesh plus a simple neck below the jaw (for display and hiding of points only). The neck follows
 * the neck line rule and continues 5 cm downwards.
 */
export function withNeck(m: Mesh, p: BeardParams): Mesh {
  const edge = JAW_EDGE.map(i => vertex(m, i));
  const neck = neckFromMesh(m, p);
  const line = resolveAll(m, neck.line);
  const nCols = line.length;
  // resample the jaw edge to the same number of columns
  const jaw = Array.from({ length: nCols }, (_, k) => {
    const t = (k / Math.max(1, nCols - 1)) * (edge.length - 1);
    const i = Math.floor(t);
    const a = edge[i]!;
    const b = edge[Math.min(edge.length - 1, i + 1)]!;
    const f = t - i;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f] as Vec3;
  });
  const rows: Vec3[][] = [jaw, line];
  [0.01, 0.02, 0.035, 0.05].forEach(d => rows.push(line.map(q => [q[0], q[1] - d, q[2] - d * 0.25] as Vec3)));
  const base = m.vertices.length / 3;
  const verts = [...m.vertices];
  rows.forEach(r => r.forEach(q => verts.push(q[0], q[1], q[2])));
  const tris = [...m.triangles];
  Array.from({ length: rows.length - 1 }, (_, r) => r).forEach(r => {
    Array.from({ length: nCols - 1 }, (_, c) => c).forEach(c => {
      const a = base + r * nCols + c;
      const b = a + 1;
      const d = a + nCols;
      const e = d + 1;
      tris.push(a, d, b, b, d, e);
    });
  });
  return { vertices: verts, triangles: tris };
}

/** Looks to try out: named parameter sets. Tune or extend with an OTA update. */
export const BEARD_LOOKS: { id: string; params: BeardParams }[] = [
  { id: 'classic', params: DEFAULT_BEARD_PARAMS },
  { id: 'high', params: { ...DEFAULT_BEARD_PARAMS, cheekStartDownMM: -8, cheekEndDownMM: -7 } },
  { id: 'low', params: { ...DEFAULT_BEARD_PARAMS, cheekStartDownMM: 14, cheekEndDownMM: 8, cheekEndOutMM: 4 } },
  { id: 'tight_neck', params: { ...DEFAULT_BEARD_PARAMS, neckChinDownMM: 5, neckJawDownMM: 0 } },
  { id: 'long_neck', params: { ...DEFAULT_BEARD_PARAMS, neckChinDownMM: 24, neckJawDownMM: 8 } },
];

export function sameParams(a: BeardParams, b: BeardParams): boolean {
  return (Object.keys(a) as (keyof BeardParams)[]).every(k => a[k] === b[k]);
}
