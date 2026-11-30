import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getDistanceUnit } from '@/helper/distanceHelper';
import useMyScrollviewModalDistanceInformation from '@/hooks/useMyScrollviewModalDistanceInformation';

type DistanceBadgeProps = {
	distance: number | null | undefined;
	backgroundColor?: string;
	textColor: string;
	onLongPress?: () => void;
};

/**
 * Distance on the image of a campus or housing card: tap opens the explanation, long press the
 * sheet to change the reference point. Renders nothing without a reference point (no canteen chosen
 * yet, no location), "NaN m" otherwise. The card places it in the bottom right corner of the image.
 */
const DistanceBadge: React.FC<DistanceBadgeProps> = ({ distance, backgroundColor, textColor, onLongPress }) => {
	const { openDistanceInformationModal } = useMyScrollviewModalDistanceInformation();
	if (!Number.isFinite(distance)) {
		return null;
	}
	return (
		<TouchableOpacity style={[styles.badge, { backgroundColor }]} onPress={openDistanceInformationModal} onLongPress={onLongPress}>
			<MaterialCommunityIcons name="map-marker-distance" size={20} color={textColor} />
			<Text style={[styles.text, { color: textColor }]}>{getDistanceUnit(distance as number)}</Text>
		</TouchableOpacity>
	);
};

const styles = StyleSheet.create({
	badge: {
		borderRadius: 8,
		flexDirection: 'row',
		justifyContent: 'center',
		alignItems: 'center',
		gap: 10,
		paddingVertical: 5,
		paddingHorizontal: 10,
	},
	text: {
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
	},
});

export default DistanceBadge;
