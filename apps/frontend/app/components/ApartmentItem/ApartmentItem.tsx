import { Text, TouchableOpacity, View } from 'react-native';
import React, { memo } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { isWeb } from '@/constants/Constants';
import { excerpt, getImageUrl } from '@/constants/HelperFunctions';
import { BuildingItemProps } from './types';
import styles from './styles';
import { myContrastColor } from '@/helper/ColorHelper';
import { TranslationKeys } from '@/locales/keys';
import CardWithText from '../CardWithText/CardWithText';
import DistanceBadge from '../DistanceBadge/DistanceBadge';
import useMyScrollviewModalApartmentAvailableFrom from '@/hooks/useMyScrollviewModalApartmentAvailableFrom';
import useApartmentDetailsModal from '@/hooks/useApartmentDetailsModal';

const ApartmentItem: React.FC<BuildingItemProps> = ({
	apartment,
	onEditImage,
	openDistanceSheet,
	knownCardWidth,
	housingAreaColor,
	defaultImage,
	theme,
	translate,
	isManagement,
	mode
}) => {
	const { openApartmentDetailsModal } = useApartmentDetailsModal();
	const { openApartmentAvailableFromModal } = useMyScrollviewModalApartmentAvailableFrom();

	const contrastColor = myContrastColor(housingAreaColor || theme.primary, theme, mode === 'dark');

	const handleNavigation = (id: string) => {
		openApartmentDetailsModal(id);
	};


	return (
			<CardWithText
				{...{}}
				onPress={() => handleNavigation(apartment?.id)}
				imageSource={
					apartment?.image || apartment?.image_remote_url
						? {
							uri: apartment?.image_remote_url || getImageUrl(apartment?.image),
						}
						: { uri: defaultImage }
				}
				containerStyle={{
					...styles.card,
					width: '100%',
					backgroundColor: theme.card.background,
					flex: 1,
				}}
				// Square image like the food cards (also the placeholder logo)
				aspectRatio={1}
				imageContainerStyle={{
					...styles.imageContainer,
					height: '100%',
				}}
				contentStyle={{
					...styles.cardContent,
					paddingHorizontal: 5,
					flex: 1,
					justifyContent: 'center'
				}}
				borderColor={housingAreaColor}
				knownCardWidth={knownCardWidth}
				imageChildren={
					<>
						{apartment?.available_from && (
							<TouchableOpacity
								style={{
									...styles.freeBadge,
									backgroundColor: housingAreaColor,
								}}
								onPress={() => openApartmentAvailableFromModal(apartment.available_from as string)}
							>
								<MaterialCommunityIcons name="door-open" size={20} color={contrastColor} />
								<Text style={{ ...styles.freeBadgeText, color: contrastColor }}>{translate(TranslationKeys.free_rooms)}</Text>
							</TouchableOpacity>
						)}
						{isManagement && (
							<TouchableOpacity
								style={styles.editImageButton}
								onPress={() => {
									onEditImage?.(apartment);
								}}
							>
								<MaterialCommunityIcons name="image-edit" size={20} color="white" />
							</TouchableOpacity>
						)}
						{/* Same badge and place as on the campus cards: bottom right corner of the image */}
						<View style={styles.distanceActions}>
							<DistanceBadge
								distance={apartment?.distance}
								backgroundColor={housingAreaColor || theme.primary}
								textColor={contrastColor}
								onLongPress={openDistanceSheet}
							/>
						</View>
					</>
				}
			>
				<Text style={{ ...styles.campusName, color: theme.screen.text }}>{isWeb ? excerpt(apartment?.alias, 70) : excerpt(apartment?.alias, 40)}</Text>
			</CardWithText>
	);
};

const arePropsEqual = (prevProps: BuildingItemProps, nextProps: BuildingItemProps) => {
	return (
		prevProps.apartment?.id === nextProps.apartment?.id &&
		prevProps.apartment?.distance === nextProps.apartment?.distance &&
		prevProps.apartment?.alias === nextProps.apartment?.alias &&
		prevProps.apartment?.available_from === nextProps.apartment?.available_from &&
		prevProps.apartment?.image === nextProps.apartment?.image &&
		prevProps.housingAreaColor === nextProps.housingAreaColor &&
		prevProps.knownCardWidth === nextProps.knownCardWidth &&
		prevProps.theme === nextProps.theme &&
		prevProps.isManagement === nextProps.isManagement &&
		prevProps.mode === nextProps.mode
	);
};

export default memo(ApartmentItem, arePropsEqual);
