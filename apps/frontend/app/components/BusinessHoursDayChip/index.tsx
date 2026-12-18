import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { shallowEqual } from 'react-redux';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BusinessHoursDayHelper, BusinessHoursOfDay, BusinessHoursRowLike, DatabaseTypes } from 'repo-depkit-common';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import useSelectedCanteen from '@/hooks/useSelectedCanteen';
import useMyScrollviewModalBusinessHours from '@/hooks/useMyScrollviewModalBusinessHours';
import { TranslationKeys } from '@/locales/keys';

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

/** Hours of the selected canteen on one day ("YYYY-MM-DD"), `null` when it has none at all. */
export const useBusinessHoursOfDay = (date: string): BusinessHoursOfDay | null => {
	const rows = useBusinessHoursRowsOfSelectedCanteen();
	const { businessHoursGroups, lecturePeriods } = useAppSelector(
		state => ({
			businessHoursGroups: state.canteenReducer.businessHoursGroups,
			lecturePeriods: state.canteenReducer.lecturePeriods,
		}),
		shallowEqual
	);

	return useMemo(() => BusinessHoursDayHelper.getHoursOfDay({ date, rows, groups: businessHoursGroups ?? [], lecturePeriods: lecturePeriods ?? [] }), [date, rows, businessHoursGroups, lecturePeriods]);
};

/** "11:30-14:15", several ranges separated by a comma. */
export const formatBusinessHoursOfDay = (hours: BusinessHoursOfDay, closedText: string): string => {
	if (hours.state === 'closed') {
		return closedText;
	}
	return hours.ranges.map(range => `${range.start}-${range.end}`).join(', ');
};

/** The chip itself, for given hours (also used by the playbook with sample data). */
export const BusinessHoursDayChipView: React.FC<{ hours: BusinessHoursOfDay; onPress?: () => void }> = ({ hours, onPress }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const text = formatBusinessHoursOfDay(hours, translate(TranslationKeys.closed_hours));
	return (
		<TouchableOpacity
			style={[chipStyles.chip, { backgroundColor: theme.screen.iconBg }]}
			onPress={onPress}
			disabled={!onPress}
			activeOpacity={0.7}
			accessibilityRole="button"
			accessibilityLabel={`${translate(TranslationKeys.businesshours)}: ${text}`}
		>
			<MaterialCommunityIcons name="clock-outline" size={16} color={theme.screen.text} />
			<Text style={[chipStyles.text, { color: theme.screen.text }]} numberOfLines={1}>
				{text}
			</Text>
		</TouchableOpacity>
	);
};

/**
 * Small chip next to the day in the food offers list: clock icon and the hours of the selected
 * canteen on that day (e.g. the food serving times). Tapping it opens the business hours modal.
 */
const BusinessHoursDayChip: React.FC<{ date: string }> = ({ date }) => {
	const { openBusinessHoursModal } = useMyScrollviewModalBusinessHours();
	const hours = useBusinessHoursOfDay(date);
	if (!hours) {
		return null;
	}
	return <BusinessHoursDayChipView hours={hours} onPress={openBusinessHoursModal} />;
};

const chipStyles = StyleSheet.create({
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 8,
		paddingVertical: 4,
		borderRadius: 8,
		flexShrink: 1,
	},
	text: {
		fontSize: 14,
	},
});

export default BusinessHoursDayChip;
