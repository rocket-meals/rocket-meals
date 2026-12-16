import React, { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { DatabaseTypes } from 'repo-depkit-common';
import SettingsList from '@/components/SettingsList/SettingsList';
import MyImage from '@/components/MyImage';
import { getImageUrl } from '@/constants/HelperFunctions';
import { useTheme } from '@/hooks/useTheme';

const IMAGE_SIZE = 40;
const IMAGE_REQUEST_SIZE = 128;

interface MapSearchResultsProps {
	results: DatabaseTypes.Buildings[];
	onSelect: (building: DatabaseTypes.Buildings) => void;
}

function getGroupPosition(index: number, total: number): 'single' | 'top' | 'bottom' | 'middle' {
	if (total === 1) return 'single';
	if (index === 0) return 'top';
	if (index === total - 1) return 'bottom';
	return 'middle';
}

function getBuildingImageUrl(building: DatabaseTypes.Buildings): string | null {
	if (building.image_remote_url) return building.image_remote_url;
	const imageId = typeof building.image === 'string' ? building.image : building.image?.id;
	return imageId ? getImageUrl(imageId, IMAGE_REQUEST_SIZE) : null;
}

/**
 * Search results of the map: a floating card above the map and its buttons, one row per building
 * with a small image (the app icon when the building has none).
 */
const MapSearchResults = ({ results, onSelect }: MapSearchResultsProps) => {
	const { theme } = useTheme();
	if (results.length === 0) return null;

	return (
		<View style={[styles.container, { backgroundColor: theme.screen.background }]}>
			<ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
				{results.map((building, index) => (
					<SettingsList key={building.id ?? index} title={building.alias ?? ''} titleNumberOfLines={2} onPress={() => onSelect(building)} showSeparator={index < results.length - 1} groupPosition={getGroupPosition(index, results.length)} leftIconComponent={<MyImage style={styles.image} remote_image_url={getBuildingImageUrl(building)} accessibilityLabel={building.alias ?? undefined} contentFit="cover" />} rightIcon={<MaterialIcons name="chevron-right" size={22} color={theme.screen.icon} />} />
				))}
			</ScrollView>
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		position: 'absolute',
		top: 8,
		left: 12,
		right: 12,
		maxHeight: '60%',
		borderRadius: 12,
		overflow: 'hidden',
		// Above the map buttons on the right (zIndex 20)
		zIndex: 30,
		elevation: 30,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.25,
		shadowRadius: 6,
	},
	image: {
		width: IMAGE_SIZE,
		height: IMAGE_SIZE,
		borderRadius: 8,
		marginRight: 12,
	},
});

export default memo(MapSearchResults);
