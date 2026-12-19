import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SemesterBreakControlsView, SemesterBreakControlsViewProps } from '@/components/SemesterBreakControls';
import { useTheme } from '@/hooks/useTheme';

/**
 * Playbook page of the controls on top of the business hours modal: own mode and reporting a
 * change for everyone, in fixed states with sample counts.
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const STATES: { title: string; props: SemesterBreakControlsViewProps }[] = [
	{ title: '1. Standard: Automatisch, nichts gemeldet', props: { mode: null, ownReport: null } },
	{ title: '2. Ferien gemeldet, bleibt selbst auf Automatisch', props: { mode: null, ownReport: true, ownReportCount: 2 } },
	{ title: '3. Nur für mich auf Ferien gestellt', props: { mode: true, ownReport: null } },
	{ title: '4. Ohne Profil: nur die eigene Auswahl', props: { mode: null } },
];

const SemesterBreakControlsPlaybook = () => {
	const { theme } = useTheme();
	return (
		<View style={styles.container} nativeID="semester-break-controls-playbook">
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
	state: { gap: 8 },
	stateTitle: { fontSize: 13, fontWeight: '600', opacity: 0.7, paddingHorizontal: 10 },
	modal: { borderWidth: 1, borderRadius: 16, padding: 14, marginHorizontal: 6, gap: 4 },
	modalTitle: { fontSize: 20, fontFamily: 'Poppins_700Bold', textAlign: 'center' },
});

export default SemesterBreakControlsPlaybook;
