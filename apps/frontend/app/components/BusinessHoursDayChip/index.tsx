import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { shallowEqual } from 'react-redux';
import { MaterialIcons } from '@expo/vector-icons';
import { BusinessHoursDayHelper, BusinessHoursGroupLike, BusinessHoursGroupPeriod, BusinessHoursOfDay, BusinessHoursRowLike, DatabaseTypes } from 'repo-depkit-common';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import { useSemesterBreakState } from '@/hooks/useSemesterBreakState';
import useSelectedCanteen from '@/hooks/useSelectedCanteen';
import useMyScrollviewModalBusinessHours from '@/hooks/useMyScrollviewModalBusinessHours';
import { TranslationKeys } from '@/locales/keys';
import { Icon } from '@/helper/iconHelper';
import { DirectusFieldChoiceHelper } from '@/helper/DirectusFieldChoiceHelper';

type IdOrItem = string | number | { id?: string | number | null } | null | undefined;

/** `icon` is the optional Directus icon of the group (select-icon), not yet in the generated types. */
export type BusinessHoursGroupWithIcon = BusinessHoursGroupLike & { icon: string | null };

const ICON_SEMESTER_BREAK = 'MaterialCommunityIcons:palm-tree';
const ICON_DEFAULT = 'MaterialCommunityIcons:clock-outline';
const ICON_CHOOSE = 'MaterialCommunityIcons:help-circle-outline';

const toId = (value: IdOrItem): string | null => {
	if (value === null || value === undefined) {
		return null;
	}
	if (typeof value === 'object') {
		return value.id === null || value.id === undefined ? null : String(value.id);
	}
	return String(value);
};

/** Turns a business hours group of the database into the shape BusinessHoursDayHelper reads: alias and every translated name. */
export const toBusinessHoursGroupWithIcon = (group: DatabaseTypes.BusinesshoursGroups & { icon?: string | null }): BusinessHoursGroupWithIcon => {
	const translations = (group.translations ?? []) as (DatabaseTypes.BusinesshoursGroupsTranslations | string | number)[];
	const translatedNames = translations.map(translation => (typeof translation === 'object' ? translation.name : null)).filter((name): name is string => !!name);
	return {
		id: String(group.id),
		sort: group.sort ?? null,
		names: [group.alias, ...translatedNames].filter((name): name is string => !!name),
		icon: group.icon ?? null,
	};
};

/** All business hours groups of the server, with their names and icon. */
export const useBusinessHoursGroups = (): BusinessHoursGroupWithIcon[] => {
	const businessHoursGroups = useAppSelector(state => state.canteenReducer.businessHoursGroups as DatabaseTypes.BusinesshoursGroups[]);
	return useMemo(() => (businessHoursGroups ?? []).map(toBusinessHoursGroupWithIcon), [businessHoursGroups]);
};

/** Whether any group is meant for lecture period or semester break, only then the setting "Semesterferien" matters. */
export const useHasSemesterDependentBusinessHours = (): boolean => {
	const groups = useBusinessHoursGroups();
	return useMemo(() => groups.some(group => BusinessHoursDayHelper.getGroupPeriod(group.names) !== null), [groups]);
};

/** The icon of a group: its own icon from Directus, else a palm tree for semester break groups, else a clock. */
export const getBusinessHoursGroupIconName = (group: BusinessHoursGroupWithIcon | null | undefined): string => {
	if (!group) {
		return ICON_DEFAULT;
	}
	const ownIcon = DirectusFieldChoiceHelper.toIconName(group.icon, MaterialIcons.glyphMap);
	if (ownIcon) {
		return ownIcon;
	}
	return BusinessHoursDayHelper.getGroupPeriod(group.names) === BusinessHoursGroupPeriod.semesterBreak ? ICON_SEMESTER_BREAK : ICON_DEFAULT;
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

/** Hours of the selected canteen on one day ("YYYY-MM-DD") for lecture period or lecture free period, `null` when it has none at all. */
export const useBusinessHoursOfDay = (date: string): BusinessHoursOfDay | null => {
	const rows = useBusinessHoursRowsOfSelectedCanteen();
	const groups = useBusinessHoursGroups();
	const semesterBreakActive = useSemesterBreakState().semesterBreak ?? false;
	return useMemo(() => BusinessHoursDayHelper.getHoursOfDay({ date, rows, groups, semesterBreakActive }), [date, rows, groups, semesterBreakActive]);
};

/** "11:30-14:15", several ranges separated by a comma. */
export const formatBusinessHoursOfDay = (hours: BusinessHoursOfDay, closedText: string): string => {
	if (hours.state === 'closed') {
		return closedText;
	}
	return hours.ranges.map(range => `${range.start}-${range.end}`).join(', ');
};

/**
 * The chip itself, for given hours and the icon of their group (also used by the playbook with
 * sample data). Without hours it asks to choose lecture period or lecture free period.
 */
export const BusinessHoursDayChipView: React.FC<{ hours: BusinessHoursOfDay | null; iconName: string; onPress?: () => void }> = ({ hours, iconName, onPress }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const text = hours ? formatBusinessHoursOfDay(hours, translate(TranslationKeys.closed_hours)) : translate(TranslationKeys.semester_break_please_choose);
	return (
		<TouchableOpacity
			style={[chipStyles.chip, { backgroundColor: theme.screen.iconBg }]}
			onPress={onPress}
			disabled={!onPress}
			activeOpacity={0.7}
			accessibilityRole="button"
			accessibilityLabel={`${translate(TranslationKeys.businesshours)}: ${text}`}
		>
			<Icon name={iconName} size={16} color={theme.screen.text} />
			<Text style={[chipStyles.text, { color: theme.screen.text }]} numberOfLines={1}>
				{text}
			</Text>
		</TouchableOpacity>
	);
};

/**
 * Small chip next to the day in the food offers list (only on days with food offers, nothing when
 * the canteen is closed): the icon of the group and the time the
 * selected canteen is open that day. Which group counts depends on lecture period or lecture free
 * period (app_settings.semester_break_mode, see useSemesterBreakState). Mode "off" hides it, mode
 * "individual" without own choice asks to choose. Tapping it opens the business hours modal.
 */
const BusinessHoursDayChip: React.FC<{ date: string }> = ({ date }) => {
	const { openBusinessHoursModal } = useMyScrollviewModalBusinessHours();
	const hours = useBusinessHoursOfDay(date);
	const groups = useBusinessHoursGroups();
	const semesterBreakState = useSemesterBreakState();
	const hasSemesterDependentHours = useHasSemesterDependentBusinessHours();
	// Closed that day: nothing next to the day (days without food offers do not render the chip at all)
	if (!hours || !semesterBreakState.show || (hours.state === 'closed' && !(semesterBreakState.semesterBreak === null && hasSemesterDependentHours))) {
		return null;
	}
	if (semesterBreakState.semesterBreak === null && hasSemesterDependentHours) {
		return <BusinessHoursDayChipView hours={null} iconName={ICON_CHOOSE} onPress={openBusinessHoursModal} />;
	}
	const group = groups.find(candidate => candidate.id === hours.groupId);
	return <BusinessHoursDayChipView hours={hours} iconName={getBusinessHoursGroupIconName(group)} onPress={openBusinessHoursModal} />;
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
