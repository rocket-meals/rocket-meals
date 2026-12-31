const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const monorepoRoot = path.resolve(__dirname, '../../..');

module.exports = (() => {
	const config = getDefaultConfig(__dirname);

	// Ensure Metro watches the entire monorepo so workspace packages
	// (e.g. packages/common) and their assets are picked up correctly.
	config.watchFolders = [monorepoRoot];

	// Engine files of the head scan (public/scan/engine). `.webviewjs` is JavaScript that
	// Metro must ship as a file rather than compile, same as in apps/frontend/app.
	const engineAssetExts = ['wasm', 'task', 'tflite', 'webviewjs'];
	config.resolver.assetExts = [...new Set([...config.resolver.assetExts, ...engineAssetExts])];

	return config;
})();
