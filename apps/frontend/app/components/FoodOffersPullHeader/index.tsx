import React, { useCallback } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons, MaterialIcons, Octicons } from '@expo/vector-icons';
import { addDays, format, parse } from 'date-fns';
import { useDispatch } from 'react-redux';
import SettingsList from '@/components/SettingsList/SettingsList';
import { isWeb } from '@/constants/Constants';
import useMyScrollviewModalDatePicker from '@/hooks/useMyScrollviewModalDatePicker';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';
import { SET_SELECTED_DATE } from '@/redux/Types/types';

const DATE_FORMAT = 'yyyy-MM-dd';
const DISPLAY_DATE_FORMAT = 'dd.MM.yyyy';
const DAYS_PER_WEEK = 7;

interface FoodOffersPullHeaderViewProps {
	/** First day of the list, `yyyy-MM-dd`. */
	startDate: string;
	onSelectStartDate: (date: string) => void;
	onOpenDatePicker: () => void;
	/** The browser has no pull to refresh, so the hint only shows in the native apps. */
	showPullHint?: boolean;
	onLayout?: (event: LayoutChangeEvent) => void;
}

/** What scrolling up in the food offers list reveals above the first day, before a further pull reloads. */
export const FoodOffersPullHeaderView: React.FC<FoodOffersPullHeaderViewProps> = ({ startDate, onSelectStartDate, onOpenDatePicker, showPullHint = !isWeb, onLayout }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const primaryColor = useAppSelector((state) => state.settings.primaryColor);
	const foodsAreaColor = useAppSelector((state) => state.settings.appSettings?.foods_area_color) || primaryColor;

	const firstDay = parse(startDate, DATE_FORMAT, new Date());
	const previousWeek = addDays(firstDay, -DAYS_PER_WEEK);
	const chevron = <Octicons name="chevron-right" size={20} color={theme.screen.icon} />;

	return (
		<View style={styles.container} onLayout={onLayout} nativeID="food-offers-pull-header">
			{showPullHint && (
				<View style={styles.hint}>
					<MaterialCommunityIcons name="arrow-down" size={18} color={theme.screen.text} />
					<Text style={[styles.hintText, { color: theme.screen.text }]}>{translate(TranslationKeys.foodoffers_pull_further_to_reload)}</Text>
				</View>
			)}
			<SettingsList
				iconBgColor={foodsAreaColor}
				leftIcon={<MaterialCommunityIcons name="calendar-arrow-left" size={20} />}
				title={translate(TranslationKeys.foodoffers_load_previous_week)}
				value={format(previousWeek, DISPLAY_DATE_FORMAT)}
				rightIcon={chevron}
				onPress={() => onSelectStartDate(format(previousWeek, DATE_FORMAT))}
				groupPosition="top"
				showSeparator
			/>
			<SettingsList
				iconBgColor={foodsAreaColor}
				leftIcon={<MaterialIcons name="calendar-month" size={20} />}
				title={translate(TranslationKeys.foodoffers_select_start_date)}
				value={format(firstDay, DISPLAY_DATE_FORMAT)}
				rightIcon={chevron}
				onPress={onOpenDatePicker}
				groupPosition="bottom"
				showSeparator={false}
			/>
		</View>
	);
};

const FoodOffersPullHeader: React.FC<{ startDate: string; onLayout: (event: LayoutChangeEvent) => void }> = ({ startDate, onLayout }) => {
	const dispatch = useDispatch();
	const { openDatePickerModal } = useMyScrollviewModalDatePicker();
	const onSelectStartDate = useCallback((date: string) => {
		dispatch({ type: SET_SELECTED_DATE, payload: date });
	}, [dispatch]);

	return (
		<FoodOffersPullHeaderView
			startDate={startDate}
			onSelectStartDate={onSelectStartDate}
			onOpenDatePicker={() => openDatePickerModal({ updateGlobal: true })}
			onLayout={onLayout}
		/>
	);
};

const styles = StyleSheet.create({
	container: { width: '100%', paddingHorizontal: 10, paddingVertical: 12 },
	hint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingBottom: 12 },
	hintText: { fontSize: 14, fontFamily: 'Poppins_400Regular', flexShrink: 1, textAlign: 'center' },
});

export default FoodOffersPullHeader;
