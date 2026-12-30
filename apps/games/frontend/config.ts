import { ImageSourcePropType } from 'react-native';
import type { CustomerConfigBase } from 'repo-depkit-common/appconfig/expoAppConfig';

// Shared shape (see repo-depkit-common/appconfig/expoAppConfig.ts) bound to
// react-native's image source type.
export type CustomerConfig = CustomerConfigBase<ImageSourcePropType>;

// DO NOT CHANGE THE NAME OF THIS FUNCTION: getBuildNumber
// The workflow action check-build-number-online will use this function to determine the build number
// and will fail if the function is not present or does not return a number.
// The build number is used to determine if a new build is required.
export function getBuildNumber() {
	// 1: first version (game collection with the lineup crime game)
	// 2: App Store Connect app created, builds go to TestFlight
	// 3: app name „Games Baumgartner“ (Apple rejects the taken name „Games“, error 90129)
	return 3;
}

// DO NOT CHANGE THE NAME OF THIS FUNCTION: getMajorVersion
// While the major version is below 1 the app counts as still in development
// and is only distributed via TestFlight.
export function getMajorVersion() {
	return 0;
}

export function getVersionPatch() {
	// Never decrease the visible patch version.
	// 0: first version
	// 1: lineup cropped to 140 to 220 cm, larger figures in rows, ruling out suspects
	// 2: tap cycle on suspects like Minesweeper: select, rule out, reset
	// 3: lineup shows clothing (115 to 220 cm), light glasses over the mask, play button route fixed
	// 4: figures with arms and seamless shoulders instead of a plain block
	// 5: lineup from 130 cm, so only the top of the clothing shows and torsos stay short
	// 6: camera picture with a light wall and larger, so hair, glasses and height are readable
	// 7: witness statements free and visible with a small picture, camera from 130 cm, points by difficulty
	// 8: camera split into single clues, suspects on top and a scrollable clue list below, clues can be checked off
	// 9: new game „Bergsee“: 3D lake with kayak, rowing boat, motorboat or swimming, settings for time of day and waves
	// 10: hard lineups without giveaway traits, first tap on a suspect rules them out
	// 11: Bergsee shows the original Sierra Water (@rehan) instead of the own scene
	// 12: Bergsee sharper on phones (graphics setting), lake map and shore ride autopilot
	// 13: Bergsee activity „Wildwasser Flussabfahrt“, Sierra's kayak course, starting over after the finish
	// 14: Bergsee activity „Endloser Fluss mit Wasserfällen“, an own endless river with drops
	// 15: own endless river replaced: Sierra's whole river from the top over the 12 m falls, endless with a fade
	// 16: groundwork for the endless river engine in Sierra style (terrain along a generated course, not shown yet)
	// 17: „Endlose Flussabfahrt“ on the new endless engine: generated river with bends, chutes, falls, islands and Y forks
	// 18: endless river: steering left and right fixed, shore ride no longer steers on the river, drifting foam flecks, glitter and wake
	// 19: endless river drawn with Sierra's own water shader, the waves and light of Sierra's lake
	// 20: endless river: Sierra's kayak wake and lake waves, deeper water, meandering course, stones and more rapids
	// 21: endless river kayak moves with Sierra's descent physics and rides the waves on Sierra's hull probes, faster current, three times deeper water, smaller stones, more rapids
	// 22: endless river: Sierra's spray in the rapids, wider and narrower stretches with matching current, riverside thicket, kayak keeps off the banks without steering
	// 23: lineup: every clue is needed, only needed clues are listed, traits without a clue differ between suspects
	// 24: endless river: Sierra's own falling jets and plunge mist at every waterfall, Sierra's foam and standing waves in the rapids, steady chase camera, river run with gates back as its own activity
	// 25: endless river: below every waterfall a short calm straight before any bend, rapid or fork
	// 26: lineup becomes a logic puzzle: indirect clues (not, next to, taller than, at the end, either or), numbered clues, solution per clue
	// 27: common: BusinessHoursDayHelper
	// 28: select lists: selected option as filled circle with check
	// 29: endless river: faster on steeper water, the current parts around stones and turns the kayak, the kayak rides down the waterfall and plunges into Sierra's mist (now visible), big granite blocks along the banks, uneven water with eddies, Sierra's lake paddling on flowing water (turn right round, paddle upstream), a tap on Faster switches paddling on and off, Brake back paddles
	// 30: endless river: steering while paddling, the paddler strokes longer on the outside of the turn, smoothly in rhythm
	// 31: endless river: steering left, the paddler paddles more on the left (and right on the right)
	// 32: endless river: camera keeps looking down the river (button to look upstream), the kayak turns and drifts sideways slower like a real one
	// 33: common/common-ui: sync over Google Drive for Geonexia and Punktlandung, not used here
	// 34: common/common-ui: automatic iCloud backup removed, not used here
	return 34;
}

// Version used for app.config.ts (`version`, and thus the expo-updates
// runtimeVersion via policy "appVersion"). The patch segment is pinned to 0
// like in the other apps: OTA updates only apply when the runtime version
// matches the installed binary exactly.
export function getVersion() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + 0;
}

// Full version incl. the real patch segment, shown in the drawer so it is
// visible which OTA update is running.
export function getVersionInternalForAppsettingsScreen() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + getVersionPatch();
}

export const SUPPORT_EMAIL = 'nils@baumgartner-software.de';

export const gamesConfig: CustomerConfig = {
	// User-facing brand name, matches `name` in app.config.ts.
	projectName: 'Games',
	// App Store Connect Apple-ID (App-Informationen -> Apple-ID), required for
	// non-interactive "eas submit" (injected as submit.production.ios.ascAppId
	// by `yarn workspace games generate:eas`). Empty until the app exists in
	// App Store Connect: the CI then only builds and does not submit.
	appleAppId: '6848178211',
	images: {
		company_logo_source_get_for_react_native: () => require('./assets/icons/app_icon_source.png'),
	},
};

export function getCustomerConfig(): CustomerConfig {
	return gamesConfig;
}

export function getCompanyLogoLocalSaved(): ImageSourcePropType {
	return getCustomerConfig().images.company_logo_source_get_for_react_native();
}

export function getAppIconInsideExpoLocalSaved() {
	return require('./assets/icons/app_icon_source.png');
}
