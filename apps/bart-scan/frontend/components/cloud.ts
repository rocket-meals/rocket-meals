import { Platform } from 'react-native';

import FaceDepthScanModule from '../modules/face-depth-scan';

/** Colored point cloud of the scanned head: xyz in metres (head anchor space), rgb 0..255. */
export type Cloud = { pos: Float32Array; col: Uint8Array };

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Uint8Array(128);
Array.from(B64).forEach((c, i) => {
  LOOKUP[c.charCodeAt(0)] = i;
});

export function decodeBase64(text: string): Uint8Array {
  const clean = text.endsWith('==') ? text.length - 2 : text.endsWith('=') ? text.length - 1 : text.length;
  const out = new Uint8Array(Math.floor((clean * 3) / 4));
  const s = { i: 0, o: 0 };
  while (s.i < clean) {
    const a = LOOKUP[text.charCodeAt(s.i)] ?? 0;
    const b = LOOKUP[text.charCodeAt(s.i + 1)] ?? 0;
    const c = s.i + 2 < clean ? (LOOKUP[text.charCodeAt(s.i + 2)] ?? 0) : 0;
    const d = s.i + 3 < clean ? (LOOKUP[text.charCodeAt(s.i + 3)] ?? 0) : 0;
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (s.o < out.length) out[s.o] = (n >> 16) & 255;
    if (s.o + 1 < out.length) out[s.o + 1] = (n >> 8) & 255;
    if (s.o + 2 < out.length) out[s.o + 2] = n & 255;
    s.i += 4;
    s.o += 3;
  }
  return out;
}

export function cloudFromBase64(positions: string, colors: string): Cloud | null {
  const p = decodeBase64(positions);
  const col = decodeBase64(colors);
  const n = Math.min(Math.floor(p.length / 12), Math.floor(col.length / 3));
  if (n < 10) return null;
  return { pos: new Float32Array(p.buffer.slice(0, n * 12)), col: col.slice(0, n * 3) };
}

/** Binary PLY written by the head scan (x y z float32 in millimetres, r g b, hits). Used on web. */
export function cloudFromPly(buffer: ArrayBuffer, maxPoints: number): Cloud | null {
  const bytes = new Uint8Array(buffer);
  const head = String.fromCharCode(...bytes.slice(0, Math.min(600, bytes.length)));
  const end = head.indexOf('end_header\n');
  const count = Number.parseInt(/element vertex (\d+)/.exec(head)?.[1] ?? '0', 10);
  if (end < 0 || count < 10) return null;
  const hasHits = head.includes('property uchar hits');
  const stride = 15 + (hasHits ? 1 : 0);
  const start = end + 11;
  const step = Math.max(1, Math.ceil(count / maxPoints));
  const n = Math.floor(count / step);
  const dv = new DataView(buffer);
  const pos = new Float32Array(n * 3);
  const col = new Uint8Array(n * 3);
  const s = { k: 0 };
  while (s.k < n) {
    const o = start + s.k * step * stride;
    if (o + 15 > bytes.length) break;
    pos[s.k * 3] = dv.getFloat32(o, true) / 1000;
    pos[s.k * 3 + 1] = dv.getFloat32(o + 4, true) / 1000;
    pos[s.k * 3 + 2] = dv.getFloat32(o + 8, true) / 1000;
    col[s.k * 3] = bytes[o + 12] ?? 0;
    col[s.k * 3 + 1] = bytes[o + 13] ?? 0;
    col[s.k * 3 + 2] = bytes[o + 14] ?? 0;
    s.k += 1;
  }
  return { pos, col };
}

const cache: { cloud: Cloud | null } = { cloud: null };

export function cachedCloud(): Cloud | null {
  return cache.cloud;
}

export function setCachedCloud(c: Cloud | null): void {
  cache.cloud = c;
}

/** Cloud of the last head scan from the native profile (needs native build 11). */
export async function loadSavedCloud(maxPoints: number): Promise<Cloud | null> {
  if (Platform.OS !== 'ios' || typeof FaceDepthScanModule?.getSavedCloud !== 'function') return cache.cloud;
  try {
    const r = await FaceDepthScanModule.getSavedCloud(maxPoints);
    const c = r.count > 10 ? cloudFromBase64(r.positions, r.colors) : null;
    cache.cloud = c;
    return c;
  } catch {
    return cache.cloud;
  }
}
