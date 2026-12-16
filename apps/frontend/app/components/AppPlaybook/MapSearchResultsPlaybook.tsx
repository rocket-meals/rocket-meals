import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { DatabaseTypes } from 'repo-depkit-common';

import MapSearchResults from '@/app/(app)/map/components/MapSearchResults';
import { useTheme } from '@/hooks/useTheme';

/**
 * Playbook page of the search results of the map: the floating card above a stand in for the map and
 * its buttons on the right. Sample buildings with and without image (sample photos from picsum.photos).
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const SAMPLE_BUILDINGS = [
	{ id: 'playbook-43', alias: '43 - Dekanat, Institut für Erziehungswissenschaft', image_remote_url: 'https://picsum.photos/seed/rocket-meals-43/128' },
	{ id: 'playbook-143', alias: '143 - Hörsaalgebäude', image_remote_url: 'https://picsum.photos/seed/rocket-meals-143/128' },
	{ id: 'playbook-430', alias: '430 - Bibliothek ohne Bild' },
] as unknown as DatabaseTypes.Buildings[];

const MapSearchResultsPlaybook = () => {
	const { theme } = useTheme();
	const [selected, setSelected] = useState('-');

	return (
		<View style={styles.container}>
			<View style={styles.mapStandIn}>
				<View style={styles.buttons}>
					{(['explore', 'my-location', 'touch-app'] as const).map(icon => (
						<View key={icon} style={[styles.button, { backgroundColor: theme.screen.background }]}>
							<MaterialIcons name={icon} size={26} color={theme.screen.icon} />
						</View>
					))}
				</View>
				<MapSearchResults results={SAMPLE_BUILDINGS} onSelect={building => setSelected(building.alias ?? '')} />
			</View>
			<Text style={{ color: theme.screen.text }}>{`Selected: ${selected}`}</Text>
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
		padding: 16,
		gap: 12,
	},
	mapStandIn: {
		height: 420,
		borderRadius: 12,
		backgroundColor: '#dfe6d8',
		overflow: 'hidden',
	},
	buttons: {
		position: 'absolute',
		top: 16,
		right: 12,
		zIndex: 20,
		gap: 8,
	},
	button: {
		width: 44,
		height: 44,
		borderRadius: 8,
		alignItems: 'center',
		justifyContent: 'center',
	},
});

export default MapSearchResultsPlaybook;
