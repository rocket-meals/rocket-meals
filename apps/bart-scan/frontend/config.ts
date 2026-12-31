// DO NOT CHANGE THE NAME OF THIS FUNCTION: getBuildNumber
// The workflow action check-build-number-online uses this function to decide
// whether a new native build is due.
export function getBuildNumber() {
	// 1: first build - TrueDepth head scan (ARKit face tracking + depth frames)
	// 2: drawer menu (expo-router), photo import (expo-image-picker), AR beard line
	// 3: React only once in the bundle (no workspace hoisting limit), fixes the crash on start
	// 4: SceneKit render callbacks off the main actor view, camera only starts with the scan
	// 5: depth preview, AR view follows the Fabric frame, diagnostics, expo-updates (OTA)
	// 6: large depth preview toggle, depth statistics in the diagnostics line
	// 7: raw depth recording, adjustable depth range, fixed large depth preview
	// 8: scan parameters come from JS (scanConfig prop), changeable by OTA
	// 9: raw recording with color JPEG per frame, full depth resolution, guided head recording
	// 10: generic face overlay (points on the face mesh) and color probes, all logic in JavaScript
	// 11: raw data for JavaScript (point cloud with near and far, still image with projection), filled areas
	// 12: WebView (react-native-webview) and expo-camera for the photo head scan, the scan itself is a web page in the JavaScript bundle
	return 12;
}

export function getMajorVersion() {
	return 1;
}

export function getVersionPatch() {
	// Never decrease the visible patch version.
	return 2;
}

export function getVersion() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + 0;
}

export function getVersionInternalForAppsettingsScreen() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + getVersionPatch();
}
