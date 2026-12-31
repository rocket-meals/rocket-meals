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
	// Raw depth recording
	recIntervalS: 0.2,
	recStep: 2,
	recMinM: 0.05,
	recMaxM: 3,
	// Live depth preview
	previewIntervalS: 0.15,
	previewStep: 2,
};

/** Length of the raw depth recording in seconds. */
export const RECORDING_SECONDS = 10;
