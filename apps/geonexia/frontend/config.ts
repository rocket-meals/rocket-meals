import { ImageSourcePropType } from 'react-native';

export type CustomerConfig = {
	projectName: string;
	images: {
		company_logo_source_get_for_react_native: () => ImageSourcePropType;
	};
};

/**
 * OAuth client id (type "iOS") for the sync over the user's own Google Drive, created in the
 * Google Cloud project for the bundle id de.baumgartner-software.geonexia. It is
 * not a secret. Empty: the sync is switched off and nothing of it is visible. No URL scheme is needed in app.config.ts, the login window
 * of iOS (ASWebAuthenticationSession) hands the answer straight back to the app.
 */
export const GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID: string = '313565920247-22c669j73c3m25ldv9asb442lm1cp5lg.apps.googleusercontent.com';

// DO NOT CHANGE THE NAME OF THIS FUNCTION: getBuildNumber
// The workflow action check-build-number-online will use this function to determine the build number
// and will fail if the function is not present or does not return a number.
// The build number is used to determine if a new build is required.
export function getBuildNumber() {
	// 21: OTA updates were broken: runtimeVersion policy "appVersion" included
	// the patch segment, so patch-only OTA updates never matched the installed
	// binary. getVersion() now pins the patch segment to 0 — this build picks
	// up the stable runtime version plus the update-on-start loader.
	// 23: Expo SDK 58 (React Native 0.88, built with Xcode 27.1 - fills the
	//    screens of the iPhone Duo instead of sitting letterboxed)
	// 24: react-native-cloud-storage (iCloud Drive container for the automatic backup)
	// 25: react-native-cloud-storage and the iCloud container removed, the sync over Google Drive replaces it
	return 25;
}

// DO NOT CHANGE THE NAME OF THIS FUNCTION: getMajorVersion
// The ios-submit-review workflow reads this function: while the major version is
// below 1 the app counts as still in development and is never submitted to
// App Review automatically after a build. Raise to 1 for the first public release.
export function getMajorVersion() {
	return 0;
}

export function getVersionPatch() {
	// Never decrease the visible patch version.
	// 9: GPS tracking + TTS announcements reset to pre-2026-07-10 behavior;
	//    tappable speed/pace stats open a history bar chart modal
	// 10: reliable background GPS capture (headless updates feed the crash
	//     snapshot instead of stopping the task); weather saved on activities
	// 11: settings: whole-database export/import (Datensicherung group,
	//     shared SettingsListSqliteBackup from common-ui)
	// 12: shared Expo app config moved to repo-depkit-common/appconfig
	// 13: privacy manifest declared per app from named building blocks
	// 14: SonarCloud clean-up (recording location update split into helpers)
	// 15: SonarCloud/data-clumps clean-up (live speed kept in a ref, shared
	//     modal/license/sqlite settings types)
	// 16: MyMap (web): message origin check kept inline at the listener
	// 17: app version shown at the bottom of the drawer
	// 18: local ids from the shared UuidHelper (repo-depkit-common)
	// 19: shared translation keys/catalogue moved to repo-depkit-common
	// 20: repaired French texts in the shared translation catalogue
	// 21: apostrophe-truncation check added to the shared translation validation
	// 22: translation lookup accepts a language code in any case and region
	// 23: shared food offer price helper added to repo-depkit-common
	// 24: shared translation catalogue gained the measurement unit symbols
	// 25: shared price formatting uses a narrow no-break space before the symbol
	// 26: NumberHelper sets every value/unit pair with a narrow no-break space
	// 27: shared IBAN recognition helper added to repo-depkit-common
	// 28: shared IBAN recognition no longer reads a number out of surrounding words
	// 29: shared IBAN recognition reads welded groups, refuses lettered bodies
	// 30: shared IBAN form helpers: spacing-aware length and field validation
	// 31: shared IBAN validation against the registry's character patterns
	// 32: common-ui: PrintHidden keeps tap affordances off the printed page
	// 33: form PDF: letterhead carries only the logo, the issuer in the footer
	// 34: master merged back in - PrintHidden next to the form PDF letterhead
	// 35: common: FileNameHelper for file names that survive http headers and file systems
	// 36: common: GuestAccountHelper and popup events restricted to anonymous users
	// 37: common: guest accounts use guest.example.com (Directus rejects .invalid on login)
	// 38: common: default nickname Guest_<YYMMDDHHmm> for guest profiles
	// 39: common: shared chat and food feedback rules (ChatHelper, FoodFeedbackChatStatusHelper, RelationHelper)
	// 40: common: McpAccessHelper for the MCP server access (public and personal tokens)
	// 41: common: the public MCP user has a fixed token (McpAccessHelper.PUBLIC_USER_TOKEN)
	// 42: common: McpAccessHelper - personal MCP tokens come from /utils/random/string (no backend endpoint)
	// 43: common: food feedback status can be set by hand (FoodFeedbackChatStatusHelper)
	// 44: common: McpAccessHelper public token "PUBLIC" + /mcp-public-user endpoint; common-ui: monospace inline code in markdown
	// 45: common: McpInstructionHelper + MCP instruction texts in commonTranslations
	// 46: common: AppFeedbackChatStatusHelper (status, filters and chat of app feedbacks)
	// 47: common-ui: avatar SVG generation moved to MyAvatar/AvatarSvg (no react-native), shared with the backend
	// 48: course timetable redesign (common-ui: MyCalendarMonth in SettingsListDate, MyColorSelection, SettingsListColor)
	// 49: common: app feedbacks without chat can be marked as done (app_feedbacks.state)
	// 50: common: DefaultProfileHelper (scientist default nickname + avatar for new profiles)
	// 51: common: DefaultProfileHelper.findScientist
	// 52: common: default scientist nickname without number
	// 53: common: FeatureWishHelper and collection name feature_whishes
	// 54: common: FeatureWishHelper author like and delete rules, CollectionNames.DIRECTUS_FIELDS
	// 55: common-ui: MyButton with translated action buttons (save, submit, update, edit, cancel, delete)
	// 56: merge of master (backend feedback pages)
	// 57: common-ui: SettingsListBoolean can show a loading spinner
	// 58: common: app feedback state kept in sync with its chat, delayed chat mails
	// 59: common: profiles.email_notifications
	// 60: common: app feedback status only from state
	// 61: common: profiles.email_notifications removed again
	// 62: SonarCloud reliability: floating promises marked with void, async without await removed
	// 63: SonarCloud reliability: remaining bugs (labels, regex backtracking, codePointAt, sort compare)
	// 64: SonarCloud: remaining maintainability findings and security hotspots resolved
	// 65: data clumps refactored into shared types and parameter objects
	// 66: common: feature wishes mode (disabled / vote only / vote and submit / submit only)
	// 67: common: app usage event names and the app_usage_events_enabled switch
	// 68: common: app_settings.app_usage_events_enabled is a checkbox tree ("Alle" on top), nothing ticked collects nothing
	// 69: common-ui: silhouette avatar config (SilhouetteAvatar), used by the Live-Puls page
	// 70: common: app_settings.maintenance_message type
	// 76: common: ChatHelper read status helpers, chats.date_last_message and chats_participants.read_until types
	// 77: common: NumberHelper.formatZeroPadded
	// 78: common-ui: FontHelper.getMonospaceFontFamily (Menlo on iOS, monospace elsewhere)
	// 79: monospace texts use FontHelper.getMonospaceFontFamily (Menlo on iOS)
	// 80: common: FoodFeedbackReactionHelper, foods_feedbacks.support_reaction types
	// 81: common: FoodFeedbackReactionHelper.groupReactions, ChatHelper.isFoodFeedbackChat
	// 82: common: FoodFeedbackReactionHelper.isWithinHintWindow
	// 83: common: LegalEntities (company data for imprints and legal documents)
	// 84: common: a support reaction alone no longer marks a food feedback as done
	// 85: common: full language codes ("de-DE"), name sorting finds "de-DE" rows for "de"
	// 86: common: popup events can be shown in the food offers (display_mode)
	// 87: common: popup events can be shown above or below the first day of the food offers
	// 88: common: popup events merged into news (display_locations, date_end, canteens)
	// 89: common: popup_events types removed
	// 90: common-ui: SettingsList accentColor
	// 91: common: food feedback reaction 😢 (FoodFeedbackReactionHelper)
	// 92: common: ten more food feedback reactions (FoodFeedbackReactionHelper)
	// 93: common: AppScreens map instead of leaflet-map, price-group removed. common-ui: placeholder contrast
	// 94: common-ui: theme screen.errorText
	// 95: bottom sheet modals always fully open (no dynamic sizing)
	// 96: closing a bottom sheet: backdrop gone at once, app usable right away, 200 ms close animation
	// 97: swiping a bottom sheet down frees the app at once (backdrop gone when the close starts)
	// 98: common: DirectusImageHelper (square crops around the focal point)
	// 99: common-ui: map only accepts messages of the app (security)
	// 100: common: FoodFeedbackCommentHistoryHelper (comment history of food feedbacks)
	// 101: common: ServerHelper.DARMSTADT_SERVER_CONFIG
	// 102: common: types and collection names of tenants and app appearances
	// 103: common: app_settings per tenant (types)
	// 104: common: tenant on wikis and app feedbacks (types)
	// 105: common: wikis.replace_variables (types)
	// 106: common: tenants.news_parser (types)
	// 107: common: app_settings.login_background_image (types)
	// 108: common: tenants.housing_parser (types)
	// 109: common-ui: markdown link buttons full width with arrow, links below each other as a list
	// 110: housing and campus cards with the food offers margins, drawer logo without frame
	// 111: Apple age rating answers for the new questions (dating, shared location, GRAC) in repo-depkit-common
	// 112: common: collectible events have a tenant field (database types)
	// 113: recording keeps running in the background without the "Always"
	//      location permission (task-based updates instead of a foreground
	//      watcher), no map updates while backgrounded, music ducking ends
	//      with the announcement, record screen and Seaphara load on the web
	// 114: redesigned opaque toast from repo-depkit-common-ui
	// 114: common: AiConnectHelper and ai_connections database type
	// 115: common: AiConnectHelper scope rocket-meals:account
	// 116: common: AiConnectHelper uses the built-in Directus MCP, more CollectionNames for directus tables
	// 117: common: AiConnectHelper consent page served by the backend, MCP instruction steps for OAuth
	// 118: common: AiConnectHelper login path and CollectionNames.DIRECTUS_SETTINGS
	// 124: automatic iCloud backup with restore question on a fresh install (build 24)
	// 125: settings: scroll indicator stays at the right edge (iOS drew it in the middle of the list)
	// 126: common: AiConnectHelper app handoff paths and texts
	// 127: common: AiConnectHelper one time code paths and texts
	// 129: polished look: branded startup loader with hex ripples, honeycomb map loader,
	//      friendly error screen, animated empty states, translated menu and screen titles
	// 130: settings lists get the 16 px side margin of Rocket Meals
	// 131: side menu lies over the screen (drawerType front) like Rocket Meals
	// 132: screens redesigned: activity and route cards with route preview, statistics with weekly chart,
	//      achievements and challenges heroes, settings hero and translated labels, feature wishes,
	//      activity and route detail hero cards, demo data in Experimental
	// 133: map opens at the last view and shows a picture of it while loading (record screen)
	// 134: map last view: only the camera is stored, no picture
	// 135: smooth map lines, detail info below the map, photo or satellite card backgrounds
	// 136: option for smooth or classic map lines
	// 137: cards show the real map instead of the satellite image
	// 138: (master)
	// 139: common: CountUpBuffer and CollectibleEventStatsHelper
	// 140: dev mode keeps its own test routes and test activities
	// 141: route planner (start point, checkpoints along paths, edit existing routes)
	// 142: dev test data: Burgwald Dinklage routes made from simulated runs
	// 143: enclosed tiles of an activity or route are filled in light green
	// 144: all map buttons share one size and style, side buttons of the record panel match
	// 145: home button asks to place the castle, castle tile offers to move home
	// 146: announcements can play recorded voice lines (assets/voices),
	//      text to speech stays the fallback
	// 147: metrics only while running, route picker with search and cards
	// 148: recorded voice "Nils (männlich)" for German announcements (131 clips), shown as default
	//      next to "System generiert"; test screen for every voice line in the settings;
	//      recorded announcements no longer stay silent after the first one on iOS
	// 149: whole app polished: German number format, consistent terms (Felder, Wegpunkt, Herausforderungen),
	//      all screens translated, detail maps use the chosen map style, activities menu with labels
	// 150: route picker cards show the same map picture as the routes screen
	// 151: recorded voice lines are audible with the iPhone's mute switch on (test buttons in the
	//      settings were silent on a muted phone)
	// 152: common-ui: markdown keeps paragraph gaps on iOS and Android (render engine defaults)
	// 153: common: BusinessHoursDayHelper
	// 154: select lists: selected option as filled circle with check
	// 155: sync of activities and routes between devices over the user's Google Drive
	// 156: automatic iCloud backup removed, the sync over Google Drive replaces it
	return 156;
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

export const geonexiaConfig: CustomerConfig = {
	projectName: 'Geonexia',
	images: {
		company_logo_source_get_for_react_native: () => require('./assets/generated/company.png'),
	},
};

export function getCustomerConfig(): CustomerConfig {
	return geonexiaConfig;
}

export function getCompanyLogoLocalSaved(): ImageSourcePropType {
	return getCustomerConfig().images.company_logo_source_get_for_react_native();
}

export function getAppIconInsideExpoLocalSaved() {
	return require('./assets/icons/app_icon_source.png');
}
