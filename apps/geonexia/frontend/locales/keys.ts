/**
 * keys.ts – every translation key the Geonexia app uses.
 *
 * The generic vocabulary (Save, Cancel, Error, ...) comes from {@link CommonTranslationKeys}
 * in `repo-depkit-common` and is spread in below. Only Geonexia-specific keys belong here.
 *
 * The texts live in `translations.json` (app specific) and in the shared `commonTranslations`
 * catalogue; `translationResources.ts` merges the two. `__tests__/translations.test.ts`
 * fails when a key here has no text in every supported language.
 */

import { CommonTranslationKeys } from 'repo-depkit-common';

export const GeonexiaTranslationKeys = {
	...CommonTranslationKeys,

	// UI – General
	back: 'back',
	discard: 'discard',
	keep_editing: 'keep_editing',

	// App shell: startup, loading, error and empty states, navigation
	app_tagline: 'app_tagline',
	update_checking: 'update_checking',
	update_downloading: 'update_downloading',
	update_skip: 'update_skip',
	map_preparing: 'map_preparing',
	error_title: 'error_title',
	error_description: 'error_description',
	error_details: 'error_details',
	error_copy: 'error_copy',
	error_copied: 'error_copied',
	error_retry: 'error_retry',
	empty_activities_title: 'empty_activities_title',
	empty_activities_description: 'empty_activities_description',
	empty_routes_title: 'empty_routes_title',
	empty_routes_description: 'empty_routes_description',
	empty_statistics_title: 'empty_statistics_title',
	nav_record: 'nav_record',
	nav_activity: 'nav_activity',
	nav_routes: 'nav_routes',
	nav_route: 'nav_route',
	nav_statistics: 'nav_statistics',
	nav_achievements: 'nav_achievements',
	nav_challenges: 'nav_challenges',
	nav_feature_wishes: 'nav_feature_wishes',
	nav_imprint: 'nav_imprint',
	nav_privacy_policy: 'nav_privacy_policy',
	nav_loading_screens: 'nav_loading_screens',

	// Route detail screen
	route_rename: 'route_rename',
	route_name: 'route_name',
	route_info: 'route_info',
	name_adjust: 'name_adjust',
	activities: 'activities',
	no_activities: 'no_activities',
	name_suggestions: 'name_suggestions',
	no_suggestions: 'no_suggestions',
	loading_suggestions: 'loading_suggestions',
	route_name_save_error: 'route_name_save_error',
	route_not_found: 'route_not_found',
	loading_map_features: 'loading_map_features',
	loading_enclosed_features: 'loading_enclosed_features',
	hex_tiles: 'hex_tiles',
	no_features: 'no_features',
	aggregated_features: 'aggregated_features',
	aggregated_features_enclosed: 'aggregated_features_enclosed',
	route_delete: 'route_delete',
	route_delete_confirm_title: 'route_delete_confirm_title',
	route_delete_confirm_message: 'route_delete_confirm_message',
	discard_changes_title: 'discard_changes_title',
	discard_changes_message: 'discard_changes_message',
	edit_hint_select_anchor: 'edit_hint_select_anchor',
	edit_hint_tap_neighbor: 'edit_hint_tap_neighbor',
	created_at: 'created_at',
	tiles: 'tiles',
	enclosed_tiles: 'enclosed_tiles',
	sport_type: 'sport_type',

	// Map feature – Layer IDs
	layer_aerodrome_label: 'layer_aerodrome_label',
	layer_aeroway: 'layer_aeroway',
	layer_boundary: 'layer_boundary',
	layer_building: 'layer_building',
	layer_housenumber: 'layer_housenumber',
	layer_landcover: 'layer_landcover',
	layer_landuse: 'layer_landuse',
	layer_mountain_peak: 'layer_mountain_peak',
	layer_park: 'layer_park',
	layer_place: 'layer_place',
	layer_poi: 'layer_poi',
	layer_transportation: 'layer_transportation',
	layer_transportation_name: 'layer_transportation_name',
	layer_water: 'layer_water',
	layer_water_name: 'layer_water_name',
	layer_waterway: 'layer_waterway',

	// Map feature – Classes (Landcover)
	class_farmland: 'class_farmland',
	class_grass: 'class_grass',
	class_ice: 'class_ice',
	class_rock: 'class_rock',
	class_sand: 'class_sand',
	class_wetland: 'class_wetland',
	class_wood: 'class_wood',

	// Map feature – Classes (Landuse)
	class_bus_station: 'class_bus_station',
	class_cemetery: 'class_cemetery',
	class_commercial: 'class_commercial',
	class_dam: 'class_dam',
	class_garages: 'class_garages',
	class_hospital: 'class_hospital',
	class_industrial: 'class_industrial',
	class_military: 'class_military',
	class_pitch: 'class_pitch',
	class_playground: 'class_playground',
	class_quarry: 'class_quarry',
	class_railway: 'class_railway',
	class_residential: 'class_residential',
	class_retail: 'class_retail',
	class_school: 'class_school',
	class_stadium: 'class_stadium',
	class_theme_park: 'class_theme_park',
	class_university: 'class_university',
	class_zoo: 'class_zoo',

	// Map feature – Classes (Transportation)
	class_busway: 'class_busway',
	class_cycleway: 'class_cycleway',
	class_ferry: 'class_ferry',
	class_minor: 'class_minor',
	class_motorway: 'class_motorway',
	class_path: 'class_path',
	class_primary: 'class_primary',
	class_raceway: 'class_raceway',
	class_rail: 'class_rail',
	class_secondary: 'class_secondary',
	class_service: 'class_service',
	class_tertiary: 'class_tertiary',
	class_track: 'class_track',
	class_transit: 'class_transit',
	class_trunk: 'class_trunk',

	// Map feature – Classes (Water)
	class_dock: 'class_dock',
	class_lake: 'class_lake',
	class_ocean: 'class_ocean',
	class_pond: 'class_pond',
	class_river: 'class_river',
	class_swimming_pool: 'class_swimming_pool',

	// Map feature – Classes (Waterway)
	class_canal: 'class_canal',
	class_ditch: 'class_ditch',
	class_drain: 'class_drain',
	class_stream: 'class_stream',

	// Map feature – Classes (Park)
	class_forest: 'class_forest',
	class_national_park: 'class_national_park',
	class_nature_reserve: 'class_nature_reserve',
	class_protected_area: 'class_protected_area',

	// Map feature – Classes (Place)
	class_city: 'class_city',
	class_country: 'class_country',
	class_county: 'class_county',
	class_district: 'class_district',
	class_hamlet: 'class_hamlet',
	class_island: 'class_island',
	class_isolated_dwelling: 'class_isolated_dwelling',
	class_municipality: 'class_municipality',
	class_neighbourhood: 'class_neighbourhood',
	class_province: 'class_province',
	class_quarter: 'class_quarter',
	class_region: 'class_region',
	class_state: 'class_state',
	class_suburb: 'class_suburb',
	class_town: 'class_town',
	class_village: 'class_village',

	// Map feature – Classes (Aeroway)
	class_aerodrome: 'class_aerodrome',
	class_apron: 'class_apron',
	class_gate: 'class_gate',
	class_helipad: 'class_helipad',
	class_heliport: 'class_heliport',
	class_runway: 'class_runway',
	class_taxiway: 'class_taxiway',

	// Map feature – Classes (Boundary)
	class_aboriginal_lands: 'class_aboriginal_lands',
	class_administrative: 'class_administrative',

	// Map feature – Subclasses (Landcover)
	subclass_allotments: 'subclass_allotments',
	subclass_bog: 'subclass_bog',
	subclass_fen: 'subclass_fen',
	subclass_field: 'subclass_field',
	subclass_glacier: 'subclass_glacier',
	subclass_heath: 'subclass_heath',
	subclass_marsh: 'subclass_marsh',
	subclass_meadow: 'subclass_meadow',
	subclass_orchard: 'subclass_orchard',
	subclass_reedbed: 'subclass_reedbed',
	subclass_scrub: 'subclass_scrub',
	subclass_swamp: 'subclass_swamp',
	subclass_vineyard: 'subclass_vineyard',
} as const;

export type GeonexiaTranslationKeys = (typeof GeonexiaTranslationKeys)[keyof typeof GeonexiaTranslationKeys];

/** Every key the app declares, shared ones included – used by the translation validation test. */
export const ALL_GEONEXIA_TRANSLATION_KEYS: readonly GeonexiaTranslationKeys[] =
	Object.values(GeonexiaTranslationKeys);
