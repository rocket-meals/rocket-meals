import type { ConfigContext, ExpoConfig } from '@expo/config';

// Register ts-node so Expo can load TypeScript config helpers without a
// precompiled JavaScript file.
require('repo-depkit-common/appconfig/registerTsNode.js').registerTsNode();

const { getBuildNumber, getVersion } = require('./config.ts');
const { collectLicenses } = require('repo-depkit-common/licenses/collectLicenses.ts');
// Settings that are deliberately identical in every app of this monorepo (iOS
// deployment target, Android SDK levels, OTA setup) live in
// repo-depkit-common/appconfig.
const {
	EXPO_OWNER,
	PrivacyAccessedApi,
	getExpoBuildPropertiesPlugin,
	getExpoSplashScreenPlugin,
	getExpoUpdatesPlugin,
	getPrivacyManifests,
	getRuntimeVersion,
	getUpdatesConfig,
	getWebConfig,
} = require('repo-depkit-common/appconfig/expoAppConfig.ts');

const BACKGROUND_COLOR = '#1b2233';

// Apple privacy manifest of THIS app (required for App Review). The games run
// entirely on the device, no collected data types at all.
const GAMES_PRIVACY = {
	accessedApiTypes: [
		PrivacyAccessedApi.UserDefaults,
		PrivacyAccessedApi.SystemBootTime,
		PrivacyAccessedApi.DiskSpace,
		PrivacyAccessedApi.FileTimestamp,
	],
};

// The EAS project link is written into `extra.eas` by the first CI run
// (.github/actions/eas-init-project runs `eas init` and injects it there).
// Until then the app has no OTA update url. The id is read generically from
// `extra.eas` on purpose: the init action treats any mention of the field name
// in this file as "already linked".
function withUpdatesWhenLinked(config: ExpoConfig): ExpoConfig {
	const easLink = (config.extra?.eas ?? {}) as Record<string, string>;
	const linkedId = Object.values(easLink)[0];
	if (!linkedId) {
		return config;
	}
	return {
		...config,
		updates: getUpdatesConfig(linkedId),
		runtimeVersion: getRuntimeVersion(),
	};
}

module.exports = function getExpoConfig({ config }: ConfigContext): ExpoConfig {
	const buildNumber = getBuildNumber();
	const expoConfig: ExpoConfig = {
		...config,
		owner: EXPO_OWNER,
		name: 'Games Baumgartner',
		slug: 'games',
		version: getVersion(),
		orientation: 'default',
		icon: './assets/icons/app_icon_source.png',
		scheme: 'games',
		userInterfaceStyle: 'automatic',
		ios: {
			supportsTablet: true,
			bundleIdentifier: 'de.baumgartner-software.games',
			buildNumber: buildNumber.toString(),
			config: {
				usesNonExemptEncryption: false,
			},
			privacyManifests: getPrivacyManifests(GAMES_PRIVACY),
		},
		android: {
			adaptiveIcon: {
				foregroundImage: './assets/icons/app_icon_source.png',
				backgroundColor: BACKGROUND_COLOR,
			},
			package: 'de.baumgartnersoftware.games',
			versionCode: buildNumber,
		},
		web: getWebConfig('./assets/icons/app_icon_source.png'),
		plugins: [
			'expo-router',
			getExpoSplashScreenPlugin({ image: './assets/icons/app_icon_source.png', backgroundColor: BACKGROUND_COLOR }),
			getExpoUpdatesPlugin(),
			'expo-localization',
			'expo-font',
			getExpoBuildPropertiesPlugin(),
		],
		experiments: {
			typedRoutes: true,
		},
		extra: {
			eas: {
				projectId: '957f43ef-cffe-4321-99ef-5901d28c31f1',
			},
			// Open-source dependency versions of this app and of its workspace
			// packages, collected from node_modules at config-evaluation time and
			// read at runtime via Constants.expoConfig.extra.licenses.
			licenses: collectLicenses(__dirname),
		},
	};
	return withUpdatesWhenLinked(expoConfig);
};
