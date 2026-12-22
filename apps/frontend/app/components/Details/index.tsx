import { Text, View } from 'react-native';
import LoadingIndicator from '@/components/LoadingIndicator/LoadingIndicator';
import React from 'react';
import styles from './styles';
import { useTheme } from '@/hooks/useTheme';
import FoodLabelingInfo from '../FoodLabelingInfo';
import { useAppSelector } from '@/redux/hooks';
import { getFoodAttributesTranslation } from '@/helper/resourceHelper';
import { useLanguage } from '@/hooks/useLanguage';
import { DetailsProps } from './types';
import AttributeItem from './AttributeItem';
import { TranslationKeys } from '@/locales/keys';
import CollectibleSpot from '@/components/CollectibleItem/CollectibleSpot';
import { CollectibleAt } from 'repo-depkit-common';
import SettingsGroupTitle from '@/components/SettingsGroupTitle';
import CalorieCounterFoodRows from '@/components/CalorieCounterFoodRows';
import { CalorieCounterHelper } from '@/helper/CalorieCounterHelper';
const Details: React.FC<DetailsProps> = ({ groupedAttributes, loading, food }) => {
	const { translate } = useLanguage();
	const { theme } = useTheme();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	const appSettings = useAppSelector(state => state.settings.appSettings);
	const language = useAppSelector(state => state.settings.language);

	const foods_area_color = appSettings?.foods_area_color ? appSettings?.foods_area_color : primaryColor;

	return (
		<View style={styles.container}>
			<Text style={[styles.heading, { color: theme.screen.text }]}>{translate(TranslationKeys.food_data)}</Text>

			{loading ? (
				<View style={styles.loadingContainer}>
					<LoadingIndicator size={30} color={theme.screen.text} />
				</View>
			) : (
				groupedAttributes?.map((item: any) => {
					const title = item?.translations ? getFoodAttributesTranslation(item?.translations, language) : '';
					const attributeItems =
						item?.attributes?.filter((attr: any) => {
							const status = attr?.food_attribute?.status;
							if (status !== 'published') {
								return false;
							}
							const label = attr?.food_attribute?.translations ? getFoodAttributesTranslation(attr?.food_attribute?.translations, language) : '';
							const hasValue = attr?.number_value !== null && attr?.number_value !== undefined ? true : Boolean(attr?.string_value);
							return Boolean(label || hasValue);
						}) || [];

					if (!attributeItems.length && !title) {
						return null;
					}

					const nutrients = CalorieCounterHelper.getNutrientsOfAttributes(attributeItems);

					return (
						<View style={styles.groupedAttributes} key={item?.id}>
							{title ? <SettingsGroupTitle>{title}</SettingsGroupTitle> : null}
							<View style={styles.attributeList}>
								{attributeItems.map((attribute: any, index: number) => {
									let groupPosition: 'single' | 'top' | 'bottom' | 'middle';
									if (attributeItems.length === 1) {
										groupPosition = 'single';
									} else if (index === 0) {
										groupPosition = 'top';
									} else if (index === attributeItems.length - 1) {
										groupPosition = 'bottom';
									} else {
										groupPosition = 'middle';
									}
									return (
										<AttributeItem
											key={attribute?.id ?? `${item?.id}-${index}`}
											attr={attribute}
											groupPosition={groupPosition}
										/>
									);
								})}
							</View>
							{food && nutrients.calories_kcal !== undefined ? <CalorieCounterFoodRows food={food} nutrients={nutrients} attributeIds={CalorieCounterHelper.getAttributeIds(attributeItems)} /> : null}
						</View>
					);
				})
			)}
			<FoodLabelingInfo textStyle={styles.body1} backgroundColor={foods_area_color} />
			<CollectibleSpot collectibleKey={CollectibleAt.collectible_at_foodoffers_details_nutritions} />
		</View>
	);
};

export default Details;
