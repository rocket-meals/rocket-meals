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

/** The chip itself, for given hours (also used by the playbook with sample data). Nothing for `none`. */
export const BusinessHoursDayChipView: React.FC<{ hours: BusinessHoursOfDay; onPress?: () => void }> = ({ hours, onPress }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	if (hours.kind === 'none') {
		return null;
	}
	const text = hours.kind === 'time' ? `${hours.range.start}-${hours.range.end}` : translate(TranslationKeys.businesshours);
	return (
		<TouchableOpacity
			style={[chipStyles.chip, { backgroundColor: theme.screen.iconBg }]}
			onPress={onPress}
			disabled={!onPress}
			activeOpacity={0.7}
			accessibilityRole="button"
			accessibilityLabel={hours.kind === 'time' ? `${translate(TranslationKeys.businesshours)}: ${text}` : text}
		>
			<MaterialCommunityIcons name="clock-outline" size={16} color={theme.screen.text} />
			<Text style={[chipStyles.text, { color: theme.screen.text }]} numberOfLines={1}>
				{text}
			</Text>
		</TouchableOpacity>
	);
};

/**
 * Small chip next to the day in the food offers list. One group of hours open that day: its current
 * or next time. Several groups (e.g. opening hours and food serving, lecture period or not): a
 * button "Öffnungszeiten". Closed: nothing. Tapping it opens the business hours modal.
 */
const BusinessHoursDayChip: React.FC<{ date: string }> = ({ date }) => {
	const { openBusinessHoursModal } = useMyScrollviewModalBusinessHours();
	const rows = useBusinessHoursRowsOfSelectedCanteen();
	const hours = useMemo(() => BusinessHoursDayHelper.getHoursOfDay({ date, rows, now: new Date() }), [date, rows]);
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
