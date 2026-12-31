/**
 * Scan parameters. They are passed to the native module as the `scanConfig` prop,
 * so they can be changed with an OTA update without a new native build.
 * Units: metres, seconds, pixel steps. Native defaults live in ScanConfig (Swift).
 */
export const SCAN_CONFIG = {
	// Pose scan: which depth points belong to head and neck
	headRadiusM: 0.24,
	neckMinYM: -0.24,
	scanMinM: 0.1,
	scanMaxM: 1.2,
	// Merging all captures into one point cloud
	voxelM: 0.0015,
	minHits: 2,
	minHitsCaptures: 6,
	// Maximum age of a depth frame when a pose is captured
	staleS: 0.3,
	// Raw recording (depth in full 640x480 plus a color JPEG per frame)
	recIntervalS: 0.15,
	recStep: 1,
	recMinM: 0.05,
	recMaxM: 3,
	// Live depth preview
	previewIntervalS: 0.15,
	previewStep: 2,
	recColorW: 960,
	recJpegQ: 0.85,
};

/** Length of the raw depth recording in seconds. */
export const RECORDING_SECONDS = 10;

/**
 * Guided head recording: the target ring follows this path and the user follows it with the nose.
 * t in seconds, yaw > 0 means head turned to the right (as seen by the person), pitch > 0 means chin up.
 */
export const HEAD_PATH: { t: number; yaw: number; pitch: number }[] = [
	// One slow round: front, right, up over the top, left, down under the chin, back to the front
	{ t: 0, yaw: 0, pitch: 0 },
	{ t: 2.5, yaw: 0, pitch: 0 },
	{ t: 7, yaw: 55, pitch: 0 },
	{ t: 11, yaw: 40, pitch: 22 },
	{ t: 15, yaw: 0, pitch: 28 },
	{ t: 19, yaw: -40, pitch: 22 },
	{ t: 23, yaw: -55, pitch: 0 },
	{ t: 27, yaw: -35, pitch: -12 },
	{ t: 30, yaw: 0, pitch: -14 },
	{ t: 33, yaw: 35, pitch: -12 },
	{ t: 36, yaw: 0, pitch: 0 },
	{ t: 38, yaw: 0, pitch: 0 },
];

export function headPathAt(t: number): { yaw: number; pitch: number } {
	const last = HEAD_PATH[HEAD_PATH.length - 1]!;
	if (t >= last.t) return { yaw: last.yaw, pitch: last.pitch };
	const i = Math.max(0, HEAD_PATH.findIndex(p => p.t > t) - 1);
	const a = HEAD_PATH[i]!;
	const b = HEAD_PATH[i + 1] ?? a;
	const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
	const e = k * k * (3 - 2 * k); // weich anfahren und abbremsen
	return { yaw: a.yaw + (b.yaw - a.yaw) * e, pitch: a.pitch + (b.pitch - a.pitch) * e };
}

/** Recording length of the guided head recording (path plus a short margin). */
export const HEAD_SECONDS = HEAD_PATH[HEAD_PATH.length - 1]!.t + 1;
