import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { DatabaseTypes } from 'repo-depkit-common';

import MapHeader from '@/app/(app)/map/components/MapHeader';
import MapSearchResults from '@/app/(app)/map/components/MapSearchResults';
import { useAppSelector } from '@/redux/hooks';
import { useTheme } from '@/hooks/useTheme';

/**
 * Playbook page of the search results of the map: the real header with its search bar, below it the
 * results above a stand in for the map and its buttons on the right. Sample buildings with and
 * without image (sample photos from picsum.photos).
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const SAMPLE_BUILDINGS = [
	{ id: 'playbook-43', alias: '43 - Dekanat, Institut für Erziehungswissenschaft', image_remote_url: 'https://picsum.photos/seed/rocket-meals-43/128' },
	{ id: 'playbook-143', alias: '143 - Hörsaalgebäude', image_remote_url: 'https://picsum.photos/seed/rocket-meals-143/128' },
	{ id: 'playbook-430', alias: '430 - Bibliothek ohne Bild' },
] as unknown as DatabaseTypes.Buildings[];

const MapSearchResultsPlaybook = () => {
	const { theme } = useTheme();
	const drawerPosition = useAppSelector(state => state.settings.drawerPosition);
	const [query, setQuery] = useState('4');
	const results = SAMPLE_BUILDINGS.filter(building => (building.alias ?? '').toLowerCase().includes(query.trim().toLowerCase()));

	return (
		<View style={styles.container} nativeID="map-search-results-playbook">
			<MapHeader drawerPosition={drawerPosition} query={query} onQueryChange={setQuery} />
			<View style={styles.mapStandIn}>
				<View style={styles.buttons}>
					{(['explore', 'my-location', 'touch-app'] as const).map(icon => (
						<View key={icon} style={[styles.button, { backgroundColor: theme.screen.background }]}>
							<MaterialIcons name={icon} size={26} color={theme.screen.icon} />
						</View>
					))}
				</View>
				{query.trim() !== '' && <MapSearchResults results={results} onSelect={() => setQuery('')} />}
			</View>
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
	},
	mapStandIn: {
		height: 480,
		backgroundColor: '#dfe6d8',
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
