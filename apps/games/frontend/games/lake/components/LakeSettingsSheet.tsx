import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SettingsList, SettingsListBoolean, SettingsListGroupTitle, SettingsListSelectOptionSingle, horizontalScreenPadding, useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../../../hooks/useTranslation';
import { GamesTranslationKeys } from '../../../locales/keys';
import { LAKE_ACTIVITY_OPTIONS, LAKE_LIGHT_OPTIONS, LAKE_QUALITY_OPTIONS, LAKE_WIND_OPTIONS, withShoreRide, type LakeOption, type LakeSettingsValue } from '../LakeSettings';

export type LakeSettingsSheetProps = {
	initial: LakeSettingsValue;
	color: string;
	onChange: (settings: LakeSettingsValue) => void;
	onRestart: () => void;
	onShowMap: () => void;
};

function getGroupPosition(index: number, count: number): 'top' | 'middle' | 'bottom' | 'single' {
	if (count === 1) return 'single';
	if (index === 0) return 'top';
	if (index === count - 1) return 'bottom';
	return 'middle';
}

/**
 * Content of the settings modal. It keeps its own copy of the settings, because the modal shows
 * a snapshot of this element and would otherwise not see the selection change.
 */
export default function LakeSettingsSheet({ initial, color, onChange, onRestart, onShowMap }: LakeSettingsSheetProps) {
	const { translate } = useTranslation();
	const { theme } = useTheme();
	const [settings, setSettings] = useState(initial);

	const apply = (next: LakeSettingsValue) => {
		setSettings(next);
		onChange(next);
	};
	const update = (patch: Partial<LakeSettingsValue>) => apply({ ...settings, ...patch });

	const renderGroup = <T extends string>(options: readonly LakeOption<T>[], selected: T, select: (value: T) => void) =>
		options.map((option, index) => (
			<SettingsListSelectOptionSingle
				key={option.value}
				nativeID={`lake-option-${option.value}`}
				label={translate(option.labelKey)}
				leftIcon={<Ionicons name={option.icon} size={22} color="#ffffff" />}
				iconBgColor={color}
				isSelected={option.value === selected}
				onPress={() => select(option.value)}
				groupPosition={getGroupPosition(index, options.length)}
				showSeparator={index < options.length - 1}
			/>
		));

	return (
		<View>
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_activity)} />
			{renderGroup(LAKE_ACTIVITY_OPTIONS, settings.activity, (activity) => update({ activity }))}
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_ride)} />
			<SettingsListBoolean
				label={translate(GamesTranslationKeys.lake_shore_ride)}
				leftIcon={<Ionicons name="navigate-outline" size={22} color="#ffffff" />}
				iconBgColor={color}
				isEnabled={settings.shoreRide}
				onToggle={() => apply(withShoreRide(settings, !settings.shoreRide))}
				valueActive={translate(GamesTranslationKeys.active)}
				valueInactive={translate(GamesTranslationKeys.inactive)}
				groupPosition="top"
				showSeparator
				nativeID="lake-shore-ride"
			/>
			<SettingsList
				label={translate(GamesTranslationKeys.lake_show_map)}
				leftIcon={<Ionicons name="map-outline" size={22} color="#ffffff" />}
				iconBgColor={color}
				groupPosition="bottom"
				showSeparator={false}
				handleFunction={onShowMap}
				nativeID="lake-show-map"
			/>
			<Text style={[styles.hint, { color: theme.screen.placeholder }]}>{translate(GamesTranslationKeys.lake_shore_ride_hint)}</Text>
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_time_of_day)} />
			{renderGroup(LAKE_LIGHT_OPTIONS, settings.light, (light) => update({ light }))}
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_wind)} />
			{renderGroup(LAKE_WIND_OPTIONS, settings.wind, (wind) => update({ wind }))}
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_graphics)} />
			{renderGroup(LAKE_QUALITY_OPTIONS, settings.quality, (quality) => update({ quality }))}
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_activity_actions)} />
			<SettingsList
				label={translate(GamesTranslationKeys.lake_restart)}
				leftIcon={<Ionicons name="refresh" size={22} color="#ffffff" />}
				iconBgColor={color}
				groupPosition="single"
				showSeparator={false}
				handleFunction={onRestart}
				nativeID="lake-restart"
			/>
			<Text style={[styles.credits, { color: theme.screen.placeholder }]}>{translate(GamesTranslationKeys.lake_credits)}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	hint: {
		fontSize: 12,
		lineHeight: 17,
		paddingHorizontal: horizontalScreenPadding,
		paddingTop: 8,
	},
	credits: {
		fontSize: 12,
		lineHeight: 17,
		paddingHorizontal: horizontalScreenPadding,
		paddingTop: 18,
		paddingBottom: 8,
	},
});
