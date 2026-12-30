// This file is evaluated in two contexts: by Expo when it builds the app
// config (see app.config.ts) and inside the app bundle itself, so it may only
// import modules that are safe in both - no Node built-ins.
import { ServerHelper } from 'repo-depkit-common';
// Settings that are deliberately identical in every app of this monorepo (iOS
// deployment target, Android SDK levels, OTA setup) live in
// repo-depkit-common/appconfig, together with the named building blocks each
// app composes its own privacy manifest from.
import {
	EXPO_OWNER,
	PrivacyAccessedApi,
	PrivacyCollectedData,
	getExpoBuildPropertiesPlugin,
	getExpoSplashScreenPlugin,
	getExpoUpdatesPlugin,
	getMealPhotoImagePickerPlugin,
	getPrivacyManifests,
	getRuntimeVersion,
	getUpdatesConfig,
	getWebConfig,
} from 'repo-depkit-common/appconfig/expoAppConfig';
import {ImageSourcePropType} from "react-native";

export { EXPO_ASC_KEY_ID, EXPO_ASC_ISSUER_ID, EXPO_APPLE_TEAM_ID, EXPO_APPLE_TEAM_TYPE } from 'repo-depkit-common';

export type CustomerConfig = {
        projectName: string;
        projectSlug: string | undefined;
	easUpdateId: string | undefined;
	easProjectId: string | undefined;
	appScheme: string | undefined;
	bundleIdIos: string | undefined;
	bundleIdAndroid: string | undefined;
	baseUrl: string;
	server_url: string;
	appleAppId?: string;
	// Controls whether the iOS submit workflow submits new builds to App Review.
	// Defaults to true when not set; set to false for apps that must never be submitted
	// automatically (e.g. the Rocket Meals demo/test app).
	iosAppStoreReviewSubmitEnabled?: boolean;
        images: {
                company_logo_source_path: string;
                company_logo_source_get_for_react_native: () => ImageSourcePropType;
                icon_logo_source_path: string;
                icon_logo_source_get_for_react_native: () => ImageSourcePropType;
        };
        foodoffers_show_separated_markings_breakdown?: boolean;
        // Alias of a tenant in the backend ("tenants" collection). When set, the app only loads
        // the canteens, foods, news, ... of this tenant and uses its app appearance (name, logo,
        // color). Not set: everything of the backend is loaded, like before tenants existed.
        backendTenantAlias?: string;
};

export enum ConfigCustomerEnum {
        TEST = 'test',
        SWOSY = 'swosy',
        STUDI_FUTTER = 'studi-futter',
        DARMSTADT = 'darmstadt'
}

// DO NOT CHANGE THE NAME OF THIS FUNCTION: getBuildNumber
// The workflow action check-build-number-online will use this function to determine the build number
// and will fail if the function is not present or does not return a number.
// The build number is used to determine if a new build is required.
export function getBuildNumber() {
	// 207: text recognition moved from Tesseract in a WebView to PaddleOCR on
	// onnxruntime. onnxruntime-react-native and @shopify/react-native-skia are
	// native modules, so this needs a new binary - it cannot ship as an OTA
	// update the way the WebView could.
	// 208: new dev client build for the PaddleOCR native modules. Android
	//      failed on a Gradle 9 incompatibility in onnxruntime-react-native,
	//      iOS went through - so 208 exists online for iOS only.
	// 209: same modules, with that library patched. A fresh number so both
	//      platforms build again rather than being skipped as already built.
	// 210: the patch itself was wrong - it compared two Lists, which the Groovy
	//      in Gradle 9 refuses. Corrected and verified against Gradle 9.3.1.
	// 211, 212: taken by dev client builds of other pull requests.
	// 213: Expo SDK 58 (React Native 0.88, built with Xcode 27.1). The iOS 27.1 SDK
	//      is what lets the app fill the screens of the iPhone Duo instead of
	//      sitting letterboxed in the middle.
	// 214: Android builds on the large EAS builder, the default one ran out of
	//      memory since SDK 58. A fresh number so iOS and Android build again.
	// 215: google-services.json (EAS file variable GOOGLE_SERVICES_JSON, Firebase project
	//      rocket-meals) is now part of the Android build, so Android devices get a push token.
	// 216: onnxruntime-react-native removed. Text recognition runs on onnxruntime-web in a
	//      WebView, nothing imported the native module any more, but its pod onnxruntime-c
	//      still had to be downloaded from download.onnxruntime.ai, which serves a wrong TLS
	//      certificate since late November 2026 and broke every iOS build.
	return 216;
}

export function getMajorVersion() {
	return 21;
}

export function getVersionPatch() {
        // 12: shared Expo app config moved to repo-depkit-common/appconfig
        // 13: privacy manifest declared per app from named building blocks
        // 14: content rights declared as "third-party content, rights held"
        // 15: SonarCloud clean-up (map message origin check, login debug panel)
        // 16: SonarCloud/data-clumps clean-up (shared redirect button, license and
        //     Google service account types)
        // 17: MyMap (web): message origin check kept inline at the listener
        // 18: image and file uploads fixed for Expo SDK 57 (expo/fetch form parts)
        // 19: food info modal titled "Speise Info"; app version shown in the drawer
        // 20: app usage event reported before the native rating prompt
        // 21: shared translation keys/catalogue moved to repo-depkit-common
        // 22: shared translation catalogue now also serves the backend; French texts repaired
        // 23: 20 French texts repaired that were cut off at an apostrophe
        // 24: language codes matched case- and region-insensitively when picking a translation
        // 25: food offers sold by weight show a base price ("0,40 €/100 g")
        // 26: the unit of that base price is translated where it is a known unit
        // 27: narrow no-break space before the € symbol, as before a unit
        // 28: every value/unit pair uses the narrow no-break space, nutrients included
        // 29: IBAN form field scans a giro card with the camera (Tesseract OCR,
        //     no native module - ships as an OTA update)
        // 30: the giro card scanner no longer reads a number out of the words
        //     printed around it (bank name, cardholder, "Gültig bis")
        // 31: taking the picture and reading it are separated - the camera
        //     preview and the engine's WebView are never on screen together
        // 32: a number is only read when its letters sit where an IBAN has them,
        //     and groups the engine welded together are read again
        // 33: the giro card scanner reads with PaddleOCR instead of Tesseract
        // 34: reading text is a shared useOcr hook now - it asks where the
        //     picture should come from (automatic camera, camera, photo)
        // 35: build number raised to 208
        // 36: onnxruntime-react-native patched for Gradle 9 (Android build)
        // 37: build number raised to 209
        // 38: the Gradle 9 patch compares integers now, not lists
        // 39: the IBAN form field keeps its printed spacing without being cut
        //     short, and checks the number rather than the spaces
        // 40: the OCR modal says what it read, closes itself for good, and wears
        //     the phone camera's own controls; IBANs are validated against the
        //     IBAN registry's character patterns
        // 41: the camera preview had no height at all in the sheet - its size
        //     comes from the aspect ratio now, not from a layout callback
        // 42: housing analytics reports for the handover protocols (management menu)
        // 43: housing analytics reports exportable as PDF (print) and CSV on the web
        // 44: common-ui: PrintHidden keeps tap affordances off the printed page
        // 45: form PDF: letterhead carries only the logo, the issuer's name moved
        //     to the footer
        // 46: master merged back in - housing analytics reports next to the form
        //     PDF letterhead changes
        // 47: form fields grouped into tabs, last editor shown on the protocol and
        //     in the PDF, search over form contents, experimental inventory items
        //     with QR codes
        // 48: form submission screen shows the filled form as a PDF (debug view),
        //     rendered on the fly by the backend's new form-pdf-preview endpoint
        // 49: that endpoint takes the submission id alone and reuses the mail
        //     hook's own pdf generation - the app only asks and shows
        // 50: safe file names come from common's FileNameHelper, and every call
        //     to our own backend goes through the authorized fetch wrapper
        // 51: guest profiles on the login screen, popup events only for anonymous
        //     users with a button to the login screen
        // 52: guest accounts use guest.example.com - Directus rejects .invalid on login
        // 53: guest account shown in settings, onboarding offered again after
        //     logout/account deletion, no backend logout without a session
        // 54: guests delete their account instead of logging out
        // 55: deleting an account deletes profile and user (not only the profile)
        // 56: login buttons are 50px tall instead of 58px, "Anmelden als: Gast",
        //     "Ohne Account fortfahren" is a text link now, login links get a
        //     24px touch target
        // 57: "Lieber anonym bleiben?" replaced by a neutral "Alternativ:", so the
        //     guest account is not pushed aside by the anonymous option
        // 58: the link after it reads "Eingeschränkt ohne Account weiter"
        // 59: unverified profiles (profiles.verified) can be kept from rating and
        //     commenting foods via foods_ratings_enabled_for_unverified and
        //     foods_feedbacks_comments_type_for_unverified
        // 60: profile updates no longer send the read-only field "verified"
        // 61: foods_feedbacks_comments_type_for_unverified = "inherit" follows the regular comments type
        // 62: foods_ratings_type "disabled" hides the stars and the rating quick action;
        //     foods_ratings_type_for_unverified (inherit/disabled) for unverified profiles
        // 63: rating/comment input locked for guests when only verified accounts may use it,
        //     with the hint that a guest account is not enough
        // 64: the OCR engine (onnxruntime, Skia) is loaded when a scan starts, not
        //     when a form with an IBAN field opens - the form screens crashed on
        //     Android; form screens get an error page instead of closing the app
        // 65: a failed text recognition ends the scan with one modal: the error to
        //     copy, or reported to support in one tap (app feedback filled in by the app)
        // 66: text recognition runs on onnxruntime's WebAssembly build on every
        //     platform - on a device inside a WebView - instead of the native
        //     binding that crashed Android on the first scan
        // 67: the camera preview fills the sheet's full width (no black strip on
        //     the right), the giro card frame has a card's shape and is white
        // 68: opening a food offer the food import replaced since shows a translated
        //     hint and reloads the list instead of "Request failed with status code 403"
        // 69: logout clears the cached food offers (sqlite food_offers_cache_*)
        // 70: logout also clears the food offer list's in-memory cache
        // 71: the details of a food offer that no longer exists close themselves
        // 72: the food offer list asks the server again on focus and when the app returns
        //     from the background (in-memory days were served without it); a dish opened
        //     from a chat shows the food when its offer no longer exists
        // 73: common: shared chat rules (ChatHelper) - chat messages sorted by the shared helper
        // 74: public links under /public/ (give feedback, app download, app download management) and the new MCP instruction screen /public/mcp-instruction; app download cards show an external-link icon
        // 75: MCP instruction screen shows the fixed public MCP token without asking the server
        // 76: MCP instruction screen: ?ai-agent=claude|openai|other preselects the assistant, the user
        //     picks personal or public access (login button without an account), UI labels quoted in monospace
        // 77: the MCP instruction screen's preselect parameter is ?assistant= (?ai-agent= still read)
        // 78: MCP instruction screen shows the OpenAI and Claude symbols (unchanged brand assets) with a trademark notice
        // 79: MCP personal token: random string from Directus saved via PATCH /users/me; an existing token can only be replaced
        // 80: MCP instruction screen: provider and account sections fold away once chosen, the steps
        //     appear after the account choice, every step links to support ("?title=" prefills the form)
        // 81: common: food feedback status can be set by hand (FoodFeedbackChatStatusHelper)
        // 82: MCP instruction screen: token created on "connect with my account", steps only once a token
        //     (or <TOKEN> placeholder) exists, copy rows show only the value, one support link at the end,
        //     token shown and revocable at the bottom; public MCP user ensured via POST /mcp-public-user
        //     (token now "PUBLIC"); common-ui: inline code in markdown renders monospace
        // 83: MCP instruction: providers, steps and token flow from common McpInstructionHelper, texts in commonTranslations
        // 84: chat: the initial message (e.g. a food feedback comment) is shown as a labelled
        //     context card instead of a bubble, so it is not taken for a message of either side
        // 85: common: AppFeedbackChatStatusHelper (status, filters and chat of app feedbacks)
        // 86: common-ui: avatar SVG generation moved to MyAvatar/AvatarSvg (no react-native), shared with the backend
        // 87: profiles.date_updated is also set on app start (web too) and when the app returns to the foreground
        // 88: an expired login is detected (sign in again) instead of silently continuing as the
        //     public role; a failed token refresh while offline no longer drops the session
        // 89: feedback app-state snapshot carries __session (token flags and expiry, no values)
        // 90: logout no longer fails with "database is locked"; device updates no longer send the
        //     display_group layout field (403 on tenants whose User policy does not list it)
        // 91: debug view: session state, expire access token, invalidate refresh token
        // 92: course timetable redesign (common-ui: MyCalendarMonth in SettingsListDate, MyColorSelection, SettingsListColor)
        // 93: course timetable: empty-state import button with a short label; empty state and Stud.IP import sheet use SettingsList rows instead of buttons that cut off their labels
        // 94: course timetable: day label is the smart readable date (Heute, Morgen, weekday), navigation and day/week switch in one row
        // 95: Stud.IP import reads locations sent as an object too; the event modal shows the event JSON (with the Stud.IP data) in debug mode
        // 96: common: app feedbacks without chat can be marked as done (app_feedbacks.state)
        // 97: onboarding step "Das bist du": default scientist avatar + nickname, customizable
        // 98: onboarding: "i" next to the default avatar explains which scientist the profile is named after
        // 99: onboarding: avatar step last, editor starts with presets while the scientist avatar is set, texts without dashes/semicolons
        // 100: default nickname without number (e.g. Curie), info modal heading aligned with its text
        // 101: feature wishes: tile in the food offers, entry in the settings, modal to submit and like wishes
        // 102: feature wishes: own wishes without account no longer vanish from the device (SDK unwraps `data`)
        // 103: feature wishes: wishes submitted without account stay under "Deine Wünsche" after signing in
        // 104: feature wishes: details with delete and update, likes of own wishes, icons and colors of the states from Directus
        // 105: common-ui: MyButton with translated action buttons (save, submit, update, edit, cancel, delete)
        // 106: merge of master (backend feedback pages)
        // 107: push notifications offered after app feedback, feature wish or comment
        //     (iOS: own modal first, the system dialog is no longer shown at app start)
        // 108: our explanation before the system push dialog on Android too, nowhere asked unprompted
        //     (app start, food offers, washing machines); food reminder uses it; housing: options
        //     modal, hint panel and button in the "free rooms" modal to be notified about free apartments
        // 109: free apartment push notification on the housing screen is a plain switch now
        // 110: housing options show the sort row in the housing color with the current choice
        // 111: settings: free apartment push switch under housing, canteen notification row
        //      in the foods color, housing sort shows "last opened" too
        // 112: housing and canteen settings are shared rows: the options modals and the
        //      settings screen show the same settings, color and current values
        // 113: settings list the canteen and housing settings directly again (shared rows stay);
        //      the free apartment push switch shows a spinner while it is being switched
        // 114: common: app feedback state kept in sync with its chat, delayed chat mails
        // 115: common: profiles.email_notifications
        // 116: common: app feedback status only from state
        // 117: common: profiles.email_notifications removed again
        // 118: maintenance banner from app_settings.maintenance_start/_end
        // 119: maintenance window read as UTC timestamps
        // 120: SonarCloud reliability: floating promises marked with void, async without await removed
        // 121: SonarCloud reliability: remaining bugs (labels, regex backtracking, codePointAt, sort compare)
        // 122: SonarCloud: remaining maintainability findings and security hotspots resolved
        // 123: data clumps refactored into shared types and parameter objects
        // 124: the badge on the app icon is set back to 0 whenever the app is opened
        // 125: the push question after a feedback, wish or comment is asked by count
        //      per category (first time, then after every no at twice the count)
        // 126: food comments are asked with a larger gap (1, 3, 10, 20, 40, then doubling)
        // 127: the push question has a playbook page (always show / ask with logic)
        // 128: push messages also pop up at the top while the app is open
        // 129: settings: "Support & FAQ" in its own group "Hilfe & Kontakt"
        // 130: feature wish form: the sheet lifts above the keyboard again (no autoFocus),
        //      Enter in the title sends the wish
        // 131: feature wishes: app_settings.feature_wishes_mode (off, vote only, vote and
        //      submit, submit only) replaces the on/off switch
        // 132: debug switch "simulate feature wishes" in the settings
        // 133: own feature wishes that are not public yet show their review state and an edit icon on the right instead of likes
        // 134: settings search, "further settings" in the housing options, usage events for
        //      screens, buildings and markings, filtered by app_settings.app_usage_events_enabled
        // 135: app_settings.app_usage_events_enabled is a checkbox tree ("Alle" on top), nothing ticked collects nothing
        // 136: common-ui: silhouette avatar config (SilhouetteAvatar), used by the Live-Puls page
        // 137: maintenance modal with app_settings.maintenance_message, shown on start and when the server looks down
        // 138: maintenance modal: project color side bar, offline hint when no own message is set
        // 139: maintenance modal: one line "from ... to ... some features unavailable", below only the own markdown text
        // 140: maintenance modal: "Server-Update: Wir spielen neue Funktionen ein." above the own text
        // 141: maintenance: no automatic modal (banner only), no error toasts while it runs,
        //      project logo and color kept when the server info cannot be loaded
        // 142: experimental screen "Store-Versionen" compares the installed version with the
        //      App Store and Google Play versions (major and build number only)
        // 148: chats: read status per participant (read_until) synced with the server, chats refetched on foreground
        // 149: onboarding user count prefetched on the login screen, counter starts zero-padded
        //      ("00.000") and renders in the system monospace font
        // 150: onboarding waits (max 2s) for the user count, no 0 to 999 placeholder anymore
        // 151: user count request moved into UserHelper (extends CollectionHelper)
        // 152: user count cache as UserCountHelper class with static fields instead of let variables
        // 153: user count request in helper/UserHelper (now extends CollectionHelper), onboarding
        //      cache renamed to OnboardingUserCountCache
        // 154: named Intl limits instead of magic numbers for the zero-padded user count
        // 155: zero-padded user count via NumberHelper.formatZeroPadded (repo-depkit-common)
        // 156: monospace font from FontHelper.getMonospaceFontFamily (common-ui) everywhere
        // 157: common: FoodFeedbackReactionHelper, foods_feedbacks.support_reaction types
        // 158: hint above the food offers when the canteen reacted to a food feedback
        // 159: food feedback responses card: reactions bundled, chat messages, details modal
        // 160: notification screen becomes favorites, ratings & notifications with tabs and search
        // 161: own food feedbacks as cards: from you / from the canteen, chat button
        // 162: responses modal lists feedbacks with a new chat message first
        // 163: own comment in the food feedback card in italics and quotation marks
        // 164: food feedback responses card only announces chats of the last 14 days
        // 165: common: LegalEntities (company data for imprints and legal documents)
        // 166: chats without a message are not unread, food feedback chats only at the own ratings
        //      (dev setting to list them in chats), seen reactions no longer reset by profile writes,
        //      contrast color on the chat button
        // 167: back from a food feedback chat goes to the own ratings, dev button resets seen reactions
        // 168: common: a support reaction alone no longer marks a food feedback as done
        // 169: the language is stored as full code ("de-DE") and saved in the profile
        // 170: feature wish form says it is about app features (not meals), hint text in contrast color
        // 171: the feature wishes tile in the food offers has no "Hide" button anymore
        // 172: food details show the name again (translation matched on the base language of "de-DE")
        // 173: back in a chat returns to the screen it was opened from (e.g. the food offers)
        // 174: free text inputs (food comments, app feedback, support chat) ask not to enter personal data
        // 175: device data note on the feedback screen without a dash
        // 176: popup events can be shown as a compact card in the food offers instead of a popup
        // 177: popup events in the food offers can be placed above or at the end of the first day
        // 178: popup events are news now: popup and food offers cards come from news.display_locations
        // 179: popup_events collection removed, popups only come from news
        // 180: food offers news cards cannot be hidden (no x, no "do not show again"), only popups can
        // 181: news cards in the food offers are a SettingsList row with accent colour
        // 182: feature wishes tile with accent, both food offers tiles with the side spacing of the food cards
        // 183: feedback labels in the food offers with the side spacing of the food cards
        // 184: experimental screen "API-Abfrage", usage event university_status_checked sent by the app
        //      once per start for logins via university (DFN)
        // 185: common: food feedback reaction 😢 (FoodFeedbackReactionHelper)
        // 186: common: ten more food feedback reactions (FoodFeedbackReactionHelper)
        // 187: store screenshots per tenant (store-screenshots.ts, not part of the bundle)
        // 188: housing loads on the web again (no unstable_batchedUpdates), campus and housing
        //      fetch the canteen's building once a canteen is chosen and hide unknown
        //      distances instead of "NaN m", kiosk demo balance date stored as ISO
        // 189: accessibility (WCAG AA): main landmark, html lang, page titles, tab lists, labels, contrast
        // 190: accessibility for every screen: labelled loading indicators, error text contrast, not-found screen translated
        // 191: useTheme no longer dispatches on every mount, food details header redesigned (image size by window height, loading spinner, expand icon)
        // 192: one header image for food, building and apartment details (square in portrait, banner in landscape)
        // 193: full screen image: close button always top right, bottom sheet modals always fully open
        // 194: closing a bottom sheet: backdrop gone at once, app usable right away, 200 ms close animation
        // 195: swiping a bottom sheet down frees the app at once (backdrop gone when the close starts)
        // 196: news images: uploaded file first, else the remote URL (list, popup, food offers),
        //      square crop around the focal point set in the module, popup loads 1024 px
        // 197: security: map only accepts messages of the app, marker colors and labels escaped,
        //      login no longer logs the user
        // 198: food comments as timeline with date (new comment on top, edit and delete entries)
        // 199: first comment on a food without feedback is saved again (creates the feedback first)
        // 200: new web-only tenant Darmstadt, every tenant can also be served from the central
        //      repository under /rocket-meals/<tenant> (EXPO_PUBLIC_WEB_TENANT_SUBPATH)
        // 201: web login of a tenant under /rocket-meals/<tenant> redirects to its own login page
        // 202: switching the tenant (backend server) on the web jumps to the same page of the
        //      other tenant (/rocket-meals/<tenant>/...), logo fallbacks follow the selected tenant
        // 203: tenants in the backend: a customer config with backendTenantAlias (Darmstadt) only
        //      loads canteens, foods, markings, buildings, apartments, news and forms of its tenant
        //      and shows the tenant's app appearance (name, logo, color)
        // 204: customer config lookup also compares the tenant alias (Darmstadt shares the test server)
        // 205: food offers screen loads the canteens itself when none is selected or loaded yet
        // 206: app settings per tenant (row of the server plus row of the tenant), name, logo and
        //      color of a tenant come from its app settings
        // 207: food offers header shows "Speiseangebot" instead of "undefined" while no canteen is selected
        // 208: canteen cards show the whole canteen name (up to 3 lines) instead of cutting it after 20 characters
        // 209: canteens (with building images) reload when canteens or buildings changed on the server
        // 210: food cards show up to 3 lines of the name (less padding, no cut after 40 characters)
        // 211: less space between the food cards (10 instead of 20)
        // 212: login without consent checkbox (hint text instead), smaller footer links, food cards with equal text height
        // 213: wikis and app feedback per tenant (tenant wiki replaces the one of the server, archived wikis hidden)
        // 214: wikis with replace_variables show {{app_name}}, {{app_description}}, {{organization_name}} from the app settings
        // 215: login screen shows the app name next to the logo
        // 216: login: app name in its own line under logo and language picker (long names wrap)
        // 217: common: tenants.news_parser (types)
        // 218: login: language button shows flag and translate icon, label for screen readers
        // 219: app download banner only with store links from the app settings, tenants do not inherit them
        // 220: login: logo centered with app name below, language in the corner, smaller heading, text centered on web too
        // 221: login buttons "Weiter mit: ...", label uses the full width and stays centered
        // 222: login: slowly moving canteen photo (app_settings.login_background_image), main button for the university login, white provider buttons
        // 223: login: all sign in buttons look the same (none preferred), icon in an outlined box on the left
        // 224: login: buttons like before (icon tile in app colour), photo moves endlessly from right to left
        // 225: login: logo in the row of the language button
        // 226: login: shorter consent hint (AGB) with less line height
        // 227: login: links closer together (line height 18, touch target 24 without padding)
        // 228: common: tenants.housing_parser (types)
        // 229: wiki header title in one line with placeholders, menu wikis without tenant not shown in tenant apps
        // 230: housing: links from wikis (custom_id housing-link...) at the top
        // 231: housing links from wikis removed again, the housing description in app settings is used
        // 232: common-ui: markdown link buttons full width with arrow, links below each other as a list
        // 233: housing cards without rounded image bottom, no empty space for collectibles without an event
        // 234: housing and campus cards with the food offers margins, drawer logo without frame
        // 235: map without a chosen canteen starts at the middle of the buildings
        // 236: campus and housing card images square (1:1) like the food cards, also the placeholder
        // 237: login draws its photo and background under the status bar and home indicator, insets as padding
        // 238: settings show whether push messages reach this device, "Noch keine Reaktion" in the
        //      own food feedback cards, Android push token via google-services.json (GOOGLE_SERVICES_JSON)
        // 239: playbook page FoodFeedbackResponses (own feedback cards and push status row)
        // 240: "Noch keine Reaktion" removed again from the own food feedback cards
        // 241: push status row: bell shows the state, neutral text with a small mark, no red and green
        // 243: push status row is a switch like the other boolean settings
        // 244: Android build 215 with Firebase (google-services.json) for push tokens
        // 245: build 216 without onnxruntime-react-native (unused native module, broke iOS builds)
        // 246: Apple age rating answers for the new questions (dating, shared location, GRAC) in repo-depkit-common
        // 247: experimental screens (giro card, text recognition, markdown, ...) registered in the drawer, unregistered ones bounced back to the food offers
        // 248: collectible event hints are translated place names instead of raw field keys
        // 249: food without image shows the project logo when no placeholder is set (String(null) built a broken image url)
        // 250: collectible events have a tenant, a tenant app only shows the events of its tenant
        // 251: developer switch "Simulate collectible event" in the settings and in the collectible events list
        // 252: food details: collectible at the end no longer cut off (wrapper had height 100%)
        // 253: food details: one collectible per tab, the feedbacks tab holds the general one
        // 254: campus cards: the management button to change the image shows its icon again
        // 255: toasts render above open modals with an opaque, redesigned look
        // 255: AI assistants: connect via own OAuth (ai-connect), consent page and settings list
        // 256: AI assistants consent page: bullet icons aligned with the text
        // 257: screenshots of the AI assistants feature added to docs/images
        // 258: AI assistants may do everything the user can do (texts on consent page and settings)
        // 259: updated screenshots of the AI assistants feature
        // 260: AI assistants use the built-in Directus MCP (address <backend>/mcp)
        // 261: screenshot of the AI assistants screen with the Directus MCP address
        // 262: AI assistants screens removed again, connecting happens only in the backend
        // 263: common: AiConnectHelper login path and CollectionNames.DIRECTUS_SETTINGS
        // 264: common: AiConnectHelper tenant parameter of the MCP address
        // 265: AI connect: consent screen in the app (/public/ai-connect), debug entry, MCP instruction with sign-in
        // 266: common: ServerHelper web app per server, AI connect "Open in the app" on the backend sign-in page
        // 267: AI connect: after the login the app returns to the consent request instead of the start screen,
        //      app schemes from ServerHelper (backend opens the consent in the native app)
        // 268: AI connect: consent screen in the app, open in app and return after login removed again (backend page only)
        // 269: common: cloud_backup texts, common-ui: automatic iCloud backup (CloudKvAutoBackup)
        // 270: AI connect: "MCP anbinden" opens the backend MCP page signed in via a one-time code (app-handoff)
        // 271: AI connect: one MCP screen (account or public, address and one time code to copy, guide folded away), code pasted on the sign in page
        // 273: common-ui: MyMap can remember its last view
        // 274: common-ui: MyMap can remember its last camera
        // 275: collectible event live numbers count up (CountUpBadge), event monitor
        // 276: common-ui: map location and north buttons accept a style and icon size
        // 277: common-ui: markdown keeps paragraph gaps on iOS and Android (render engine defaults)
        // 278: map search: results with a small building image above the map buttons, a single result jumps to the building
        // 279: opening hours next to the day in the food offers
        // 280: select lists: selected option as filled circle with check
        // 281: food search behind a magnifier in the food offers header (developer mode), short canteen name
        // 282: food search: sticky search field on web, translated switch value
        // 283: AI badge on food cards top left above the markings
        // 284: food search "Beginnt mit" / "Enthält", tabs scroll sideways. Day box with date and hours as big as the visits box
        // 285: food search chips not bold, match mode in its own row (ChipTabs). Smaller day and visits boxes on narrow phones
        // 286: food search without side padding (cards as wide as in the food offers list), tighter chips
        // 287: day header: visits box moves into a second line instead of cutting off the day on narrow phones
        // 288: playbook DayHeaderDesigns with variants for the day and visits boxes in one line
        // 289: day box design C on phones narrower than 430 pt: short weekday, no clock icon, 14 pt, less padding
        // 290: collectible item in the price group modal, price group opens again from the food offers options
        // 291: food offers: five or more days without offers in a row are skipped, a short text names the next day with offers
        // 292: food offers: the whole run of days without offers counts, also the days before the first shown day
        // 293: food offers: scrolling up reveals previous week and start date, a further pull reloads
        // 294: common/common-ui: sync over Google Drive for Geonexia and Punktlandung, not used here
        // 295: common/common-ui: automatic iCloud backup removed, not used here
        return 295;
}

export function getVersionInternalForAppsettingsScreen() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + getVersionPatch();
}

export function getVersion() {
	return getMajorVersion() + '.' + getBuildNumber() + '.' + 0;
}

export function getIosBuildNumber() {
	return getBuildNumber().toString();
}

export function getAppIconInsideExpoLocalSaved(): ImageSourcePropType {
	const customerConfig: CustomerConfig = getCustomerConfig();
	return customerConfig.images.icon_logo_source_get_for_react_native();
}

export function getCompanyLogoLocalSaved(): ImageSourcePropType {
	const customerConfig: CustomerConfig = getCustomerConfig();
	return customerConfig.images.company_logo_source_get_for_react_native();
}

export const devConfig: CustomerConfig = {
	projectName: 'Rocket Meals',
	projectSlug: 'rocket-meals-dev',
	easUpdateId: '36f72583-5997-4602-8609-05f39444f2e7',
	easProjectId: '36f72583-5997-4602-8609-05f39444f2e7',
	appScheme: 'app-rocket-meals',
	bundleIdIos: 'de.baumgartner-software.rocket-meals-demo',
	bundleIdAndroid: 'com.baumgartnersoftware.rocketmealsdev',
	baseUrl: '/rocket-meals',
	server_url: ServerHelper.TEST_SERVER_CONFIG.server_url,
	appleAppId: '6483930801',
	// The demo app is only for testing - builds are uploaded but never submitted to App Review.
	iosAppStoreReviewSubmitEnabled: false,
	images: {
		company_logo_source_path: 'assets/images/customers/rocket-meals/company.png',
		company_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/rocket-meals/company.png')},
		icon_logo_source_path: 'assets/images/customers/rocket-meals/icon.png',
		icon_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/swosy/icon.png')},
	},
};

export const swosyConfig: CustomerConfig = {
	projectName: 'SWOSY 2.0',
	projectSlug: 'rocket-meals-swosy',
	easUpdateId: '4147159f-d7b5-4db5-b6eb-f9988519950c',
	easProjectId: '4147159f-d7b5-4db5-b6eb-f9988519950c',
	appScheme: 'app-rocket-meals-swosy',
	bundleIdIos: 'de.baumgartner-software.swosy',
	bundleIdAndroid: 'de.baumgartnersoftware.swosy',
	baseUrl: '/swosy',
	server_url: ServerHelper.SWOSY_SERVER_CONFIG.server_url,
	appleAppId: '6667117575',
	iosAppStoreReviewSubmitEnabled: true,
	images: {
		company_logo_source_path: 'assets/images/customers/swosy/company.png',
		company_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/swosy/company.png')},
		icon_logo_source_path: 'assets/images/customers/swosy/icon.png',
		icon_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/swosy/icon.png')},
	}
};

export const studiFutterConfig: CustomerConfig = {
        projectName: 'Studi|Futter',
        projectSlug: 'rocket-meals-studi-futter',
	easUpdateId: '461671f9-774f-4bc4-80a8-5601313539b0',
	easProjectId: '461671f9-774f-4bc4-80a8-5601313539b0',
	appScheme: 'app-rocket-meals-studi-futter',
	bundleIdIos: 'de.stwh.app',
	bundleIdAndroid: 'de.baumgartnersoftware.studifutter',
	baseUrl: '/studi-futter',
	server_url: ServerHelper.STUDI_FUTTER_SERVER_CONFIG.server_url,
	appleAppId: '1548108390',
	iosAppStoreReviewSubmitEnabled: true,
	images: {
		company_logo_source_path: 'assets/images/customers/studi-futter/company.png',
		company_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/studi-futter/company.png')},
		icon_logo_source_path: 'assets/images/customers/studi-futter/icon.png',
		icon_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/studi-futter/icon.png')},
        },
    foodoffers_show_separated_markings_breakdown: true
};

// Web base path of the central repository rocket-meals/rocket-meals on GitHub Pages
// (https://rocket-meals.de/rocket-meals). Tenants can be served below it, e.g.
// https://rocket-meals.de/rocket-meals/swosy/foodoffers, in addition to their own fork.
export const CENTRAL_REPOSITORY_WEB_BASE_URL = '/rocket-meals';

export function getCentralRepositoryTenantWebBaseUrl(customer: ConfigCustomerEnum): string {
        return `${CENTRAL_REPOSITORY_WEB_BASE_URL}/${customer}`;
}

// Darmstadt has no native app (yet) and no fork repository: it only exists as web app
// of the central repository, so its canonical web path is the tenant sub path.
export const darmstadtConfig: CustomerConfig = {
        projectName: 'Rocket Meals Darmstadt',
        projectSlug: undefined,
        easUpdateId: undefined,
        easProjectId: undefined,
        appScheme: undefined,
        bundleIdIos: undefined,
        bundleIdAndroid: undefined,
        baseUrl: getCentralRepositoryTenantWebBaseUrl(ConfigCustomerEnum.DARMSTADT),
        // Prototype: Darmstadt is a tenant on the test server (tenants.alias = "darmstadt"), the
        // app only shows its canteens and foods. Switch to DARMSTADT_SERVER_CONFIG once Darmstadt
        // has a server of its own.
        server_url: ServerHelper.TEST_SERVER_CONFIG.server_url,
        backendTenantAlias: 'darmstadt',
        iosAppStoreReviewSubmitEnabled: false,
        images: {
                company_logo_source_path: 'assets/images/customers/rocket-meals/company.png',
                company_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/rocket-meals/company.png')},
                icon_logo_source_path: 'assets/images/customers/rocket-meals/icon.png',
                icon_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/rocket-meals/icon.png')},
        },
};

// Tenants that only exist as web app: no store listing, no native build.
export function isWebOnlyCustomerConfig(config: CustomerConfig): boolean {
        return !config.bundleIdIos && !config.bundleIdAndroid;
}

export function getCustomerConfigsDict(): Record<ConfigCustomerEnum, CustomerConfig> {
        return {
                [ConfigCustomerEnum.TEST]: devConfig,
                [ConfigCustomerEnum.SWOSY]: swosyConfig,
                [ConfigCustomerEnum.STUDI_FUTTER]: studiFutterConfig,
                [ConfigCustomerEnum.DARMSTADT]: darmstadtConfig,
        };
}

export function getCustomerEnumForConfig(config: CustomerConfig): ConfigCustomerEnum | null {
        // Several tenants can share one server (e.g. Darmstadt as tenant on the test server), so the
        // server url alone is not unique: the same object first, then server url plus tenant alias.
        const entries = Object.entries(getCustomerConfigsDict());
        const matchingEntry =
                entries.find(([, customerConfig]) => customerConfig === config) ??
                entries.find(([, customerConfig]) =>
                        customerConfig.server_url === config.server_url &&
                        (customerConfig.backendTenantAlias ?? null) === (config.backendTenantAlias ?? null)
                );

        return matchingEntry ? (matchingEntry[0] as ConfigCustomerEnum) : null;
}

export const configMuenster: CustomerConfig = {
        projectName: 'Münster',
        projectSlug: undefined,
	easUpdateId:  undefined,
	easProjectId:  undefined,
	appScheme:  undefined,
	bundleIdIos:  undefined,
	bundleIdAndroid:  undefined,
	baseUrl: '/muenster',
	server_url: ServerHelper.SERVER_CONFIG_MUENSTER.server_url,
	images: {
		company_logo_source_path: 'assets/images/customers/rocket-meals/company.png',
		company_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/rocket-meals/company.png')},
		icon_logo_source_path: 'assets/images/customers/rocket-meals/icon.png',
		icon_logo_source_get_for_react_native: () => {return require('@/assets/images/customers/rocket-meals/icon.png')},
	}
};

export function getCustomerConfigurations(): CustomerConfig[] {
	return [
		devConfig,
		swosyConfig,
		studiFutterConfig,
		darmstadtConfig,
		configMuenster,
	];
}

// EXPO_PUBLIC_CUSTOMER is inlined into the JS bundle by Metro at build time and therefore
// remains available after an OTA update (eas update) in the running app bundle.
// CUSTOMER is only available in the Node context at build time (e.g. app.config.ts, icon generation)
// but not in the app bundle itself. Both variables are needed so that the customer
// is resolved correctly for both native builds and OTA updates.
export function getCustomerEnvVariable(): string | undefined {
	return process.env.EXPO_PUBLIC_CUSTOMER || process.env.CUSTOMER || undefined;
}

export function getCustomerConfig(): CustomerConfig {
	const customer = getCustomerEnvVariable();
	return getCustomerConfigsDict()[customer as ConfigCustomerEnum] || devConfig;
}

// Set EXPO_PUBLIC_WEB_TENANT_SUBPATH=true to build the web app of the selected customer for
// the central repository: it is then served under /rocket-meals/<customer> (e.g.
// /rocket-meals/swosy) instead of the customer's own base path (/swosy, used by its fork).
// Without the variable nothing changes, so the fork repositories keep their base path.
export function isWebTenantSubpathBuild(): boolean {
	return process.env.EXPO_PUBLIC_WEB_TENANT_SUBPATH === 'true';
}

export function getWebBaseUrl(): string {
	const customerConfig: CustomerConfig = getCustomerConfig();
	const customer = getCustomerEnumForConfig(customerConfig);
	const baseUrl = isWebTenantSubpathBuild() && customer ? getCentralRepositoryTenantWebBaseUrl(customer) : customerConfig.baseUrl;
	return baseUrl + (process.env.EXPO_PUBLIC_BASE_URL_SUFFIX || '');
}

// Web path of a tenant in the central repository: /rocket-meals for the test tenant (the
// root app), /rocket-meals/<tenant> for every other one.
function getCentralRepositoryWebBaseUrlForCustomer(customer: ConfigCustomerEnum): string {
	return customer === ConfigCustomerEnum.TEST ? CENTRAL_REPOSITORY_WEB_BASE_URL : getCentralRepositoryTenantWebBaseUrl(customer);
}

// Where the web app should go when the user switches to another tenant, e.g. from
// /rocket-meals/swosy/foodoffers to /rocket-meals/darmstadt/foodoffers. Returns null when
// the switch stays inside this app (store variable only): on native, in PR previews
// (/rocket-meals/pr-123) and in fork builds (/swosy), which have no other tenants next to them.
export function getTenantSwitchWebUrl(target: ConfigCustomerEnum, currentPathname: string): string | null {
	if (process.env.EXPO_PUBLIC_BASE_URL_SUFFIX) {
		return null;
	}
	const currentBaseUrl = getWebBaseUrl();
	const isCentralRepositoryBuild = currentBaseUrl === CENTRAL_REPOSITORY_WEB_BASE_URL || currentBaseUrl.startsWith(CENTRAL_REPOSITORY_WEB_BASE_URL + '/');
	if (!isCentralRepositoryBuild || !currentPathname.startsWith(currentBaseUrl)) {
		return null;
	}
	const targetBaseUrl = getCentralRepositoryWebBaseUrlForCustomer(target);
	if (targetBaseUrl === currentBaseUrl) {
		return null;
	}
	const pathInsideApp = currentPathname.slice(currentBaseUrl.length);
	return targetBaseUrl + (pathInsideApp.startsWith('/') ? pathInsideApp : '/' + pathInsideApp);
}

export function getGeneratedAssetsPath(): string {
	const customer = getCustomerEnvVariable() || ConfigCustomerEnum.TEST;
	return `./assets/generated/${customer}`;
}

// Apple privacy manifest of THIS app (required for App Review). Rocket Meals
// talks to a canteen backend, so location, messages, photos, other user content
// and the account email leave the device.
const ROCKET_MEALS_PRIVACY = {
	collectedDataTypes: [
		PrivacyCollectedData.PreciseLocation,
		PrivacyCollectedData.EmailsOrTextMessages,
		PrivacyCollectedData.PhotosOrVideos,
		PrivacyCollectedData.OtherUserContent,
		PrivacyCollectedData.EmailAddress,
	],
	// Required-reason APIs of the React Native/Expo runtime itself.
	accessedApiTypes: [
		PrivacyAccessedApi.UserDefaults,
		PrivacyAccessedApi.SystemBootTime,
		PrivacyAccessedApi.DiskSpace,
		PrivacyAccessedApi.FileTimestamp,
	],
};

export function getFinalConfig(config?: any, licenses?: unknown[]) {
	const customerConfig: CustomerConfig = getCustomerConfig();
	const generatedPath = getGeneratedAssetsPath();
	return {
		expo: {
			name: customerConfig.projectName,
			slug: customerConfig.projectSlug,
			version: getVersion(),
			orientation: 'default',
			icon: `${generatedPath}/icon.png`,
			notification: {
				icon: `${generatedPath}/notification-icon.png`,
			},
			updates: getUpdatesConfig(customerConfig.easUpdateId),
			scheme: customerConfig.appScheme,
			userInterfaceStyle: 'automatic',
			splash: {
				image: `${generatedPath}/splash.png`,
				resizeMode: 'contain',
				backgroundColor: '#ffffff',
			},
			assetBundlePatterns: ['**/*'],
			ios: {
				supportsTablet: true,
				bundleIdentifier: customerConfig.bundleIdIos,
				buildNumber: getIosBuildNumber(),
				...(customerConfig.appleAppId ? { appId: customerConfig.appleAppId } : {}),
				infoPlist: {
					NSPhotoLibraryUsageDescription: 'We need access to your photo library to select files',
					NSDocumentDirectoryUsageDescription: 'We need access to your document directory to select files',
				},
				config: {
					usesNonExemptEncryption: false,
				},
				entitlements: {
					'com.apple.developer.applesignin': ['Default'],
				},
				privacyManifests: getPrivacyManifests(ROCKET_MEALS_PRIVACY),
			},
			android: {
				adaptiveIcon: {
					foregroundImage: `${generatedPath}/adaptive-icon.png`,
					backgroundColor: '#ffffff',
				},
				package: customerConfig.bundleIdAndroid,
				blockedPermissions: ['android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO'],
				versionCode: getBuildNumber(),
				// Firebase config, needed for push tokens on Android (FCM). Set per EAS project as file
				// environment variable GOOGLE_SERVICES_JSON. Without it Android devices get no push token.
				...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
			},
			web: getWebConfig(`${generatedPath}/favicon.png`),
			plugins: [
				'expo-router',
				'expo-secure-store',
				'expo-location',
				'expo-notifications',
				'expo-web-browser',
				['expo-document-picker', { iCloudContainerEnvironment: 'Production' }],
				[
					'expo-camera',
					{
						cameraPermission: 'This app needs camera access to scan QR codes for adding friends.',
						recordAudioAndroid: false,
					},
				],
				getExpoSplashScreenPlugin({ image: `${generatedPath}/splash-icon.png`, backgroundColor: '#ffffff' }),
				[
					'react-native-nfc-manager',
					{
						nfcPermission: 'The app accesses NFC read your Card balance.',
						includeNdefEntitlement: false,
					},
				],
				getExpoUpdatesPlugin(),
				getMealPhotoImagePickerPlugin(),
				getExpoBuildPropertiesPlugin(),
				'expo-localization',
				'expo-asset',
				'expo-font',
			],
			experiments: {
				typedRoutes: true,
				baseUrl: getWebBaseUrl(),
			},
			extra: {
				router: {
					origin: false,
				},
				eas: {
					projectId: customerConfig.easProjectId,
				},
				licenses: licenses ?? [],
			},
			owner: EXPO_OWNER,
			runtimeVersion: getRuntimeVersion(),
		},
	};
}
