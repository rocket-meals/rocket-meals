import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { shallowEqual } from 'react-redux';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BusinessHoursDayHelper, BusinessHoursOfDay, BusinessHoursRowLike, DatabaseTypes } from 'repo-depkit-common';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import useSelectedCanteen from '@/hooks/useSelectedCanteen';
import useMyScrollviewModalBusinessHours from '@/hooks/useMyScrollviewModalBusinessHours';
import { TranslationKeys } from '@/locales/keys';
import { useDayHeaderSize } from '@/hooks/useDayHeaderSize';

type IdOrItem = string | number | { id?: string | number | null } | null | undefined;

const toId = (value: IdOrItem): string | null => {
	if (value === null || value === undefined) {
		return null;
	}
	if (typeof value === 'object') {
		return value.id === null || value.id === undefined ? null : String(value.id);
	}
	return String(value);
};

/**
 * The business hours rows of the building of the selected canteen. The building links its rows
 * over the junction `buildings_businesshours`, the rows themselves are loaded once for all buildings.
 */
export const useBusinessHoursRowsOfSelectedCanteen = (): BusinessHoursRowLike[] => {
	const selectedCanteen = useSelectedCanteen();
	const { buildingsDict, businessHours } = useAppSelector(
		state => ({
			buildingsDict: state.canteenReducer.buildingsDict as Record<string, DatabaseTypes.Buildings>,
			businessHours: state.canteenReducer.businessHours as DatabaseTypes.Businesshours[],
		}),
		shallowEqual
	);

	return useMemo(() => {
		const canteenBuilding = selectedCanteen?.building as IdOrItem | DatabaseTypes.Buildings;
		const buildingId = toId(canteenBuilding as IdOrItem);
		const building = (buildingId ? buildingsDict?.[buildingId] : null) ?? (typeof canteenBuilding === 'object' ? (canteenBuilding as DatabaseTypes.Buildings) : null);
		const junctionRows = (building?.businesshours ?? []) as (DatabaseTypes.BuildingsBusinesshours | string | number)[];
		const rowIds = new Set(junctionRows.map(entry => (typeof entry === 'object' ? toId(entry.businesshours_id as IdOrItem) : null)).filter((id): id is string => !!id));
		if (rowIds.size === 0) {
			return [];
		}
		return (businessHours ?? []).filter(row => rowIds.has(String(row.id)));
	}, [selectedCanteen, buildingsDict, businessHours]);
};

interface BusinessHoursDayChipViewProps {
	hours: BusinessHoursOfDay;
	/** The day ("Heute", "Mo., 05.01."), shown in the same box in front of the hours. */
	label?: string;
	onPress?: () => void;
}

/**
 * The box of the day in the food offers: the day and, when open, its hours, as big as the canteen
 * visits box on the right (also used by the playbook with sample data). Without a label and with
 * hours `none`: nothing.
 */
export const BusinessHoursDayChipView: React.FC<BusinessHoursDayChipViewProps> = ({ hours, label, onPress }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const { fontSize, iconSize } = useDayHeaderSize();
	const hasHours = hours.kind !== 'none';
	if (!hasHours && !label) {
		return null;
	}
	const hoursText = hours.kind === 'time' ? `${hours.range.start}-${hours.range.end}` : translate(TranslationKeys.businesshours);
	const hoursLabel = hours.kind === 'time' ? `${translate(TranslationKeys.businesshours)}: ${hoursText}` : hoursText;
	const accessibilityLabel = [label, hasHours ? hoursLabel : null].filter(Boolean).join(', ');
	return (
		<TouchableOpacity
			style={[chipStyles.chip, { backgroundColor: theme.screen.iconBg }]}
			onPress={onPress}
			disabled={!onPress || !hasHours}
			activeOpacity={0.7}
			accessibilityRole={hasHours && onPress ? 'button' : 'text'}
			accessibilityLabel={accessibilityLabel}
		>
			{label ? (
				<Text style={[chipStyles.part, { color: theme.screen.text, fontSize }]} numberOfLines={1}>
					{label}
				</Text>
			) : null}
			{label && hasHours ? <View style={[chipStyles.separator, { backgroundColor: theme.screen.text }]} /> : null}
			{hasHours ? (
				<View style={[chipStyles.part, chipStyles.hours]}>
					<MaterialCommunityIcons name="clock-outline" size={iconSize} color={theme.screen.text} />
					<Text style={[{ color: theme.screen.text, fontSize }]} numberOfLines={1}>
						{hoursText}
					</Text>
				</View>
			) : null}
		</TouchableOpacity>
	);
};

/**
 * Box of the day in the food offers list: the day and, when open, the hours. One group of hours
 * open that day: its current or next time. Several groups (e.g. opening hours and food serving,
 * lecture period or not): "Öffnungszeiten". Closed or `showHours` off: only the day. Tapping the
 * hours opens the business hours modal.
 */
const BusinessHoursDayChip: React.FC<{ date: string; label?: string; showHours?: boolean }> = ({ date, label, showHours = true }) => {
	const { openBusinessHoursModal } = useMyScrollviewModalBusinessHours();
	const rows = useBusinessHoursRowsOfSelectedCanteen();
	const hours = useMemo<BusinessHoursOfDay>(
		() => (showHours ? BusinessHoursDayHelper.getHoursOfDay({ date, rows, now: new Date() }) : { kind: 'none' }),
		[date, rows, showHours]
	);
	return <BusinessHoursDayChipView hours={hours} label={label} onPress={openBusinessHoursModal} />;
};

// Same height as the canteen visits box (CanteenVisitsDateRow): same text and icon size (useDayHeaderSize), 6 pt padding
const chipStyles = StyleSheet.create({
	chip: {
		flexDirection: 'row',
		alignItems: 'stretch',
		borderRadius: 8,
		overflow: 'hidden',
		flexShrink: 1,
	},
	part: {
		paddingHorizontal: 10,
		paddingVertical: 6,
	},
	hours: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		flexShrink: 1,
	},
	separator: {
		width: 1,
		alignSelf: 'stretch',
		opacity: 0.2,
	},
});

export default BusinessHoursDayChip;
