import type { Mesh, Vec3 } from './beardGeometry';

/**
 * Small software renderer in plain JavaScript: shaded face mesh plus colored dots, with a depth buffer so
 * hidden dots are not drawn. Output is a BMP data URI for an <Image>. Works on iOS and web without any
 * native graphics module, so it can ship with an OTA update.
 */
export type View3D = { yaw: number; pitch: number; roll: number; scale: number; dx: number; dy: number };
export type DotLayer = { pts: Vec3[]; color: [number, number, number]; radius: number };

export function rotation(v: View3D): number[] {
  const y = (v.yaw * Math.PI) / 180;
  const p = (v.pitch * Math.PI) / 180;
  const r = (v.roll * Math.PI) / 180;
  const cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p), cr = Math.cos(r), sr = Math.sin(r);
  // R = Rz(roll) * Rx(pitch) * Ry(yaw), row major
  const ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const rx = [1, 0, 0, 0, cp, -sp, 0, sp, cp];
  const rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  return mul(rz, mul(rx, ry));
}

function mul(a: number[], b: number[]): number[] {
  return Array.from({ length: 9 }, (_, k) => {
    const i = Math.floor(k / 3), j = k % 3;
    return (a[i * 3]! * b[j]!) + (a[i * 3 + 1]! * b[3 + j]!) + (a[i * 3 + 2]! * b[6 + j]!);
  });
}

export function meshCenter(m: Mesh): Vec3 {
  const n = m.vertices.length / 3;
  const s = [0, 0, 0];
  Array.from({ length: n }, (_, i) => i).forEach(i => {
    s[0] += m.vertices[i * 3] ?? 0;
    s[1] += m.vertices[i * 3 + 1] ?? 0;
    s[2] += m.vertices[i * 3 + 2] ?? 0;
  });
  return [s[0]! / n, s[1]! / n, s[2]! / n];
}

/** Projects a head space point to view pixels: u right, v down, z towards the viewer. */
export function projector(v: View3D, center: Vec3, size: number) {
  const R = rotation(v);
  return (p: Vec3) => {
    const x = p[0] - center[0], y = p[1] - center[1], z = p[2] - center[2];
    const qx = R[0]! * x + R[1]! * y + R[2]! * z;
    const qy = R[3]! * x + R[4]! * y + R[5]! * z;
    const qz = R[6]! * x + R[7]! * y + R[8]! * z;
    return { u: size / 2 + qx * v.scale + v.dx, v: size / 2 - qy * v.scale + v.dy, z: qz };
  };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64(bytes: Uint8Array): string {
  const out: string[] = [];
  const s = { i: 0 };
  while (s.i < bytes.length) {
    const a = bytes[s.i]!, b = bytes[s.i + 1], c = bytes[s.i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out.push(
      B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (b === undefined ? '=' : B64[(n >> 6) & 63]!) + (c === undefined ? '=' : B64[n & 63]!),
    );
    s.i += 3;
  }
  return out.join('');
}

export function renderHead(
  m: Mesh,
  view: View3D,
  size: number,
  layers: DotLayer[],
  opts: {
    background?: [number, number, number];
    center?: Vec3;
    /** Colored scan points. With a cloud the mesh is only used to hide what lies behind the head. */
    cloud?: { pos: Float32Array; col: Uint8Array } | null;
  } = {},
): string {
  const background = opts.background ?? [18, 22, 28];
  const center = opts.center ?? meshCenter(m);
  const cloud = opts.cloud ?? null;
  const project = projector(view, center, size);
  const R = rotation(view);
  const nV = m.vertices.length / 3;
  const P = Array.from({ length: nV }, (_, i) =>
    project([m.vertices[i * 3] ?? 0, m.vertices[i * 3 + 1] ?? 0, m.vertices[i * 3 + 2] ?? 0]),
  );
  const zbuf = new Float32Array(size * size).fill(-Infinity);
  const rgb = new Uint8Array(size * size * 3);
  Array.from({ length: size * size }, (_, i) => i).forEach(i => {
    rgb[i * 3] = background[0];
    rgb[i * 3 + 1] = background[1];
    rgb[i * 3 + 2] = background[2];
  });
  const L = [0.3, 0.45, 0.84];
  const T = m.triangles;
  Array.from({ length: T.length / 3 }, (_, k) => k).forEach(k => {
    const ia = T[k * 3] ?? 0, ib = T[k * 3 + 1] ?? 0, ic = T[k * 3 + 2] ?? 0;
    const a = P[ia]!, b = P[ib]!, c = P[ic]!;
    // normal in head space, pointing outwards
    const va = [m.vertices[ia * 3]!, m.vertices[ia * 3 + 1]!, m.vertices[ia * 3 + 2]!];
    const vb = [m.vertices[ib * 3]!, m.vertices[ib * 3 + 1]!, m.vertices[ib * 3 + 2]!];
    const vc = [m.vertices[ic * 3]!, m.vertices[ic * 3 + 1]!, m.vertices[ic * 3 + 2]!];
    const e1 = [vb[0]! - va[0]!, vb[1]! - va[1]!, vb[2]! - va[2]!];
    const e2 = [vc[0]! - va[0]!, vc[1]! - va[1]!, vc[2]! - va[2]!];
    const n0 = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const out = (va[0]! - center[0]) * n0[0]! + (va[1]! - center[1]) * n0[1]! + (va[2]! - center[2] + 0.04) * n0[2]!;
    const sign = out < 0 ? -1 : 1;
    const len = Math.hypot(n0[0]!, n0[1]!, n0[2]!) || 1;
    const nx = (sign * n0[0]!) / len, ny = (sign * n0[1]!) / len, nz = (sign * n0[2]!) / len;
    const vz = R[6]! * nx + R[7]! * ny + R[8]! * nz;
    if (vz <= 0) return; // facing away
    const vx = R[0]! * nx + R[1]! * ny + R[2]! * nz;
    const vy = R[3]! * nx + R[4]! * ny + R[5]! * nz;
    const shade = 0.22 + 0.78 * Math.max(0, vx * L[0]! + vy * L[1]! + vz * L[2]!);
    const col = [Math.min(255, 238 * shade), Math.min(255, 200 * shade), Math.min(255, 176 * shade)];
    const minX = Math.max(0, Math.floor(Math.min(a.u, b.u, c.u)));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(a.u, b.u, c.u)));
    const minY = Math.max(0, Math.floor(Math.min(a.v, b.v, c.v)));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(a.v, b.v, c.v)));
    const area = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
    if (Math.abs(area) < 1e-9) return;
    const s = { x: minX, y: minY };
    while (s.y <= maxY) {
      s.x = minX;
      while (s.x <= maxX) {
        const px = s.x + 0.5, py = s.y + 0.5;
        const w0 = ((b.u - px) * (c.v - py) - (c.u - px) * (b.v - py)) / area;
        const w1 = ((c.u - px) * (a.v - py) - (a.u - px) * (c.v - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          const z = w0 * a.z + w1 * b.z + w2 * c.z;
          const idx = s.y * size + s.x;
          if (z > zbuf[idx]!) {
            zbuf[idx] = z;
            if (cloud) {
              s.x += 1;
              continue;
            }
            rgb[idx * 3] = col[0]!;
            rgb[idx * 3 + 1] = col[1]!;
            rgb[idx * 3 + 2] = col[2]!;
          }
        }
        s.x += 1;
      }
      s.y += 1;
    }
  });
  // Depth of the face mesh alone: lines and zones belong to the mesh and are tested against it
  const meshZ = zbuf.slice();
  if (cloud) {
    // Scan points as small splats. The mesh depth from above hides points on the far side of the head.
    const n = cloud.pos.length / 3;
    const c = { i: 0 };
    while (c.i < n) {
      const q = project([cloud.pos[c.i * 3]!, cloud.pos[c.i * 3 + 1]!, cloud.pos[c.i * 3 + 2]!]);
      const x0 = Math.round(q.u), y0 = Math.round(q.v);
      if (x0 >= 1 && y0 >= 1 && x0 < size - 1 && y0 < size - 1) {
        const mz = meshZ[y0 * size + x0]!;
        if (mz === -Infinity || q.z > mz - 0.03) {
          const r = cloud.col[c.i * 3]!, g = cloud.col[c.i * 3 + 1]!, b = cloud.col[c.i * 3 + 2]!;
          [-size - 1, -size, -size + 1, -1, 0, 1, size - 1, size, size + 1].forEach(o => {
            const idx = y0 * size + x0 + o;
            if (q.z >= zbuf[idx]! || zbuf[idx] === meshZ[idx]) {
              zbuf[idx] = q.z;
              rgb[idx * 3] = r;
              rgb[idx * 3 + 1] = g;
              rgb[idx * 3 + 2] = b;
            }
          });
        }
      }
      c.i += 1;
    }
  }
  const tolerance = 0.006;
  // Dots with depth test: hidden behind the face means not drawn
  layers.forEach(layer => {
    layer.pts.forEach(p => {
      const q = project(p);
      const cx = Math.round(q.u), cy = Math.round(q.v);
      if (cx < 0 || cy < 0 || cx >= size || cy >= size) return;
      const zb = meshZ[cy * size + cx]!;
      if (zb !== -Infinity && q.z < zb - tolerance) return;
      const r = layer.radius + (cloud ? 1 : 0);
      Array.from({ length: (2 * r + 1) ** 2 }, (_, j) => j).forEach(j => {
        const ox = (j % (2 * r + 1)) - r, oy = Math.floor(j / (2 * r + 1)) - r;
        if (ox * ox + oy * oy > r * r + 0.5) return;
        const x = cx + ox, y = cy + oy;
        if (x < 0 || y < 0 || x >= size || y >= size) return;
        const idx = y * size + x;
        rgb[idx * 3] = layer.color[0];
        rgb[idx * 3 + 1] = layer.color[1];
        rgb[idx * 3 + 2] = layer.color[2];
      });
    });
  });
  // BMP, 24 bit, rows bottom up, padded to 4 bytes
  const rowBytes = Math.ceil((size * 3) / 4) * 4;
  const dataSize = rowBytes * size;
  const buf = new Uint8Array(54 + dataSize);
  const dv = new DataView(buf.buffer);
  buf[0] = 0x42;
  buf[1] = 0x4d;
  dv.setUint32(2, 54 + dataSize, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, size, true);
  dv.setInt32(22, size, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, dataSize, true);
  Array.from({ length: size }, (_, y) => y).forEach(y => {
    const row = 54 + (size - 1 - y) * rowBytes;
    Array.from({ length: size }, (_, x) => x).forEach(x => {
      const i = (y * size + x) * 3;
      buf[row + x * 3] = rgb[i + 2]!;
      buf[row + x * 3 + 1] = rgb[i + 1]!;
      buf[row + x * 3 + 2] = rgb[i]!;
    });
  });
  return `data:image/bmp;base64,${base64(buf)}`;
}
