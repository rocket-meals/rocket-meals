import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { addDays, format } from 'date-fns';
import { BusinessHoursDayHelper, BusinessHoursGroupLike, BusinessHoursRowLike, BusinessHoursValidIn, LecturePeriodLike } from 'repo-depkit-common';
import { BusinessHoursDayChipView } from '@/components/BusinessHoursDayChip';
import { useSmartReadableDateMethod } from '@/helper/DateHelper';
import { useTheme } from '@/hooks/useTheme';

/**
 * Playbook page of the opening hours next to the day in the food offers list. Sample data like the
 * Hannover backend: food serving times in the lecture period and in the lecture free period, the
 * lecture period runs until 30 days from today, the next one starts in 90 days.
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const weekdays = { monday: true, tuesday: true, wednesday: true, thursday: true, friday: true };

const GROUPS: BusinessHoursGroupLike[] = [
	{ id: 'free-opening', sort: 1, valid_in: BusinessHoursValidIn.lectureFreePeriod },
	{ id: 'free-food', sort: 2, valid_in: BusinessHoursValidIn.lectureFreePeriod, show_on_foodoffers_day: true },
	{ id: 'lecture-opening', sort: 4, valid_in: BusinessHoursValidIn.lecturePeriod },
	{ id: 'lecture-food', sort: 5, valid_in: BusinessHoursValidIn.lecturePeriod, show_on_foodoffers_day: true },
];

const ROWS: BusinessHoursRowLike[] = [
	{ group: 'free-opening', time_start: '09:00:00', time_end: '15:00:00', ...weekdays },
	{ group: 'free-food', time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
	{ group: 'lecture-opening', time_start: '08:00:00', time_end: '16:00:00', ...weekdays },
	{ group: 'lecture-food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
	{ group: 'lecture-food', time_start: '11:45:00', time_end: '13:45:00', saturday: true },
];

const toDateString = (date: Date) => format(date, 'yyyy-MM-dd');

const BusinessHoursDayChipPlaybook = () => {
	const { theme } = useTheme();
	const smartReadableDate = useSmartReadableDateMethod();

	const days = useMemo(() => {
		const today = new Date();
		const lecturePeriods: LecturePeriodLike[] = [
			{ date_start: toDateString(addDays(today, -60)), date_end: toDateString(addDays(today, 30)) },
			{ date_start: toDateString(addDays(today, 90)), date_end: toDateString(addDays(today, 180)) },
		];
		return [0, 1, 2, 3, 4, 45, 46].map(offset => {
			const date = addDays(today, offset);
			const dateString = toDateString(date);
			return {
				date,
				dateString,
				period: BusinessHoursDayHelper.getPeriodOfDate(dateString, lecturePeriods),
				hours: BusinessHoursDayHelper.getHoursOfDay({ date: dateString, rows: ROWS, groups: GROUPS, lecturePeriods }),
			};
		});
	}, []);

	return (
		<View style={styles.container} nativeID="business-hours-day-chip-playbook">
			{days.map(day => (
				<View key={day.dateString} style={styles.dayRow}>
					<View style={styles.dayLeft}>
						<Text style={[styles.dayText, { color: theme.screen.text }]}>{smartReadableDate(day.date)}</Text>
						{day.hours && <BusinessHoursDayChipView hours={day.hours} />}
					</View>
					<Text style={[styles.periodText, { color: theme.screen.text }]}>{day.period === BusinessHoursValidIn.lecturePeriod ? 'Vorlesungszeit' : 'Vorlesungsfrei'}</Text>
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
	periodText: {
		fontSize: 12,
		opacity: 0.6,
	},
});

export default BusinessHoursDayChipPlaybook;
