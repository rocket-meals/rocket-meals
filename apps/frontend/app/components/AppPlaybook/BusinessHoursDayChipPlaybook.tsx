import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BusinessHoursDayHelper, BusinessHoursRowLike } from 'repo-depkit-common';
import { BusinessHoursDayChipView, BusinessHoursGroupWithIcon, getBusinessHoursGroupIconName } from '@/components/BusinessHoursDayChip';
import SemesterBreakToggle from '@/components/SemesterBreakToggle';
import SettingsList from '@/components/SettingsList/SettingsList';
import SettingsGroupTitle from '@/components/SettingsGroupTitle';
import { Icon } from '@/helper/iconHelper';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/redux/hooks';
import { useSemesterBreakActive } from '@/hooks/useSemesterBreakActive';

/**
 * Playbook page of the opening hours next to the day in the food offers list and of the business
 * hours modal, both depending on the setting "Semesterferien". Sample data like the Hannover
 * backend: food serving times for the lecture period and the lecture free period, each with its
 * opening hours. The toggle is the real setting, tap it to switch.
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const weekdays = { monday: true, tuesday: true, wednesday: true, thursday: true, friday: true };

const GROUPS: BusinessHoursGroupWithIcon[] = [
	{ id: 'free-opening', sort: 1, names: ['Vorlesungsfreie Zeit: Öffnungszeiten'], icon: null },
	{ id: 'free-food', sort: 2, names: ['Vorlesungsfreie Zeit: Essensausgabe'], icon: null },
	{ id: 'lecture-opening', sort: 4, names: ['Vorlesungszeit: Öffnungszeiten'], icon: null },
	{ id: 'lecture-food', sort: 5, names: ['Vorlesungszeit: Essensausgabe'], icon: null },
];

const ROWS: BusinessHoursRowLike[] = [
	{ group: 'free-opening', time_start: '09:00:00', time_end: '15:00:00', ...weekdays },
	{ group: 'free-food', time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
	{ group: 'lecture-opening', time_start: '08:00:00', time_end: '16:00:00', ...weekdays },
	{ group: 'lecture-opening', time_start: '10:00:00', time_end: '14:00:00', saturday: true },
	{ group: 'lecture-food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
	{ group: 'lecture-food', time_start: '11:45:00', time_end: '13:45:00', saturday: true },
];

/** What the modal lists per group, already grouped by days like HoursSheet does. */
const MODAL_ENTRIES: Record<string, { days: string; time: string }[]> = {
	'free-opening': [{ days: 'Mo - Fr', time: '09:00 - 15:00' }],
	'free-food': [{ days: 'Mo - Fr', time: '11:30 - 14:00' }],
	'lecture-opening': [
		{ days: 'Mo - Fr', time: '08:00 - 16:00' },
		{ days: 'Sa', time: '10:00 - 14:00' },
	],
	'lecture-food': [
		{ days: 'Mo - Fr', time: '11:30 - 14:30' },
		{ days: 'Sa', time: '11:45 - 13:45' },
	],
};

const DAYS = [
	{ date: '2026-12-18', label: 'Heute' },
	{ date: '2026-12-19', label: 'Samstag' },
	{ date: '2026-12-21', label: 'Montag' },
];

const VisitsStandIn = () => {
	const { theme } = useTheme();
	return (
		<View style={[styles.visits, { backgroundColor: theme.screen.iconBg }]}>
			<MaterialCommunityIcons name="account-group" size={18} color={theme.screen.text} />
			<Text style={{ color: theme.screen.text, fontSize: 16 }}>12</Text>
		</View>
	);
};

const FoodOffersDays = ({ semesterBreakActive }: { semesterBreakActive: boolean }) => {
	const { theme } = useTheme();
	const days = useMemo(
		() =>
			DAYS.map(day => {
				const hours = BusinessHoursDayHelper.getHoursOfDay({ date: day.date, rows: ROWS, groups: GROUPS, semesterBreakActive });
				const group = GROUPS.find(candidate => candidate.id === hours?.groupId);
				return { ...day, hours, iconName: getBusinessHoursGroupIconName(group) };
			}),
		[semesterBreakActive]
	);
	return (
		<View style={styles.block} nativeID="business-hours-day-chip-days">
			<Text style={[styles.blockTitle, { color: theme.screen.text }]}>Speiseplan</Text>
			{days.map(day => (
				<View key={day.date} style={styles.dayRow}>
					<View style={styles.dayLeft}>
						<Text style={[styles.dayText, { color: theme.screen.text }]}>{day.label}</Text>
						{day.hours && <BusinessHoursDayChipView hours={day.hours} iconName={day.iconName} />}
					</View>
					<VisitsStandIn />
				</View>
			))}
		</View>
	);
};

const getGroupPosition = (index: number, count: number): 'single' | 'top' | 'middle' | 'bottom' => {
	if (count === 1) {
		return 'single';
	}
	if (index === 0) {
		return 'top';
	}
	return index === count - 1 ? 'bottom' : 'middle';
};

const ModalMock = ({ semesterBreakActive }: { semesterBreakActive: boolean }) => {
	const { theme } = useTheme();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	return (
		<View style={[styles.block, styles.modal, { borderColor: theme.screen.iconBg }]} nativeID="business-hours-modal-mock">
			<Text style={[styles.modalTitle, { color: theme.screen.text }]}>Öffnungszeiten</Text>
			<View style={styles.toggle}>
				<SemesterBreakToggle groupPosition="single" />
				<Text style={[styles.hint, { color: theme.screen.text }]}>Hervorgehoben sind die Zeiten, die jetzt gelten.</Text>
			</View>
			<View style={styles.groups}>
				{GROUPS.map(group => {
					const isActive = BusinessHoursDayHelper.isGroupActive(group.names, semesterBreakActive);
					const entries = MODAL_ENTRIES[group.id] ?? [];
					return (
						<View key={group.id} style={{ marginBottom: 12, opacity: isActive ? 1 : 0.45 }}>
							<View style={styles.groupTitleRow}>
								<Icon name={getBusinessHoursGroupIconName(group)} size={18} color={isActive ? primaryColor : theme.screen.text} />
								<SettingsGroupTitle>{group.names[0]}</SettingsGroupTitle>
							</View>
							{entries.map((entry, index) => {
								const isLast = index === entries.length - 1;
								const groupPosition = getGroupPosition(index, entries.length);
								return <SettingsList key={entry.days} title={entry.days} value={entry.time} showSeparator={!isLast} groupPosition={groupPosition} noIconIndent />;
							})}
						</View>
					);
				})}
			</View>
		</View>
	);
};

const BusinessHoursDayChipPlaybook = () => {
	const semesterBreakActive = useSemesterBreakActive();
	return (
		<View style={styles.container} nativeID="business-hours-day-chip-playbook">
			<FoodOffersDays semesterBreakActive={semesterBreakActive} />
			<ModalMock semesterBreakActive={semesterBreakActive} />
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
		paddingVertical: 8,
		gap: 20,
	},
	block: {
		gap: 12,
	},
	blockTitle: {
		fontSize: 13,
		fontWeight: '600',
		paddingHorizontal: 10,
		opacity: 0.7,
	},
	modal: {
		borderWidth: 1,
		borderRadius: 16,
		paddingVertical: 12,
		marginHorizontal: 6,
	},
	modalTitle: {
		fontSize: 20,
		fontFamily: 'Poppins_700Bold',
		textAlign: 'center',
	},
	toggle: {
		paddingHorizontal: 14,
		gap: 6,
	},
	hint: {
		fontSize: 13,
		opacity: 0.7,
	},
	groups: {
		paddingHorizontal: 14,
	},
	groupTitleRow: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		gap: 6,
	},
	dayRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 10,
	},
	dayLeft: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: 8,
	},
	dayText: {
		fontSize: 18,
	},
	visits: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 3,
		paddingHorizontal: 8,
		paddingVertical: 6,
		borderRadius: 8,
	},
});

export default BusinessHoursDayChipPlaybook;
