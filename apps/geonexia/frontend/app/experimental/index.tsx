import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SettingsList, SettingsListGroupTitle, useTheme } from 'repo-depkit-common-ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { addDemoData, addRouteVariationDemoData } from '../../helpers/DemoDataHelper';

const EXPERIMENTAL_COLOR = '#7c3aed';

export default function ExperimentalScreen() {
	const { theme } = useTheme();
	const router = useRouter();
	const [demoStatus, setDemoStatus] = useState('Burgwald Dinklage: 2 Routen, 4 Aktivitäten');

	const loadDemoData = useCallback(() => {
		setDemoStatus('…');
		addDemoData()
			.then((count) => setDemoStatus(`${count} Aktivitäten hinzugefügt`))
			.catch((err) => {
				console.warn('[Experimental] Demo data failed:', err);
				setDemoStatus('Fehler');
			});
	}, []);

	const [routeDebugStatus, setRouteDebugStatus] = useState('Burgwald Runde mit 6 leicht abweichenden Läufen');
	const loadRouteDebugData = useCallback(() => {
		setRouteDebugStatus('…');
		addRouteVariationDemoData()
			.then((count) => setRouteDebugStatus(`${count} Läufe auf der Burgwald Runde`))
			.catch((err) => {
				console.warn('[Experimental] Route debug data failed:', err);
				setRouteDebugStatus('Fehler');
			});
	}, []);

	// `?demo=1` loads the demo data right away, `?demo=route` the debug route (used for screenshots).
	const { demo } = useLocalSearchParams<{ demo?: string }>();
	useEffect(() => {
		if (demo === '1') loadDemoData();
		if (demo === 'route') loadRouteDebugData();
	}, [demo, loadDemoData, loadRouteDebugData]);

	return (
		<View style={[styles.container, { backgroundColor: theme.screen.background }]}>
			<ScrollView contentContainerStyle={styles.listContent}>
				<SettingsListGroupTitle title="Onboarding" />
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<Ionicons name="compass-outline" size={22} color="#ffffff" />}
					label="User Onboarding"
					value="Setup-Assistent für neue Nutzer"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/onboarding')}
					groupPosition="single"
				/>

				<SettingsListGroupTitle title="Design" />
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="hexagon-multiple-outline" size={22} color="#ffffff" />}
					label="Loading Screens"
					value="Start, Karte, Fehler"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/loading-screens')}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="database-plus-outline" size={22} color="#ffffff" />}
					label="Demo Daten"
					value={demoStatus}
					rightIcon={<Ionicons name="add-circle-outline" size={20} color="#9ca3af" />}
					handleFunction={loadDemoData}
					groupPosition="middle"
				/>
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="map-marker-path" size={22} color="#ffffff" />}
					label="Debug Aktivitäten auf einer Route"
					value={routeDebugStatus}
					rightIcon={<Ionicons name="add-circle-outline" size={20} color="#9ca3af" />}
					handleFunction={loadRouteDebugData}
					groupPosition="bottom"
				/>

				<SettingsListGroupTitle title="Audio" />
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="account-voice" size={22} color="#ffffff" />}
					label="Text to Speech Test"
					value="Voice announcements playground"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/tts-test')}
					groupPosition="single"
				/>

				<SettingsListGroupTitle title="3D" />
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="cube-scan" size={22} color="#ffffff" />}
					label="3d Kyle Test"
					value="3D-Modelle auf der Karte platzieren"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/3d-kyle-test')}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="sail-boat" size={22} color="#ffffff" />}
					label="Seaphara"
					value="Boot per Joystick auf der Karte steuern"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/seaphara')}
					groupPosition="bottom"
				/>

				<SettingsListGroupTitle title="Karten" />
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<Ionicons name="hexagon-outline" size={22} color="#ffffff" />}
					label="Hex Tile Info"
					value="Tile-Features für 8a1f10d5061ffff"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/hex-tile-info')}
					groupPosition="single"
				/>

				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<Ionicons name="map-outline" size={22} color="#ffffff" />}
					label="Route Switcher"
					value="F1-Style Route-Karussell"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/route-switcher')}
					groupPosition="top"
				/>

				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<Ionicons name="git-merge-outline" size={22} color="#ffffff" />}
					label="Road Snap"
					value="GPS-Punkte auf Straße einrasten"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/road-snap')}
					groupPosition="bottom"
				/>

				<SettingsListGroupTitle title="UI" />
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="keyboard-outline" size={22} color="#ffffff" />}
					label="Keyboard Avoid Test"
					value="Test keyboard avoidance in modals"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/experimental/keyboard-avoid-test')}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="puzzle-outline" size={22} color="#ffffff" />}
					label="Playbook"
					value="Common-UI Komponenten-Galerie (inkl. Wetter-API)"
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.push('/playbook')}
					groupPosition="bottom"
				/>
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	listContent: {
		paddingVertical: 16,
		paddingHorizontal: 16,
	},
});
