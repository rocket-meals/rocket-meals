import React, { forwardRef, useEffect } from 'react';
import type BottomSheet from '@gorhom/bottom-sheet';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { Image, Text, View } from 'react-native';
import { CollectibleAt } from 'repo-depkit-common';
import BaseBottomSheet from '../BaseBottomSheet';
import CollectibleSpot from '../CollectibleItem/CollectibleSpot';
import MyMarkdownProjectColored from '@/components/MyMarkdownProjectColored';
import styles from './styles';
import { isWeb } from '@/constants/Constants';
import { getFileImageUrl } from '@/constants/HelperFunctions';
import { getDescriptionFromTranslation, getTextFromTranslation } from '@/helper/resourceHelper';
import { useTheme } from '@/hooks/useTheme';
import { RootState } from '@/redux/reducer';
import { useAppSelector } from '@/redux/hooks';
import { trackMarkingDetailsOpened } from '@/helper/AppUsageEventHelper';

export interface MarkingBottomSheetProps {
        onClose: () => void;
}

export const MarkingContent: React.FC = () => {
	const { theme } = useTheme();
	const { markingDetails } = useAppSelector((state: RootState) => state.food);
	const { language } = useAppSelector((state: RootState) => state.settings);
	const description = getDescriptionFromTranslation(markingDetails?.translations, language);
	const markingId = markingDetails?.id;

	// Anonymous usage event, once per opened marking.
	useEffect(() => {
		if (markingId) {
			void trackMarkingDetailsOpened({ markingId: String(markingId), markingName: markingDetails?.alias ?? markingDetails?.external_identifier ?? null });
		}
		// Only when another marking is opened, not when its data is refreshed.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [markingId]);

	let markingImageBorderRadius = 0;
	if (markingDetails?.background_color) {
		markingImageBorderRadius = 8;
	} else if (markingDetails?.hide_border) {
		markingImageBorderRadius = 5;
	}

	return (
		<>
			<View
				style={{
					...styles.sheetHeader,
					paddingRight: isWeb ? 10 : 0,
					paddingTop: isWeb ? 10 : 0,
				}}
			>
				<View />
				<Text
					style={{
						...styles.sheetHeading,
						maxWidth: '70%',
						textAlign: 'center',
						color: theme.sheet.text,
					}}
				>
					{getTextFromTranslation(markingDetails?.translations, language) || markingDetails?.external_identifier || ''}
				</Text>
			</View>
			<View style={{ ...styles.menuContainer, width: isWeb ? '90%' : '100%' }}>
				<View style={styles.imageContainer}>
					<Image
						source={{
							uri: markingDetails?.image_remote_url || getFileImageUrl(markingDetails?.image) || undefined,
						}}
						style={{
							...styles.image,
							backgroundColor: markingDetails?.background_color ? markingDetails?.background_color : 'transparent',
							borderRadius: markingImageBorderRadius,
						}}
						resizeMode="contain"
					/>
				</View>
				<MyMarkdownProjectColored content={description} />
				<CollectibleSpot collectibleKey={CollectibleAt.collectible_at_markings_details} />
			</View>
		</>
	);
};

const MarkingBottomSheet = forwardRef<BottomSheet, MarkingBottomSheetProps>(({ onClose }, ref) => {
	const { theme } = useTheme();

        return (
                <BaseBottomSheet ref={ref} index={-1} backgroundStyle={{ backgroundColor: theme.sheet.sheetBg }} enablePanDownToClose handleComponent={null} onClose={onClose}>
                        <BottomSheetScrollView style={styles.sheetView} contentContainerStyle={styles.contentContainer}>
                                <MarkingContent />
                        </BottomSheetScrollView>
                </BaseBottomSheet>
        );
});

export default MarkingBottomSheet;
