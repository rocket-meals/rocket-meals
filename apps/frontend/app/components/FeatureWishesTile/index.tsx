import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { MaterialCommunityIcons, Octicons } from '@expo/vector-icons';
import { FeatureWishHelper, interpolateTranslation } from 'repo-depkit-common';
import SettingsList from '@/components/SettingsList';
import { useFeatureWishesModal } from '@/components/FeatureWishes/useFeatureWishesModal';
import { useFeatureWishesMode } from '@/hooks/useFeatureWishesMode';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import CardDimensionHelper from '@/helper/CardDimensionHelper';
import { TranslationKeys } from '@/locales/keys';
import { FeatureWishesHelper } from '@/redux/actions/FeatureWishes/FeatureWishes';

/**
 * "Which feature are you missing?" above the food offers, right below the news cards of "foodoffers_top". Hidden
 * when the app settings do not allow submitting wishes, and for 30 days after it was hidden with the
 * former "Hide" button. Same row as the news cards of the food offers: the primary colour as accent
 * on the left and the side spacing of the food cards.
 */
const FeatureWishesTile: React.FC = () => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const { primaryColor } = useAppSelector(state => state.settings);
	const { width: screenWidth } = useWindowDimensions();
	const mode = useFeatureWishesMode();
	const tileHiddenAt = useAppSelector(state => state.settings.featureWishesLocal?.tileHiddenAt ?? null);
	const mayVote = FeatureWishHelper.mayVote(mode);
	const tileVisible = FeatureWishHelper.maySubmit(mode) && !FeatureWishHelper.isTileHidden(tileHiddenAt, new Date());
	const [publishedCount, setPublishedCount] = useState(0);

	// The number of published wishes shows that the tile is not only a form: the wishes of others can be read and liked too.
	useEffect(() => {
		if (!tileVisible || !mayVote) {
			setPublishedCount(0);
			return;
		}
		let active = true;
		new FeatureWishesHelper()
			.fetchPublishedCount()
			.then(count => {
				if (active) setPublishedCount(count);
			})
			.catch(error => console.error('Could not count the published feature wishes', error));
		return () => {
			active = false;
		};
	}, [tileVisible, mayVote]);

	const subtitle = useMemo(() => {
		if (publishedCount <= 0) {
			return undefined;
		}
		const key = publishedCount === 1 ? TranslationKeys.feature_wishes_tile_count_one : TranslationKeys.feature_wishes_tile_count;
		return interpolateTranslation(translate(key), { count: String(publishedCount) });
	}, [publishedCount, translate]);
	const { openFeatureWishesModal } = useFeatureWishesModal();

	if (!tileVisible) {
		return null;
	}

	return (
		<View style={[styles.container, { paddingHorizontal: CardDimensionHelper.getItemGap(screenWidth) }]}>
			<SettingsList iconBgColor={primaryColor} accentColor={primaryColor} leftIcon={<MaterialCommunityIcons name="lightbulb-on-outline" size={24} color={theme.screen.icon} />} label={translate(TranslationKeys.feature_wishes_tile_title)} value={subtitle} rightIcon={<Octicons name="chevron-right" size={24} color={theme.screen.icon} />} handleFunction={openFeatureWishesModal} groupPosition="single" />
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
		marginVertical: 12,
	},
});

export default FeatureWishesTile;
