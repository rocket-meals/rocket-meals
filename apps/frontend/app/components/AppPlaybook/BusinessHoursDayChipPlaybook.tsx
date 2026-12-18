import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { addDays } from 'date-fns';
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
	noteText: {
		fontSize: 12,
		opacity: 0.6,
	},
});

export default BusinessHoursDayChipPlaybook;
