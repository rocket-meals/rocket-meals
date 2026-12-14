import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SettingsList, SettingsListBoolean, SettingsListGroupTitle, SettingsListSelectOption, SettingsListSelectOptionItem, horizontalScreenPadding, useTheme } from 'repo-depkit-common-ui';
import { useDispatch, useSelector } from 'react-redux';

import { updateDisplaySettings, DISPLAY_SETTINGS_DEFAULTS } from '../store/displaySettingsSlice';
import type { RouteSmoothingLevel } from '../helpers/RouteSmootherHelper';
import type { RoadMatchJunctionMode } from '../helpers/RoadMatchHelper';
import type { AppDispatch, RootState } from '../store/store';
import { translateText, useTranslation } from '../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../locales/keys';

const MAP_COLOR = '#0891b2';
const RESET_COLOR = '#6b7280';
const ROAD_MATCH_COLOR = '#eab308';

const ROUTE_SMOOTHING_OPTIONS: SettingsListSelectOptionItem<RouteSmoothingLevel>[] = [
	{ id: 'off', label: translateText(GeonexiaTranslationKeys.smoothing_off), icon: <MaterialIcons name="block" size={22} color="#ffffff" /> },
	{ id: 'light', label: translateText(GeonexiaTranslationKeys.smoothing_light), icon: <MaterialIcons name="blur-on" size={22} color="#ffffff" /> },
	{ id: 'strong', label: translateText(GeonexiaTranslationKeys.smoothing_strong), icon: <MaterialIcons name="blur-circular" size={22} color="#ffffff" /> },
];

const ROAD_MATCH_JUNCTION_OPTIONS: SettingsListSelectOptionItem<RoadMatchJunctionMode>[] = [
	{ id: 'direct', label: translateText(GeonexiaTranslationKeys.junction_direct), icon: <MaterialIcons name="trending-flat" size={22} color="#ffffff" /> },
	{ id: 'network', label: translateText(GeonexiaTranslationKeys.junction_network), icon: <MaterialIcons name="hub" size={22} color="#ffffff" /> },
];

export default function AdvancedSettingsContent() {
	const { theme } = useTheme();
	const dispatch = useDispatch<AppDispatch>();
	const routeSmoothingLevel = useSelector((state: RootState) => state.displaySettings.routeSmoothingLevel);
	const showGpsPoints = useSelector((state: RootState) => state.displaySettings.showGpsPoints);
	const smoothMapLines = useSelector((state: RootState) => state.displaySettings.smoothMapLines);
	const { translate } = useTranslation();
	const showRoadMatch = useSelector((state: RootState) => state.displaySettings.showRoadMatch);
	const roadMatchJunctionMode = useSelector((state: RootState) => state.displaySettings.roadMatchJunctionMode);

	const handleReset = () => {
		dispatch(updateDisplaySettings({
			routeSmoothingLevel: DISPLAY_SETTINGS_DEFAULTS.routeSmoothingLevel,
			showGpsPoints: DISPLAY_SETTINGS_DEFAULTS.showGpsPoints,
			smoothMapLines: DISPLAY_SETTINGS_DEFAULTS.smoothMapLines,
			showRoadMatch: DISPLAY_SETTINGS_DEFAULTS.showRoadMatch,
			roadMatchJunctionMode: DISPLAY_SETTINGS_DEFAULTS.roadMatchJunctionMode,
		}));
	};

	return (
		<ScrollView>
			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_map_lines_group)} />
			<SettingsListBoolean
				leftIcon={<MaterialIcons name="gesture" size={22} color="#ffffff" />}
				iconBgColor={MAP_COLOR}
				label={translate(GeonexiaTranslationKeys.settings_map_lines_smooth)}
				valueActive={translate(GeonexiaTranslationKeys.settings_map_lines_smooth_on)}
				valueInactive={translate(GeonexiaTranslationKeys.settings_map_lines_smooth_off)}
				isEnabled={smoothMapLines}
				onToggle={() => dispatch(updateDisplaySettings({ smoothMapLines: !smoothMapLines }))}
				groupPosition="single"
			/>
			<Text style={[styles.hint, { color: theme.screen.icon }]}>{translate(GeonexiaTranslationKeys.settings_map_lines_hint)}</Text>

			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.advanced_gps_group)} />
			<SettingsListBoolean
				leftIcon={<MaterialIcons name="location-on" size={22} color="#ffffff" />}
				iconBgColor={MAP_COLOR}
				label={translate(GeonexiaTranslationKeys.advanced_show_gps_points)}
				valueActive={translate(GeonexiaTranslationKeys.settings_on)}
				valueInactive={translate(GeonexiaTranslationKeys.settings_off)}
				isEnabled={showGpsPoints}
				onToggle={() => dispatch(updateDisplaySettings({ showGpsPoints: !showGpsPoints }))}
				groupPosition="single"
			/>

			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.advanced_projection_group)} />
			<SettingsListSelectOption
				options={ROUTE_SMOOTHING_OPTIONS}
				selectedOption={routeSmoothingLevel}
				onSelect={(option) => dispatch(updateDisplaySettings({ routeSmoothingLevel: option.id }))}
				iconBgColor={MAP_COLOR}
			/>

			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.advanced_road_match_group)} />
			<SettingsListBoolean
				leftIcon={<MaterialIcons name="alt-route" size={22} color="#ffffff" />}
				iconBgColor={ROAD_MATCH_COLOR}
				label={translate(GeonexiaTranslationKeys.advanced_road_match)}
				valueActive={translate(GeonexiaTranslationKeys.settings_on)}
				valueInactive={translate(GeonexiaTranslationKeys.settings_off)}
				isEnabled={showRoadMatch}
				onToggle={() => dispatch(updateDisplaySettings({ showRoadMatch: !showRoadMatch }))}
				groupPosition="single"
			/>
			<Text style={[styles.hint, { color: theme.screen.icon }]}>
				{translate(GeonexiaTranslationKeys.advanced_road_match_hint)}
			</Text>

			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.advanced_junction_group)} />
			<SettingsListSelectOption
				options={ROAD_MATCH_JUNCTION_OPTIONS}
				selectedOption={roadMatchJunctionMode}
				onSelect={(option) => dispatch(updateDisplaySettings({ roadMatchJunctionMode: option.id }))}
				iconBgColor={ROAD_MATCH_COLOR}
			/>
			<Text style={[styles.hint, { color: theme.screen.icon }]}>
				{translate(GeonexiaTranslationKeys.advanced_junction_hint)}
			</Text>

			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.advanced_actions_group)} />
			<SettingsList
				leftIcon={<MaterialIcons name="restore" size={22} color="#ffffff" />}
				iconBgColor={RESET_COLOR}
				label={translate(GeonexiaTranslationKeys.advanced_reset)}
				handleFunction={handleReset}
				groupPosition="single"
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	hint: {
		fontSize: 12,
		lineHeight: 17,
		paddingHorizontal: horizontalScreenPadding,
		paddingTop: 6,
		paddingBottom: 4,
	},
});
