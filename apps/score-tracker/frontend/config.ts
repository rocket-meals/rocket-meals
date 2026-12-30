import { ImageSourcePropType } from 'react-native';
import type { CustomerConfigBase } from 'repo-depkit-common/appconfig/expoAppConfig';

// Shared shape (see repo-depkit-common/appconfig/expoAppConfig.ts) bound to
// react-native's image source type.
export type CustomerConfig = CustomerConfigBase<ImageSourcePropType>;

/**
 * OAuth client id (type "iOS") for the sync over the user's own Google Drive, created in the
 * Google Cloud project for the bundle id de.baumgartner-software.score-tracker. It is
 * not a secret. Empty: the sync is switched off and nothing of it is visible. No URL scheme is needed in app.config.ts, the login window
 * of iOS (ASWebAuthenticationSession) hands the answer straight back to the app.
 */
export const GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID: string = '313565920247-1h8fetf6ofp2pq899bh4pcvld3u1l9p2.apps.googleusercontent.com';

// DO NOT CHANGE THE NAME OF THIS FUNCTION: getBuildNumber
// The workflow action check-build-number-online will use this function to determine the build number
// and will fail if the function is not present or does not return a number.
// The build number is used to determine if a new build is required.
export function getBuildNumber() {
	// 23: OTA updates were broken: runtimeVersion policy "appVersion" included
	// the patch segment, so patch-only OTA updates never matched the installed
	// binary. getVersion() now pins the patch segment to 0 (like apps/frontend
	// and geonexia) — this build picks up the stable runtime version.
	// 25: shared expo-build-properties plugin from repo-depkit-common/appconfig
	// 26: Expo SDK 58 (React Native 0.88, built with Xcode 27.1 - fills the
	//    screens of the iPhone Duo instead of sitting letterboxed)
	// 27: react-native-cloud-storage (iCloud Drive container for the automatic backup)
	// 28: expo-secure-store and expo-web-browser (sign in for the sync over Google Drive)
	// 29: react-native-cloud-storage and the iCloud container removed, the sync over Google Drive replaces it
	return 29;
}

// DO NOT CHANGE THE NAME OF THIS FUNCTION: getMajorVersion
// The ios-submit-review workflow reads this function: while the major version is
// below 1 the app counts as still in development and is never submitted to
// App Review automatically after a build. Raise to 1 for the first public release.
export function getMajorVersion() {
	return 0;
}

export function getVersionPatch() {
	// 3: the summed-patch experiment already shipped patch 2 from master;
	// never decrease the visible patch version.
	// 4: common/common-ui: weather API helper + WeatherPreview playbook entry
	// 5: settings: whole-database export/import (Datensicherung group);
	//    version display from the JS bundle (OTA patch bumps visible)
	// 6: shared Expo app config moved to repo-depkit-common/appconfig
	// 7: privacy manifest declared per app from named building blocks
	// 8: SonarCloud clean-up (count labels, import plan and share codec split)
	// 9: data-clumps clean-up (shared app settings, match record and customer
	//    config types)
	// 10: MyMap (web): message origin check kept inline at the listener
	// 11: app version shown at the bottom of the drawer
	// 12: local ids from the shared UuidHelper (repo-depkit-common)
	// 13: shared translation keys/catalogue moved to repo-depkit-common
	// 14: repaired French texts in the shared translation catalogue
	// 15: apostrophe-truncation check added to the shared translation validation
	// 16: translation lookup accepts a language code in any case and region
	// 17: shared food offer price helper added to repo-depkit-common
	// 18: shared translation catalogue gained the measurement unit symbols
	// 19: shared price formatting uses a narrow no-break space before the symbol
	// 20: NumberHelper sets every value/unit pair with a narrow no-break space
	// 21: shared IBAN recognition helper added to repo-depkit-common
	// 22: shared IBAN recognition no longer reads a number out of surrounding words
	// 23: shared IBAN recognition reads welded groups, refuses lettered bodies
	// 24: shared IBAN form helpers: spacing-aware length and field validation
	// 25: shared IBAN validation against the registry's character patterns
	// 26: common-ui: PrintHidden keeps tap affordances off the printed page
	// 27: form PDF: letterhead carries only the logo, the issuer in the footer
	// 28: master merged back in - PrintHidden next to the form PDF letterhead
	// 29: common: FileNameHelper for file names that survive http headers and file systems
	// 30: common: GuestAccountHelper and popup events restricted to anonymous users
	// 31: common: guest accounts use guest.example.com (Directus rejects .invalid on login)
	// 32: common: default nickname Guest_<YYMMDDHHmm> for guest profiles
	// 33: common: shared chat and food feedback rules (ChatHelper, FoodFeedbackChatStatusHelper, RelationHelper)
	// 34: common: McpAccessHelper for the MCP server access (public and personal tokens)
	// 35: common: the public MCP user has a fixed token (McpAccessHelper.PUBLIC_USER_TOKEN)
	// 36: common: McpAccessHelper - personal MCP tokens come from /utils/random/string (no backend endpoint)
	// 37: common: food feedback status can be set by hand (FoodFeedbackChatStatusHelper)
	// 38: common: McpAccessHelper public token "PUBLIC" + /mcp-public-user endpoint; common-ui: monospace inline code in markdown
	// 39: common: McpInstructionHelper + MCP instruction texts in commonTranslations
	// 40: common: AppFeedbackChatStatusHelper (status, filters and chat of app feedbacks)
	// 41: common-ui: avatar SVG generation moved to MyAvatar/AvatarSvg (no react-native), shared with the backend
	// 42: course timetable redesign (common-ui: MyCalendarMonth in SettingsListDate, MyColorSelection, SettingsListColor)
	// 43: common: app feedbacks without chat can be marked as done (app_feedbacks.state)
	// 44: common: DefaultProfileHelper (scientist default nickname + avatar for new profiles)
	// 45: common: DefaultProfileHelper.findScientist
	// 46: common: default scientist nickname without number
	// 47: common: FeatureWishHelper and collection name feature_whishes
	// 48: common: FeatureWishHelper author like and delete rules, CollectionNames.DIRECTUS_FIELDS
	// 49: common-ui: MyButton with translated action buttons (save, submit, update, edit, cancel, delete)
	// 50: merge of master (backend feedback pages)
	// 51: common-ui: SettingsListBoolean can show a loading spinner
	// 52: common: app feedback state kept in sync with its chat, delayed chat mails
	// 53: common: profiles.email_notifications
	// 54: common: app feedback status only from state
	// 55: common: profiles.email_notifications removed again
	// 56: SonarCloud reliability: floating promises marked with void, async without await removed
	// 57: SonarCloud reliability: remaining bugs (labels, regex backtracking, codePointAt, sort compare)
	// 58: SonarCloud: remaining maintainability findings and security hotspots resolved
	// 59: data clumps refactored into shared types and parameter objects
	// 60: common: feature wishes mode (disabled / vote only / vote and submit / submit only)
	// 61: common: app usage event names and the app_usage_events_enabled switch
	// 62: common: app_settings.app_usage_events_enabled is a checkbox tree ("Alle" on top), nothing ticked collects nothing
	// 63: common-ui: silhouette avatar config (SilhouetteAvatar), used by the Live-Puls page
	// 64: common: app_settings.maintenance_message type
	// 70: common: ChatHelper read status helpers, chats.date_last_message and chats_participants.read_until types
	// 71: common: NumberHelper.formatZeroPadded
	// 72: common-ui: FontHelper.getMonospaceFontFamily (Menlo on iOS, monospace elsewhere)
	// 73: monospace texts use FontHelper.getMonospaceFontFamily (Menlo on iOS)
	// 74: common: FoodFeedbackReactionHelper, foods_feedbacks.support_reaction types
	// 75: common: FoodFeedbackReactionHelper.groupReactions, ChatHelper.isFoodFeedbackChat
	// 76: common: FoodFeedbackReactionHelper.isWithinHintWindow
	// 77: common: LegalEntities (company data for imprints and legal documents)
	// 78: common: a support reaction alone no longer marks a food feedback as done
	// 79: common: full language codes ("de-DE"), name sorting finds "de-DE" rows for "de"
	// 80: common: popup events can be shown in the food offers (display_mode)
	// 81: common: popup events can be shown above or below the first day of the food offers
	// 82: common: popup events merged into news (display_locations, date_end, canteens)
	// 83: common: popup_events types removed
	// 84: common-ui: SettingsList accentColor
	// 85: common: food feedback reaction 😢 (FoodFeedbackReactionHelper)
	// 86: common: ten more food feedback reactions (FoodFeedbackReactionHelper)
	// 87: common: AppScreens map instead of leaflet-map, price-group removed. common-ui: placeholder contrast
	// 88: common-ui: theme screen.errorText
	// 89: bottom sheet modals always fully open (no dynamic sizing)
	// 90: closing a bottom sheet: backdrop gone at once, app usable right away, 200 ms close animation
	// 91: swiping a bottom sheet down frees the app at once (backdrop gone when the close starts)
	// 92: common: DirectusImageHelper (square crops around the focal point)
	// 93: common-ui: map only accepts messages of the app (security)
	// 94: common: FoodFeedbackCommentHistoryHelper (comment history of food feedbacks)
	// 95: common: ServerHelper.DARMSTADT_SERVER_CONFIG
	// 96: common: types and collection names of tenants and app appearances
	// 97: common: app_settings per tenant (types)
	// 98: common: tenant on wikis and app feedbacks (types)
	// 99: common: wikis.replace_variables (types)
	// 100: common: tenants.news_parser (types)
	// 101: common: app_settings.login_background_image (types)
	// 102: common: tenants.housing_parser (types)
	// 103: common-ui: markdown link buttons full width with arrow, links below each other as a list
	// 104: housing and campus cards with the food offers margins, drawer logo without frame
	// 105: Apple age rating answers for the new questions (dating, shared location, GRAC) in repo-depkit-common
	// 106: common: collectible events have a tenant field (database types)
	// 107: redesigned opaque toast from repo-depkit-common-ui
	// 107: common: AiConnectHelper and ai_connections database type
	// 108: common: AiConnectHelper scope rocket-meals:account
	// 109: common: AiConnectHelper uses the built-in Directus MCP, more CollectionNames for directus tables
	// 110: common: AiConnectHelper consent page served by the backend, MCP instruction steps for OAuth
	// 111: common: AiConnectHelper login path and CollectionNames.DIRECTUS_SETTINGS
	// 117: automatic iCloud backup with restore question on a fresh install (build 27)
	// 118: common: AiConnectHelper app handoff paths and texts
	// 119: common: AiConnectHelper one time code paths and texts
	// 121: common-ui: MyMap can remember its last view
	// 122: common-ui: MyMap last view stores only the camera
	// 123: common: CountUpBuffer and CollectibleEventStatsHelper
	// 124: common-ui: map location and north buttons accept a style and icon size
	// 125: common-ui: markdown keeps paragraph gaps on iOS and Android (render engine defaults)
	// 126: common: BusinessHoursDayHelper
	// 127: select lists: selected option as filled circle with check
	// 128: sync of friends, games and matches between devices over the user's Google Drive
	// 129: automatic iCloud backup removed, the sync over Google Drive replaces it
	return 129;
}

// Version used for app.config.ts (`version`, and thus the expo-updates
// runtimeVersion via policy "appVersion") — the patch segment is pinned to 0
// like in apps/frontend/app: OTA updates only apply when the runtime version
// matches the installed binary exactly, so including the (OTA-bumped) patch
// here would make every patch update invisible to existing builds.
export function getVersion() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + 0;
}

// Full version incl. the real patch segment, shown on the settings screen so
// users can verify which OTA update they are running.
export function getVersionInternalForAppsettingsScreen() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + getVersionPatch();
}

// Contact address shown in the settings screen (support row) and used as the
// Google Play contact email in store-metadata.ts.
export const SUPPORT_EMAIL = 'nils@baumgartner-software.de';

// Public privacy policy for the app stores (App Store Connect "App-Informationen"
// and the in-app "Datenschutzerklärung" row link to the same ground truth).
export const PRIVACY_POLICY_URL = 'https://github.com/rocket-meals/rocket-meals/blob/master/apps/score-tracker/PRIVACY.md';

export const scoreTrackerConfig: CustomerConfig = {
	// User-facing brand name - matches `name` in app.config.ts (home screen) so
	// the store listing, the device and the in-app branding all say the same.
	projectName: 'Punktlandung',
	// App Store Connect Apple-ID (App-Informationen -> Apple-ID), required for
	// non-interactive "eas submit" (injected as submit.production.ios.ascAppId).
	appleAppId: '6791191897',
	images: {
		company_logo_source_get_for_react_native: () => require('./assets/icons/app_icon_source.png'),
	},
};

export function getCustomerConfig(): CustomerConfig {
	return scoreTrackerConfig;
}

export function getCompanyLogoLocalSaved(): ImageSourcePropType {
	return getCustomerConfig().images.company_logo_source_get_for_react_native();
}

export function getAppIconInsideExpoLocalSaved() {
	return require('./assets/icons/app_icon_source.png');
}
