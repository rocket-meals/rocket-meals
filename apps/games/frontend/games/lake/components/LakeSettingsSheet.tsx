import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SettingsListGroupTitle, SettingsListSelectOptionSingle } from 'repo-depkit-common-ui';
import { useTranslation } from '../../../hooks/useTranslation';
import { GamesTranslationKeys } from '../../../locales/keys';
import { LAKE_TIME_OPTIONS, LAKE_VEHICLE_OPTIONS, LAKE_WAVE_OPTIONS, type LakeOption, type LakeSettingsValue } from '../LakeSettings';

export type LakeSettingsSheetProps = {
	initial: LakeSettingsValue;
	color: string;
	onChange: (settings: LakeSettingsValue) => void;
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
export default function LakeSettingsSheet({ initial, color, onChange }: LakeSettingsSheetProps) {
	const { translate } = useTranslation();
	const [settings, setSettings] = useState(initial);

	const update = (patch: Partial<LakeSettingsValue>) => {
		const next = { ...settings, ...patch };
		setSettings(next);
		onChange(next);
	};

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
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_time_of_day)} />
			{renderGroup(LAKE_TIME_OPTIONS, settings.timeOfDay, (timeOfDay) => update({ timeOfDay }))}
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_vehicle)} />
			{renderGroup(LAKE_VEHICLE_OPTIONS, settings.vehicle, (vehicle) => update({ vehicle }))}
			<SettingsListGroupTitle title={translate(GamesTranslationKeys.lake_settings_waves)} />
			{renderGroup(LAKE_WAVE_OPTIONS, settings.waves, (waves) => update({ waves }))}
		</View>
	);
}
