import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SemesterBreakControlsView, SemesterBreakControlsViewProps } from '@/components/SemesterBreakControls';
import { BusinessHoursDayChipView } from '@/components/BusinessHoursDayChip';
import { useTheme } from '@/hooks/useTheme';

/**
 * Playbook page for lecture period and lecture free period: the row in the food offers list for
 * every value of app_settings.semester_break_mode, and the controls on top of the business hours
 * modal in fixed states with sample counts.
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const ICON_CLOCK = 'MaterialCommunityIcons:clock-outline';
const ICON_PALM = 'MaterialCommunityIcons:palm-tree';
const ICON_CHOOSE = 'MaterialCommunityIcons:help-circle-outline';

const ROWS: { mode: string; chip: React.ComponentProps<typeof BusinessHoursDayChipView> | null }[] = [
	{ mode: 'Intelligent (Meldungen: Vorlesungszeit)', chip: { hours: { state: 'open', groupId: 'lecture', ranges: [{ start: '11:30', end: '14:30' }] }, iconName: ICON_CLOCK } },
	{ mode: 'Vorlesungsfreie Zeit', chip: { hours: { state: 'open', groupId: 'free', ranges: [{ start: '11:30', end: '14:00' }] }, iconName: ICON_PALM } },
	{ mode: 'Vorlesungszeit', chip: { hours: { state: 'open', groupId: 'lecture', ranges: [{ start: '11:30', end: '14:30' }] }, iconName: ICON_CLOCK } },
	{ mode: 'Individuell, noch nichts gewählt', chip: { hours: null, iconName: ICON_CHOOSE } },
	{ mode: 'Aus', chip: null },
];

const STATES: { title: string; props: SemesterBreakControlsViewProps }[] = [
	{ title: 'Intelligent: Standard, nichts gemeldet', props: { mode: null, ownReport: null } },
	{ title: 'Intelligent: vorlesungsfreie Zeit gemeldet', props: { mode: null, ownReport: true, ownReportCount: 2 } },
	{ title: 'Intelligent: nur für mich vorlesungsfreie Zeit', props: { mode: true, ownReport: null } },
	{ title: 'Individuell: noch nichts gewählt', props: { mode: null, allowIntelligent: false } },
];

const DayRows = () => {
	const { theme } = useTheme();
	return (
		<View style={styles.block} nativeID="semester-break-modes-rows">
			{ROWS.map(row => (
				<View key={row.mode} style={styles.modeRow}>
					<Text style={[styles.stateTitle, { color: theme.screen.text }]}>Einstellung: {row.mode}</Text>
					<View style={styles.dayRow}>
						<View style={styles.dayLeft}>
							<Text style={[styles.dayText, { color: theme.screen.text }]}>Heute</Text>
							{row.chip && <BusinessHoursDayChipView {...row.chip} />}
						</View>
						<View style={[styles.visits, { backgroundColor: theme.screen.iconBg }]}>
							<MaterialCommunityIcons name="account-group" size={18} color={theme.screen.text} />
							<Text style={{ color: theme.screen.text, fontSize: 16 }}>12</Text>
						</View>
					</View>
				</View>
			))}
		</View>
	);
};

const SemesterBreakControlsPlaybook = () => {
	const { theme } = useTheme();
	return (
		<View style={styles.container} nativeID="semester-break-controls-playbook">
			<DayRows />
			{STATES.map((state, index) => (
				<View key={state.title} style={styles.state} nativeID={`semester-break-controls-state-${index + 1}`}>
					<Text style={[styles.stateTitle, { color: theme.screen.text }]}>{state.title}</Text>
					<View style={[styles.modal, { borderColor: theme.screen.iconBg }]}>
						<Text style={[styles.modalTitle, { color: theme.screen.text }]}>Öffnungszeiten</Text>
						<SemesterBreakControlsView {...state.props} onModeChange={() => undefined} onReport={() => undefined} />
					</View>
				</View>
			))}
		</View>
	);
};

const styles = StyleSheet.create({
	container: { width: '100%', paddingVertical: 8, gap: 24 },
	block: { gap: 14 },
	modeRow: { gap: 4 },
	state: { gap: 8 },
	stateTitle: { fontSize: 13, fontWeight: '600', opacity: 0.7, paddingHorizontal: 10 },
	modal: { borderWidth: 1, borderRadius: 16, padding: 14, marginHorizontal: 6, gap: 4 },
	modalTitle: { fontSize: 20, fontFamily: 'Poppins_700Bold', textAlign: 'center' },
	dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10 },
	dayLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
	dayText: { fontSize: 18 },
	visits: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8 },
});

export default SemesterBreakControlsPlaybook;
