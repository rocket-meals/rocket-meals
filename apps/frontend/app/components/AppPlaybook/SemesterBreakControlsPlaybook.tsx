import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Icon } from '@/helper/iconHelper';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/redux/hooks';

/**
 * Design proposal for the top of the business hours modal: the own mode (automatic, semester
 * break, lecture period) and reporting a change for everyone. Only a mockup with fixed states,
 * no data. Developer page, its sample texts are not translated, like the rest of the playbook.
 */
type Mode = 'auto' | 'break' | 'semester';
type Report = { kind: 'break' | 'semester'; count: number } | null;

const MODES: { key: Mode; label: string; icon: string }[] = [
	{ key: 'auto', label: 'Automatisch', icon: 'MaterialCommunityIcons:auto-fix' },
	{ key: 'break', label: 'Ferien', icon: 'MaterialCommunityIcons:palm-tree' },
	{ key: 'semester', label: 'Semester', icon: 'MaterialCommunityIcons:school-outline' },
];

const STATES: { title: string; mode: Mode; report: Report }[] = [
	{ title: '1. Standard: Automatisch, nichts gemeldet', mode: 'auto', report: null },
	{ title: '2. Ferien gemeldet, bleibt selbst auf Automatisch', mode: 'auto', report: { kind: 'break', count: 2 } },
	{ title: '3. Nur für mich auf Ferien gestellt', mode: 'break', report: null },
];

const ModeSelector = ({ mode }: { mode: Mode }) => {
	const { theme } = useTheme();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	return (
		<View style={[styles.segment, { backgroundColor: theme.screen.iconBg }]}>
			{MODES.map(option => {
				const selected = option.key === mode;
				return (
					<View key={option.key} style={[styles.segmentItem, selected && { backgroundColor: primaryColor }]}>
						<Icon name={option.icon} size={16} color={theme.screen.text} />
						<Text style={[styles.segmentText, { color: theme.screen.text, fontWeight: selected ? '700' : '400' }]}>{option.label}</Text>
					</View>
				);
			})}
		</View>
	);
};

const ReportButton = ({ icon, label, done }: { icon: string; label: string; done?: boolean }) => {
	const { theme } = useTheme();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	return (
		<TouchableOpacity style={[styles.reportButton, { borderColor: done ? primaryColor : theme.screen.iconBg, backgroundColor: done ? primaryColor : 'transparent' }]}>
			<Icon name={done ? 'MaterialCommunityIcons:check' : icon} size={16} color={theme.screen.text} />
			<Text style={[styles.reportText, { color: theme.screen.text }]}>{label}</Text>
		</TouchableOpacity>
	);
};

const ModalTop = ({ mode, report }: { mode: Mode; report: Report }) => {
	const { theme } = useTheme();
	const automaticText = mode === 'auto' ? 'Gerade gilt: Semester (laut Meldungen anderer)' : 'Du hast Ferien fest eingestellt. Laut Meldungen anderer ist gerade Semester.';
	return (
		<View style={[styles.modal, { borderColor: theme.screen.iconBg }]}>
			<Text style={[styles.modalTitle, { color: theme.screen.text }]}>Öffnungszeiten</Text>

			<Text style={[styles.sectionTitle, { color: theme.screen.text }]}>Welche Zeiten zeigen? (nur für mich)</Text>
			<ModeSelector mode={mode} />
			<Text style={[styles.hint, { color: theme.screen.text }]}>{automaticText}</Text>

			<Text style={[styles.sectionTitle, { color: theme.screen.text }]}>Hat sich etwas geändert? (für alle melden)</Text>
			<View style={styles.reportRow}>
				<ReportButton icon="MaterialCommunityIcons:palm-tree" label={report?.kind === 'break' ? 'Ferien gemeldet' : 'Ferien melden'} done={report?.kind === 'break'} />
				<ReportButton icon="MaterialCommunityIcons:school-outline" label={report?.kind === 'semester' ? 'Semester gemeldet' : 'Semester melden'} done={report?.kind === 'semester'} />
			</View>
			<Text style={[styles.hint, { color: theme.screen.text }]}>
				{report ? `Danke! ${report.count} von 3 Personen haben Ferien gemeldet. Ab 3 wechselt es für alle mit Automatisch.` : 'Ab 3 Meldungen wechselt es für alle mit Automatisch.'}
			</Text>

			<View style={styles.groupStandIn}>
				<Icon name="MaterialCommunityIcons:clock-outline" size={18} color={theme.screen.text} />
				<Text style={[styles.groupText, { color: theme.screen.text }]}>Vorlesungszeit: Essensausgabe …</Text>
			</View>
		</View>
	);
};

const SemesterBreakControlsPlaybook = () => {
	const { theme } = useTheme();
	return (
		<View style={styles.container} nativeID="semester-break-controls-playbook">
			{STATES.map((state, index) => (
				<View key={state.title} style={styles.state} nativeID={`semester-break-controls-state-${index + 1}`}>
					<Text style={[styles.stateTitle, { color: theme.screen.text }]}>{state.title}</Text>
					<ModalTop mode={state.mode} report={state.report} />
				</View>
			))}
		</View>
	);
};

const styles = StyleSheet.create({
	container: { width: '100%', paddingVertical: 8, gap: 24 },
	state: { gap: 8 },
	stateTitle: { fontSize: 13, fontWeight: '600', opacity: 0.7, paddingHorizontal: 10 },
	modal: { borderWidth: 1, borderRadius: 16, padding: 14, marginHorizontal: 6, gap: 8 },
	modalTitle: { fontSize: 20, fontFamily: 'Poppins_700Bold', textAlign: 'center', marginBottom: 4 },
	sectionTitle: { fontSize: 14, fontWeight: '600', marginTop: 6 },
	segment: { flexDirection: 'row', borderRadius: 10, padding: 3, gap: 3 },
	segmentItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8, borderRadius: 8 },
	segmentText: { fontSize: 13 },
	hint: { fontSize: 12, opacity: 0.7 },
	reportRow: { flexDirection: 'row', gap: 8 },
	reportButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 10, borderWidth: 1.5 },
	reportText: { fontSize: 13 },
	groupStandIn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, opacity: 0.5 },
	groupText: { fontSize: 15 },
});

export default SemesterBreakControlsPlaybook;
