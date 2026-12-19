import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BusinessHoursDayHelper, BusinessHoursRowLike } from 'repo-depkit-common';
import { BusinessHoursDayChipView } from '@/components/BusinessHoursDayChip';
import { useTheme } from '@/hooks/useTheme';

/**
 * Playbook page of the opening hours next to the day in the food offers list, with sample data:
 * a canteen with one group of hours (like Osnabrück) and one with several groups (like Hannover).
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const weekdays = { monday: true, tuesday: true, wednesday: true, thursday: true, friday: true };
// Friday 18.12.2026, 10:00
const NOW = new Date(2026, 11, 18, 10, 0);

const ONE_GROUP: BusinessHoursRowLike[] = [
	{ group: 'food', time_start: '11:30:00', time_end: '14:15:00', ...weekdays },
	{ group: 'food', time_start: '11:45:00', time_end: '13:45:00', saturday: true },
];

const SEVERAL_GROUPS: BusinessHoursRowLike[] = [
	{ group: 'lecture-opening', time_start: '08:00:00', time_end: '15:00:00', ...weekdays },
	{ group: 'lecture-food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
	{ group: 'free-opening', time_start: '08:00:00', time_end: '14:30:00', ...weekdays },
	{ group: 'free-food', time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
];

const DAYS = [
	{ date: '2026-12-18', label: 'Heute' },
	{ date: '2026-12-19', label: 'Samstag' },
	{ date: '2026-12-20', label: 'Sonntag' },
];

const EXAMPLES = [
	{ title: 'Eine Gruppe (wie Osnabrück): Zeit direkt', rows: ONE_GROUP },
	{ title: 'Mehrere Gruppen (wie Hannover): Knopf Öffnungszeiten', rows: SEVERAL_GROUPS },
];

const BusinessHoursDayChipPlaybook = () => {
	const { theme } = useTheme();
	return (
		<View style={styles.container} nativeID="business-hours-day-chip-playbook">
			{EXAMPLES.map(example => (
				<View key={example.title} style={styles.example}>
					<Text style={[styles.title, { color: theme.screen.text }]}>{example.title}</Text>
					{DAYS.map(day => (
						<View key={day.date} style={styles.dayRow}>
							<View style={styles.dayLeft}>
								<Text style={[styles.dayText, { color: theme.screen.text }]}>{day.label}</Text>
								<BusinessHoursDayChipView hours={BusinessHoursDayHelper.getHoursOfDay({ date: day.date, rows: example.rows, now: NOW })} />
							</View>
							<View style={[styles.visits, { backgroundColor: theme.screen.iconBg }]}>
								<MaterialCommunityIcons name="account-group" size={18} color={theme.screen.text} />
								<Text style={{ color: theme.screen.text, fontSize: 16 }}>12</Text>
							</View>
						</View>
					))}
				</View>
			))}
		</View>
	);
};

const styles = StyleSheet.create({
	container: { width: '100%', paddingVertical: 8, gap: 24 },
	example: { gap: 12 },
	title: { fontSize: 13, fontWeight: '600', opacity: 0.7, paddingHorizontal: 10 },
	dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10 },
	dayLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
	dayText: { fontSize: 18 },
	visits: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8 },
});

export default BusinessHoursDayChipPlaybook;
