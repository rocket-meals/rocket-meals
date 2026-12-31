import type { ConfigContext, ExpoConfig } from '@expo/config';

// Register ts-node so Expo can load TypeScript config helpers without a
// precompiled JavaScript file.
require('repo-depkit-common/appconfig/registerTsNode.js').registerTsNode();

const { getBuildNumber, getVersion } = require('./config.ts');
const {
	EXPO_OWNER,
	PrivacyAccessedApi,
	getExpoBuildPropertiesPlugin,
	getExpoUpdatesPlugin,
	getPrivacyManifests,
	getRuntimeVersion,
	getUpdatesConfig,
} = require('repo-depkit-common/appconfig/expoAppConfig.ts');

// Bart Scan: internal tool app. Scans head, chin and neck with the TrueDepth
// (Face ID) camera for the beard stencil project. Everything stays on the
// device, results are only shared by the user through the share sheet.
// Created by the first bart-scan-ios-preview run (eas init), see
// https://expo.dev/accounts/baumgartner-software/projects/bart-scan
const EAS_PROJECT_ID = '4f6991f2-3d8c-4cc1-a2a9-9fa2b03fa0ce';

const CAMERA_USAGE = 'Die TrueDepth Kamera wird für den 3D Kopfscan genutzt. Die Bilder verlassen das Gerät nicht.';

const BART_SCAN_PRIVACY = {
	accessedApiTypes: [
		PrivacyAccessedApi.UserDefaults,
		PrivacyAccessedApi.SystemBootTime,
		PrivacyAccessedApi.DiskSpace,
		PrivacyAccessedApi.FileTimestamp,
	],
};

module.exports = function getExpoConfig({ config }: ConfigContext): ExpoConfig {
	const buildNumber = getBuildNumber();
	return {
		...config,
		owner: EXPO_OWNER,
		name: 'Bart Scan',
		slug: 'bart-scan',
		version: getVersion(),
		orientation: 'portrait',
		icon: './assets/icon.png',
		scheme: 'bart-scan',
		userInterfaceStyle: 'dark',
		updates: getUpdatesConfig(EAS_PROJECT_ID),
		runtimeVersion: getRuntimeVersion(),
		ios: {
			supportsTablet: false,
			bundleIdentifier: 'de.baumgartner-software.bart-scan',
			buildNumber: buildNumber.toString(),
			config: {
				usesNonExemptEncryption: false,
			},
			infoPlist: {
				NSCameraUsageDescription: CAMERA_USAGE,
				UIRequiredDeviceCapabilities: ['arkit'],
			},
			privacyManifests: getPrivacyManifests(BART_SCAN_PRIVACY),
		},
		android: {
			package: 'de.baumgartnersoftware.bartscan',
			versionCode: buildNumber,
		},
		plugins: [
			'expo-router',
			[
				'expo-image-picker',
				{
					photosPermission: 'Fotos deines Wunschbarts werden nur auf dem Gerät ausgewertet.',
					// Nicht auf false setzen: das Plugin löscht dann NSCameraUsageDescription,
					// und iOS beendet die App beim Start der TrueDepth Kamera.
					cameraPermission: CAMERA_USAGE,
					microphonePermission: false,
				},
			],
			getExpoUpdatesPlugin(),
			getExpoBuildPropertiesPlugin(),
		],
		// Only for the web export on GitHub Pages (bart-scan-web workflow), empty everywhere else.
		experiments: { baseUrl: process.env.BART_SCAN_BASE_URL ?? '' },
		extra: {
			eas: {
				projectId: EAS_PROJECT_ID,
			},
		},
	};
};
