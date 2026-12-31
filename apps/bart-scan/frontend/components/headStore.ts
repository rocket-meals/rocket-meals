import { Platform, Settings } from 'react-native';

import { DEFAULT_BEARD_PARAMS, type BeardParams, type Mesh } from './beardGeometry';

/**
 * Local storage for the virtual head, the beard parameters and the aligned photos.
 * iOS: NSUserDefaults through React Native's built in Settings API (no extra native module needed).
 * Web: localStorage.
 */
export type PhotoPose = {
  uri: string;
  yaw: number; // degrees
  pitch: number;
  roll: number;
  scale: number; // pixels per metre at the view size
  dx: number; // offset in view pixels
  dy: number;
};

const KEYS = { head: 'bartscan.head.v1', params: 'bartscan.beardParams.v1', photos: 'bartscan.photos.v1' };

function readJson<T>(key: string): T | null {
  try {
    if (Platform.OS === 'web') {
      const raw = globalThis.localStorage?.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    }
    const raw = Settings.get(key);
    return typeof raw === 'string' ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    const raw = JSON.stringify(value);
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(key, raw);
      return;
    }
    Settings.set({ [key]: raw });
  } catch {
    // Storage is a convenience, the app keeps working without it
  }
}

/** Head mesh, rounded to 0.1 mm to keep the stored size small. */
export function loadHead(): Mesh | null {
  const h = readJson<Mesh>(KEYS.head);
  return h && Array.isArray(h.vertices) && Array.isArray(h.triangles) && h.vertices.length > 9 ? h : null;
}

export function saveHead(m: Mesh): void {
  writeJson(KEYS.head, { vertices: m.vertices.map(v => Math.round(v * 10000) / 10000), triangles: m.triangles });
}

export function loadParams(): BeardParams {
  return { ...DEFAULT_BEARD_PARAMS, ...(readJson<Partial<BeardParams>>(KEYS.params) ?? {}) };
}

export function saveParams(p: BeardParams): void {
  writeJson(KEYS.params, p);
}

export function loadPhotos(): PhotoPose[] {
  return readJson<PhotoPose[]>(KEYS.photos) ?? [];
}

export function savePhotos(p: PhotoPose[]): void {
  writeJson(KEYS.photos, p);
}

/** Average several face meshes (same topology) to get a calm, neutral head. */
export function averageMeshes(list: Mesh[]): Mesh | null {
  const first = list[0];
  if (!first) return null;
  const n = first.vertices.length;
  const sum = new Array<number>(n).fill(0);
  list.forEach(m => {
    m.vertices.forEach((v, i) => {
      sum[i] = (sum[i] ?? 0) + v;
    });
  });
  return { vertices: sum.map(v => v / list.length), triangles: first.triangles };
}

/** Files of finished scans and raw recordings, so they can be shared later. Newest first. */
export type Recording = { kind: 'scan' | 'recording'; files: string[]; frames: number; bytes: number; at: number };

export function loadRecordings(): Recording[] {
  return readJson<Recording[]>('bartscan.recordings.v1') ?? [];
}

export function addRecording(r: Recording): Recording[] {
  const next = [r, ...loadRecordings()].slice(0, 20);
  writeJson('bartscan.recordings.v1', next);
  return next;
}
