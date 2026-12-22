import React, { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useDispatch } from 'react-redux';
import { interpolateTranslation } from 'repo-depkit-common';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import { getSettingsGroupPosition } from '@/components/SettingsGroupRows';
import SettingsList from '@/components/SettingsList';
import { nutritionLabels } from '@/constants/Constants';
import { CalorieCounterHelper, CalorieCounterNutrient, CalorieCounterNutrients } from '@/helper/CalorieCounterHelper';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import useToast from '@/hooks/useToast';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';
import { ADD_CALORIE_COUNTER_ENTRY } from '@/redux/Types/types';

const PORTION_LABELS: Record<number, string> = { 0.5: '½', 1: '1', 1.5: '1½', 2: '2' };

export const formatPortions = (portions: number): string => PORTION_LABELS[portions] ?? String(portions).split('.').join(',');

/** The portions to choose from, as sheet content: when adding a food and when changing an entry. */
export const PortionOptions: React.FC<{ nutrients: CalorieCounterNutrients; selected?: number; onSelect: (portions: number) => void }> = ({ nutrients, selected, onSelect }) => {
	const { theme } = useTheme();
	const options = CalorieCounterHelper.PORTION_OPTIONS;
	const energy = nutrients.calories_kcal;
	return (
		<View>
			{options.map((portions, index) => (
				<SettingsList
					key={portions}
					title={formatPortions(portions)}
					value={energy === undefined ? undefined : CalorieCounterHelper.formatAmount('calories_kcal', energy * portions)}
					leftIcon={<MaterialCommunityIcons name="silverware-fork-knife" size={20} color={theme.screen.text} />}
					iconBackgroundColor="transparent"
					rightIcon={<MaterialCommunityIcons name={selected === portions ? 'check' : 'plus'} size={20} color={theme.screen.text} />}
					handleFunction={() => onSelect(portions)}
					groupPosition={getSettingsGroupPosition(index, options.length)}
				/>
			))}
		</View>
	);
};

export type CalorieCounterFood = { id?: string; name?: string | null; /** Day of the offer */ date?: string | null; foodoffer_id?: string | null; canteen_id?: string | null; canteen_name?: string | null };

type CalorieCounterFoodRowsProps = {
	food: CalorieCounterFood;
	nutrients: CalorieCounterNutrients;
	/** The ids of the attributes the nutrients come from */
	attributeIds: Partial<Record<CalorieCounterNutrient, string>>;
};

/** Below the nutrients of a food: what the percentages mean and the way to the calorie counter. Adding the food as eaten only once the counter is on. */
const CalorieCounterFoodRows: React.FC<CalorieCounterFoodRowsProps> = ({ food, nutrients, attributeIds }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const toast = useToast();
	const { show, close, closeAll } = useMyScrollViewModal();
	const calorieCounter = useAppSelector(state => state.calorieCounter);
	const { entries, isEnabled } = calorieCounter;
	const dailyEnergyKcal = CalorieCounterHelper.getActiveDailyEnergy(calorieCounter);
	const canAddFood = isEnabled && Boolean(food.name);

	const eatenToday = CalorieCounterHelper.sum(CalorieCounterHelper.getEntriesOfDay(entries, CalorieCounterHelper.getToday()), 'calories_kcal');
	const eatenOfTotal = isEnabled
		? interpolateTranslation(translate(TranslationKeys.calorie_counter_amount_of_total), {
				amount: CalorieCounterHelper.formatAmount('calories_kcal', eatenToday),
				total: CalorieCounterHelper.formatAmount('calories_kcal', CalorieCounterHelper.getDailyAmount('calories_kcal', dailyEnergyKcal)),
			})
		: undefined;
	const hint = dailyEnergyKcal === null ? translate(TranslationKeys.calorie_counter_reference_hint) : interpolateTranslation(translate(TranslationKeys.calorie_counter_own_requirement_hint), { amount: CalorieCounterHelper.formatAmount('calories_kcal', dailyEnergyKcal) });
	const foodName = food.name;

	const addFood = useCallback(
		(portions: number) => {
			if (!foodName) {
				return;
			}
			dispatch({
				type: ADD_CALORIE_COUNTER_ENTRY,
				payload: CalorieCounterHelper.createEntry({
					date: CalorieCounterHelper.getDayForOffer(food.date),
					name: foodName,
					portions,
					nutrients,
					nutrient_sources: CalorieCounterHelper.createNutrientSources(nutrients, nutrient => translate(nutritionLabels[nutrient] as TranslationKeys), attributeIds),
					...(food.id ? { food_id: food.id } : {}),
					...(food.foodoffer_id ? { foodoffer_id: food.foodoffer_id } : {}),
					...(food.canteen_id ? { canteen_id: food.canteen_id } : {}),
					...(food.canteen_name ? { canteen_name: food.canteen_name } : {}),
				}),
			});
			close();
			toast(translate(TranslationKeys.calorie_counter_added), 'success');
		},
		[attributeIds, close, dispatch, food, foodName, nutrients, toast, translate]
	);

	const openPortions = useCallback(() => {
		show({ title: translate(TranslationKeys.calorie_counter_portions), children: <PortionOptions nutrients={nutrients} onSelect={addFood} /> });
	}, [addFood, nutrients, show, translate]);

	const openCalorieCounter = useCallback(() => {
		closeAll();
		router.navigate('/calorie-counter');
	}, [closeAll]);

	return (
		<View>
			<Text style={[styles.hint, { color: theme.screen.text }]}>{hint}</Text>
			{canAddFood ? (
				<SettingsList
					nativeID="calorie-counter-add-food"
					title={translate(TranslationKeys.calorie_counter_add_food)}
					leftIcon={<MaterialCommunityIcons name="silverware-fork-knife" size={18} color={theme.screen.text} />}
					iconBackgroundColor="transparent"
					rightIcon={<MaterialCommunityIcons name="plus" size={20} color={theme.screen.text} />}
					handleFunction={openPortions}
					groupPosition="top"
				/>
			) : null}
			<SettingsList
				title={translate(TranslationKeys.calorie_counter)}
				value={eatenOfTotal}
				leftIcon={<MaterialCommunityIcons name="fire" size={18} color={theme.screen.text} />}
				iconBackgroundColor="transparent"
				rightIcon={<MaterialCommunityIcons name="chevron-right" size={20} color={theme.screen.text} />}
				handleFunction={openCalorieCounter}
				groupPosition={canAddFood ? 'bottom' : 'single'}
			/>
		</View>
	);
};

const styles = StyleSheet.create({
	hint: { fontSize: 13, lineHeight: 18, opacity: 0.7, paddingHorizontal: 10, paddingVertical: 10 },
});

export default CalorieCounterFoodRows;
