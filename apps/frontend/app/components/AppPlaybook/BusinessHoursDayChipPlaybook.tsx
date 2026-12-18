import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BusinessHoursDayHelper, BusinessHoursRowLike } from 'repo-depkit-common';
import { BusinessHoursDayChipView } from '@/components/BusinessHoursDayChip';
import { useTheme } from '@/hooks/useTheme';

/**
 * Playbook page of the opening hours next to the day in the food offers list. Sample data like the
 * Hannover backend: opening hours and food serving times, each for the lecture period and the
 * lecture free period. The day shows the time that holds in every group.
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const weekdays = { monday: true, tuesday: true, wednesday: true, thursday: true, friday: true };

const ROWS: BusinessHoursRowLike[] = [
	{ group: 'free-opening', time_start: '09:00:00', time_end: '15:00:00', ...weekdays },
	{ group: 'free-food', time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
	{ group: 'lecture-opening', time_start: '08:00:00', time_end: '16:00:00', ...weekdays },
	{ group: 'lecture-food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
	{ group: 'lecture-food', time_start: '11:45:00', time_end: '13:45:00', saturday: true },
];

const DAYS = [
	{ date: '2026-12-18', label: 'Heute' },
	{ date: '2026-12-19', label: 'Samstag', note: 'nur in der Vorlesungszeit offen' },
	{ date: '2026-12-20', label: 'Sonntag' },
	{ date: '2026-12-21', label: 'Montag' },
];

type BothTimes = { lecture: string; free: string };

const BOTH_DAYS: { label: string; times: BothTimes }[] = [
	{ label: 'Heute', times: { lecture: '11:30-14:30', free: '11:30-14:00' } },
	{ label: 'Samstag', times: { lecture: '11:45-13:45', free: 'Geschlossen' } },
	{ label: 'Sonntag', times: { lecture: 'Geschlossen', free: 'Geschlossen' } },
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

const IconTime = ({ icon, text }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; text: string }) => {
	const { theme } = useTheme();
	return (
		<View style={styles.iconTime}>
			<MaterialCommunityIcons name={icon} size={15} color={theme.screen.text} />
			<Text style={[styles.chipText, { color: theme.screen.text }]}>{text}</Text>
		</View>
	);
};

/** Variant A: two chips, school icon for the lecture period, beach icon for the lecture free period. */
const VariantTwoChips = ({ times }: { times: BothTimes }) => {
	const { theme } = useTheme();
	if (times.lecture === times.free) {
		return (
			<View style={[styles.chip, { backgroundColor: theme.screen.iconBg }]}>
				<IconTime icon="clock-outline" text={times.lecture} />
			</View>
		);
	}
	return (
		<>
			<View style={[styles.chip, { backgroundColor: theme.screen.iconBg }]}>
				<IconTime icon="school-outline" text={times.lecture} />
			</View>
			<View style={[styles.chip, { backgroundColor: theme.screen.iconBg }]}>
				<IconTime icon="beach" text={times.free} />
			</View>
		</>
	);
};

/** Variant B: one chip with the clock, both times stacked with a short label. */
const VariantStacked = ({ times }: { times: BothTimes }) => {
	const { theme } = useTheme();
	return (
		<View style={[styles.chip, { backgroundColor: theme.screen.iconBg }]}>
			<MaterialCommunityIcons name="clock-outline" size={16} color={theme.screen.text} />
			{times.lecture === times.free ? (
				<Text style={[styles.chipText, { color: theme.screen.text }]}>{times.lecture}</Text>
			) : (
				<View>
					<Text style={[styles.smallText, { color: theme.screen.text }]}>Semester {times.lecture}</Text>
					<Text style={[styles.smallText, { color: theme.screen.text }]}>Semesterferien {times.free}</Text>
				</View>
			)}
		</View>
	);
};

/** Variant C: one chip, both times with icons side by side. */
const VariantOneChip = ({ times }: { times: BothTimes }) => {
	const { theme } = useTheme();
	return (
		<View style={[styles.chip, { backgroundColor: theme.screen.iconBg, gap: 10 }]}>
			{times.lecture === times.free ? (
				<IconTime icon="clock-outline" text={times.lecture} />
			) : (
				<>
					<IconTime icon="school-outline" text={times.lecture} />
					<IconTime icon="beach" text={times.free} />
				</>
			)}
		</View>
	);
};

const BOTH_VARIANTS = [
	{ title: 'A: zwei Chips (Schule = Semester, Strand = Semesterferien)', Component: VariantTwoChips },
	{ title: 'B: ein Chip, untereinander mit Text', Component: VariantStacked },
	{ title: 'C: ein Chip, nebeneinander mit Symbolen', Component: VariantOneChip },
];

export const BusinessHoursBothTimesPlaybook = () => {
	const { theme } = useTheme();
	return (
		<View style={styles.container} nativeID="business-hours-both-times-playbook">
			{BOTH_VARIANTS.map(({ title, Component }) => (
				<View key={title} style={styles.variant}>
					<Text style={[styles.variantTitle, { color: theme.screen.text }]}>{title}</Text>
					{BOTH_DAYS.map(day => (
						<View key={day.label} style={styles.dayRow}>
							<View style={styles.dayLeft}>
								<Text style={[styles.dayText, { color: theme.screen.text }]}>{day.label}</Text>
								<Component times={day.times} />
							</View>
							<VisitsStandIn />
						</View>
					))}
				</View>
			))}
		</View>
	);
};

const BusinessHoursDayChipPlaybook = () => {
	const { theme } = useTheme();
	const days = useMemo(() => DAYS.map(day => ({ ...day, hours: BusinessHoursDayHelper.getHoursOfDay({ date: day.date, rows: ROWS }) })), []);

	return (
		<View style={styles.container} nativeID="business-hours-day-chip-playbook">
			<View style={[styles.legend, { borderColor: theme.screen.iconBg }]}>
				<Text style={[styles.legendText, { color: theme.screen.text }]}>Vorlesungszeit: Essensausgabe Mo bis Fr 11:30-14:30, Sa 11:45-13:45</Text>
				<Text style={[styles.legendText, { color: theme.screen.text }]}>Vorlesungsfreie Zeit: Essensausgabe Mo bis Fr 11:30-14:00</Text>
				<Text style={[styles.legendText, { color: theme.screen.text }]}>Dazu Öffnungszeiten 08:00-16:00 bzw. 09:00-15:00</Text>
			</View>
			{days.map(day => (
				<View key={day.date} style={styles.dayRow}>
					<View style={styles.dayLeft}>
						<Text style={[styles.dayText, { color: theme.screen.text }]}>{day.label}</Text>
						{day.hours && <BusinessHoursDayChipView hours={day.hours} />}
					</View>
					{day.note && <Text style={[styles.noteText, { color: theme.screen.text }]}>{day.note}</Text>}
				</View>
			))}
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
		paddingVertical: 8,
		gap: 16,
	},
	legend: {
		borderWidth: 1,
		borderRadius: 8,
		padding: 10,
		marginHorizontal: 10,
		gap: 4,
	},
	legendText: {
		fontSize: 12,
		opacity: 0.8,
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
	variant: {
		gap: 12,
		marginBottom: 12,
	},
	variantTitle: {
		fontSize: 13,
		fontWeight: '600',
		paddingHorizontal: 10,
		opacity: 0.8,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 8,
		paddingVertical: 4,
		borderRadius: 8,
	},
	chipText: {
		fontSize: 14,
	},
	smallText: {
		fontSize: 12,
	},
	iconTime: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 3,
	},
	visits: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 3,
		paddingHorizontal: 8,
		paddingVertical: 6,
		borderRadius: 8,
	},
	noteText: {
		fontSize: 12,
		opacity: 0.6,
	},
});

export default BusinessHoursDayChipPlaybook;
