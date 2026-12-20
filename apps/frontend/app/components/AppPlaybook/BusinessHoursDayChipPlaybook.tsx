import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BusinessHoursDayHelper, BusinessHoursRowLike } from 'repo-depkit-common';
import { BusinessHoursDayChipView } from '@/components/BusinessHoursDayChip';
import { useTheme } from '@/hooks/useTheme';
import { useDayHeaderSize } from '@/hooks/useDayHeaderSize';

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
	{ date: '2026-12-18', label: 'Heute', short: 'Heute' },
	{ date: '2026-12-21', label: 'Montag', short: 'Mo.' },
	{ date: '2026-12-19', label: 'Samstag', short: 'Sa.' },
	{ date: '2026-12-20', label: 'Sonntag', short: 'So.' },
];

const EXAMPLES = [
	{ title: 'Eine Gruppe (wie Osnabrück): Zeit direkt', rows: ONE_GROUP },
	{ title: 'Mehrere Gruppen (wie Hannover): Knopf Öffnungszeiten', rows: SEVERAL_GROUPS },
];

const BusinessHoursDayChipPlaybook = () => {
	const { theme } = useTheme();
	const { fontSize, iconSize, paddingHorizontal, compact } = useDayHeaderSize();
	return (
		<View style={styles.container} nativeID="business-hours-day-chip-playbook">
			{EXAMPLES.map(example => (
				<View key={example.title} style={styles.example}>
					<Text style={[styles.title, { color: theme.screen.text }]}>{example.title}</Text>
					{DAYS.map(day => (
						<View key={day.date} style={styles.dayRow}>
							<View style={styles.dayLeft}>
								<BusinessHoursDayChipView label={compact ? day.short : day.label} hours={BusinessHoursDayHelper.getHoursOfDay({ date: day.date, rows: example.rows, now: NOW })} />
							</View>
							{/* Like CanteenVisitsDateRow for a signed in user: join button, friends, everyone */}
							<View style={[styles.visits, { backgroundColor: theme.screen.iconBg }]}>
								<View style={[styles.visitsPart, { paddingHorizontal }]}>
									<MaterialCommunityIcons name="silverware-fork-knife" size={iconSize} color={theme.screen.text} />
								</View>
								<View style={[styles.visitsSeparator, { backgroundColor: theme.screen.text }]} />
								<View style={[styles.visitsPart, styles.visitsCounts, { paddingHorizontal, gap: compact ? 6 : 10 }]}>
									<View style={styles.visitsCount}>
										<MaterialCommunityIcons name="account-heart" size={iconSize} color={theme.screen.text} />
										<Text style={{ color: theme.screen.text, fontSize }}>3</Text>
									</View>
									<View style={styles.visitsCount}>
										<MaterialCommunityIcons name="account-group" size={iconSize} color={theme.screen.text} />
										<Text style={{ color: theme.screen.text, fontSize }}>124</Text>
									</View>
								</View>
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
	// Same layout as the day header in FoodOffersScrollList: the visits box wraps when both do not fit
	dayRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: 8, paddingHorizontal: 10 },
	dayLeft: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginRight: 8 },
	visits: { flexDirection: 'row', alignItems: 'stretch', borderRadius: 8, overflow: 'hidden', marginLeft: 'auto' },
	visitsPart: { paddingHorizontal: 8, paddingVertical: 6, justifyContent: 'center' },
	visitsSeparator: { width: 1, opacity: 0.2 },
	visitsCounts: { flexDirection: 'row', alignItems: 'center', gap: 10 },
	visitsCount: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});

export default BusinessHoursDayChipPlaybook;
