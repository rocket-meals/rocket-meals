import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FontAwesome6, MaterialCommunityIcons } from '@expo/vector-icons';
import { useDispatch } from 'react-redux';
import { buildJsonExportFilename, pickJsonFromFile, saveJsonToFile, SettingsListProgress } from 'repo-depkit-common-ui';
import { interpolateTranslation, StringHelper } from 'repo-depkit-common';
import { formatPortions, PortionOptions } from '@/components/CalorieCounterFoodRows';
import CalorieCounterOnlineRows from '@/components/CalorieCounterOnlineRows';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import ProjectButton from '@/components/ProjectButton';
import { getSettingsGroupPosition } from '@/components/SettingsGroupRows';
import SettingsGroupTitle from '@/components/SettingsGroupTitle';
import SettingsList from '@/components/SettingsList';
import { SettingsListTextInputField } from '@/components/SettingsListTextInput';
import { nutritionLabels } from '@/constants/Constants';
import { CALORIE_COUNTER_NUTRIENTS, CalorieCounterEntry, CalorieCounterHelper, CalorieCounterNutrient, CalorieCounterNutrients, DailyEnergyNotice } from '@/helper/CalorieCounterHelper';
import { CalorieCounterOnlineHelper } from '@/helper/CalorieCounterOnlineHelper';
import { CommonSystemActionHelper } from '@/helper/SystemActionHelper';
import { useCalorieCounterProfileId } from '@/hooks/useCalorieCounterSync';
import { useLanguage } from '@/hooks/useLanguage';
import useMyScrollviewModalDatePicker from '@/hooks/useMyScrollviewModalDatePicker';
import useSetPageTitle from '@/hooks/useSetPageTitle';
import { useTheme } from '@/hooks/useTheme';
import useToast from '@/hooks/useToast';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';
import { ADD_CALORIE_COUNTER_ENTRY, CLEAR_CALORIE_COUNTER, IMPORT_CALORIE_COUNTER, REMOVE_CALORIE_COUNTER_ENTRY, SET_CALORIE_COUNTER_DAILY_ENERGY, SET_CALORIE_COUNTER_ENABLED, UPDATE_CALORIE_COUNTER_ENTRY } from '@/redux/Types/types';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const EXPORT_FILE_NAME = 'calorie-counter';

/** Advice on eating disorders of the German Federal Institute of Public Health (BIÖG). */
const HELPLINE_NUMBER = '0221 892031';
const HELPLINE_WEBSITE = 'essstoerungen.bioeg.de';

// Same icons as the attributes have on the server. Carbohydrates use the wheat of another icon set.
const NUTRIENT_ICONS: Record<Exclude<CalorieCounterNutrient, 'carbohydrate_g'>, IconName> = {
	calories_kcal: 'fire',
	fat_g: 'water',
	saturated_fat_g: 'water-circle',
	sugar_g: 'cupcake',
	protein_g: 'fish',
	salt_g: 'grain',
};

const NutrientIcon: React.FC<{ nutrient: CalorieCounterNutrient }> = ({ nutrient }) => {
	const { theme } = useTheme();
	if (nutrient === 'carbohydrate_g') {
		return <FontAwesome6 name="wheat-awn" size={18} color={theme.screen.text} />;
	}
	return <MaterialCommunityIcons name={NUTRIENT_ICONS[nutrient]} size={20} color={theme.screen.text} />;
};

const getNutrientLabelKey = (nutrient: CalorieCounterNutrient) => nutritionLabels[nutrient] as TranslationKeys;

/** Sheet content for an own entry: a name and the energy, the other nutrients are optional. */
const OwnEntryForm: React.FC<{ onSave: (name: string, nutrients: CalorieCounterNutrients) => void }> = ({ onSave }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const [name, setName] = useState('');
	const [texts, setTexts] = useState<Partial<Record<CalorieCounterNutrient, string>>>({});

	const filled = CALORIE_COUNTER_NUTRIENTS.filter(nutrient => (texts[nutrient] ?? '').trim() !== '');
	const values = filled.map(nutrient => ({ nutrient, value: CalorieCounterHelper.parseNumberInput(texts[nutrient] ?? '') }));
	const canSave = name.trim() !== '' && filled.includes('calories_kcal') && values.every(({ value }) => value !== null);

	const save = () => {
		if (!canSave) {
			return;
		}
		const nutrients: CalorieCounterNutrients = {};
		for (const { nutrient, value } of values) {
			if (value !== null) {
				nutrients[nutrient] = value;
			}
		}
		onSave(name.trim(), nutrients);
	};

	return (
		<View style={styles.form}>
			<SettingsListTextInputField placeholder={translate(TranslationKeys.calorie_counter_entry_name)} value={name} onChangeText={setName} autoCapitalize="sentences" />
			{CALORIE_COUNTER_NUTRIENTS.map(nutrient => {
				const isEnergy = nutrient === 'calories_kcal';
				const label = `${translate(getNutrientLabelKey(nutrient))} (${isEnergy ? 'kcal' : 'g'})`;
				return (
					<View key={nutrient} style={styles.formField}>
						<Text style={{ color: theme.sheet.text }}>{isEnergy ? label : `${label}, ${translate(TranslationKeys.optional).toLowerCase()}`}</Text>
						<SettingsListTextInputField placeholder="0" value={texts[nutrient] ?? ''} onChangeText={text => setTexts(current => ({ ...current, [nutrient]: text }))} keyboardType="decimal-pad" />
					</View>
				);
			})}
			<ProjectButton text={translate(TranslationKeys.save)} onPress={save} style={{ marginVertical: 8, opacity: canSave ? 1 : 0.5 }} />
		</View>
	);
};

const formatEnergy = (value: number) => CalorieCounterHelper.formatAmount('calories_kcal', value);

const parseDailyEnergy = (text: string): number | null => {
	// A thousands separator typed along ("2.200") is dropped, there are no decimals here
	const value = CalorieCounterHelper.parseNumberInput(StringHelper.replaceAllLiteralWithOptions({ str: text, find: '.', replace: '' }));
	return CalorieCounterHelper.isValidDailyEnergy(value) ? value : null;
};

/** A calm note about an own energy per day. A very low one comes with the way to somebody to talk to. */
const DailyEnergyNoticeBox: React.FC<{ notice: DailyEnergyNotice }> = ({ notice }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const icon = (name: IconName) => <MaterialCommunityIcons name={name} size={20} color={theme.screen.text} />;
	const texts: Record<DailyEnergyNotice, string> = {
		low: interpolateTranslation(translate(TranslationKeys.calorie_counter_notice_low), {
			women: formatEnergy(CalorieCounterHelper.GUIDING_ENERGY_KCAL.women),
			men: formatEnergy(CalorieCounterHelper.GUIDING_ENERGY_KCAL.men),
		}),
		very_low: translate(TranslationKeys.calorie_counter_notice_very_low),
		high: translate(TranslationKeys.calorie_counter_notice_high),
	};
	return (
		<View style={styles.noticeContainer} nativeID={`calorie-counter-notice-${notice}`}>
			<View style={[styles.notice, { backgroundColor: theme.screen.iconBg }]}>
				{icon('information-outline')}
				<Text style={[styles.noticeText, { color: theme.screen.text }]}>{texts[notice]}</Text>
			</View>
			{notice === 'very_low' ? (
				<View>
					<Text style={[styles.hint, { color: theme.screen.text }]}>{translate(TranslationKeys.calorie_counter_helpline_hint)}</Text>
					<SettingsList title={translate(TranslationKeys.calorie_counter_helpline)} value={HELPLINE_NUMBER} leftIcon={icon('phone')} iconBackgroundColor="transparent" rightIcon={icon('chevron-right')} handleFunction={() => void CommonSystemActionHelper.openExternalURL(`tel:${StringHelper.replaceAllLiteralWithOptions({ str: HELPLINE_NUMBER, find: ' ', replace: '' })}`)} groupPosition="top" />
					<SettingsList title={HELPLINE_WEBSITE} leftIcon={icon('web')} iconBackgroundColor="transparent" rightIcon={icon('open-in-new')} handleFunction={() => void CommonSystemActionHelper.openExternalURL(`https://${HELPLINE_WEBSITE}`, true)} groupPosition="bottom" />
				</View>
			) : null}
		</View>
	);
};

/** Sheet content to type an own energy per day. A very low or very high one has to be confirmed. */
const DailyEnergyForm: React.FC<{ initialValue: number; onSave: (value: number) => void }> = ({ initialValue, onSave }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const [text, setText] = useState(String(initialValue));
	const [isConfirming, setIsConfirming] = useState(false);
	const value = parseDailyEnergy(text);
	const notice = CalorieCounterHelper.getDailyEnergyNotice(value);

	const save = () => {
		if (value === null) {
			return;
		}
		if (notice === 'very_low' || notice === 'high') {
			setIsConfirming(true);
			return;
		}
		onSave(value);
	};

	if (isConfirming && value !== null && notice) {
		return (
			<View style={styles.form}>
				<Text style={[styles.dayText, { color: theme.sheet.text }]}>{formatEnergy(value)}</Text>
				<DailyEnergyNoticeBox notice={notice} />
				<ProjectButton text={translate(TranslationKeys.calorie_counter_choose_other_value)} onPress={() => setIsConfirming(false)} style={{ marginVertical: 0 }} />
				<TouchableOpacity onPress={() => onSave(value)} style={styles.cancel} accessibilityRole="button">
					<Text style={{ color: theme.sheet.text }}>{translate(TranslationKeys.calorie_counter_use_anyway)}</Text>
				</TouchableOpacity>
			</View>
		);
	}

	return (
		<View style={styles.form}>
			<SettingsListTextInputField placeholder={String(CalorieCounterHelper.REFERENCE_INTAKES.calories_kcal)} value={text} onChangeText={setText} keyboardType="number-pad" />
			<Text style={[styles.hint, { color: theme.sheet.text }]}>
				{interpolateTranslation(translate(TranslationKeys.calorie_counter_daily_requirement_hint), {
					min: formatEnergy(CalorieCounterHelper.MIN_DAILY_ENERGY_KCAL),
					max: formatEnergy(CalorieCounterHelper.MAX_DAILY_ENERGY_KCAL),
				})}
			</Text>
			{notice === 'low' ? <DailyEnergyNoticeBox notice={notice} /> : null}
			<ProjectButton text={translate(TranslationKeys.save)} onPress={save} style={{ marginVertical: 8, opacity: value === null ? 0.5 : 1 }} />
		</View>
	);
};

/** The energy per day with where it comes from, and a note when an own one is unusual. */
const DailyRequirement: React.FC<{ dailyEnergyKcal: number | null; onChange: (dailyEnergyKcal: number | null) => void }> = ({ dailyEnergyKcal, onChange }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const { show, close } = useMyScrollViewModal();
	const dailyEnergy = Math.round(CalorieCounterHelper.getDailyAmount('calories_kcal', dailyEnergyKcal));
	const notice = CalorieCounterHelper.getDailyEnergyNotice(dailyEnergyKcal);

	const openForm = () => {
		const save = (value: number) => {
			// The reference value again means: no own requirement
			onChange(value === CalorieCounterHelper.REFERENCE_INTAKES.calories_kcal ? null : value);
			close();
		};
		show({ title: `${translate(TranslationKeys.calorie_counter_energy_per_day)} (kcal)`, children: <DailyEnergyForm initialValue={dailyEnergy} onSave={save} /> });
	};

	return (
		<View>
			<SettingsGroupTitle>{translate(TranslationKeys.calorie_counter_daily_requirement)}</SettingsGroupTitle>
			<SettingsList
				nativeID="calorie-counter-daily-energy"
				title={translate(TranslationKeys.calorie_counter_energy_per_day)}
				value={formatEnergy(dailyEnergy)}
				leftIcon={<MaterialCommunityIcons name="fire" size={20} color={theme.screen.text} />}
				iconBackgroundColor="transparent"
				rightIcon={<MaterialCommunityIcons name="pencil" size={20} color={theme.screen.text} />}
				handleFunction={openForm}
				groupPosition="single"
			/>
			{dailyEnergyKcal === null ? <Text style={[styles.hint, { color: theme.screen.text }]}>{translate(TranslationKeys.calorie_counter_reference_origin)}</Text> : null}
			{notice ? <DailyEnergyNoticeBox notice={notice} /> : null}
		</View>
	);
};

/** Shown until the calorie counter is turned on: what it is for and the energy per day to start with. */
const CalorieCounterStart = () => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const savedDailyEnergyKcal = useAppSelector(state => state.calorieCounter.dailyEnergyKcal);
	const [dailyEnergyKcal, setDailyEnergyKcal] = useState(savedDailyEnergyKcal);

	const turnOn = () => {
		dispatch({ type: SET_CALORIE_COUNTER_DAILY_ENERGY, payload: dailyEnergyKcal });
		dispatch({ type: SET_CALORIE_COUNTER_ENABLED, payload: true });
	};

	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.scrollContent}>
			<View style={styles.content} nativeID="calorie-counter-start">
				<Text style={[styles.startText, { color: theme.screen.text }]}>{translate(TranslationKeys.calorie_counter_start_text)}</Text>
				<DailyRequirement dailyEnergyKcal={dailyEnergyKcal} onChange={setDailyEnergyKcal} />
				<ProjectButton text={translate(TranslationKeys.calorie_counter_turn_on)} onPress={turnOn} />
				<Text style={[styles.hint, { color: theme.screen.text }]}>{translate(TranslationKeys.calorie_counter_privacy_hint)}</Text>
			</View>
		</ScrollView>
	);
};

const CalorieCounterOverview = () => {
	const { theme } = useTheme();
	const { translate, language } = useLanguage();
	const dispatch = useDispatch();
	const toast = useToast();
	const { show, close } = useMyScrollViewModal();
	const { openDatePickerModal } = useMyScrollviewModalDatePicker();
	const calorieCounter = useAppSelector(state => state.calorieCounter);
	const { primaryColor, appSettings } = useAppSelector(state => state.settings);
	const accentColor = appSettings?.foods_area_color || primaryColor;
	const { entries, dailyEnergyKcal, online } = calorieCounter;
	const profileId = useCalorieCounterProfileId();

	// null follows the current day, also when the screen stays open over midnight
	const [selectedDay, setSelectedDay] = useState<string | null>(null);
	const today = CalorieCounterHelper.getToday();
	const day = selectedDay ?? today;
	const selectDay = useCallback((date: string) => setSelectedDay(date === CalorieCounterHelper.getToday() ? null : date), []);

	const dayEntries = CalorieCounterHelper.getEntriesOfDay(entries, day);
	// Rounded before the difference is taken, so eaten and left always add up to the total
	const energy = Math.round(CalorieCounterHelper.sum(dayEntries, 'calories_kcal'));
	const dailyEnergy = Math.round(CalorieCounterHelper.getDailyAmount('calories_kcal', dailyEnergyKcal));
	const isOverLimit = energy > dailyEnergy;

	const icon = (name: IconName) => <MaterialCommunityIcons name={name} size={20} color={theme.screen.text} />;

	const relativeDayKeys: Record<string, TranslationKeys> = {
		[CalorieCounterHelper.addDays(today, -1)]: TranslationKeys.yesterday,
		[today]: TranslationKeys.today,
		[CalorieCounterHelper.addDays(today, 1)]: TranslationKeys.tomorrow,
	};
	const relativeDayKey = relativeDayKeys[day];
	const dayDate = CalorieCounterHelper.parseDay(day);
	const dayName = relativeDayKey ? translate(relativeDayKey) : dayDate.toLocaleDateString(language, { weekday: 'long' });
	const dayLabel = `${dayName}, ${dayDate.toLocaleDateString(language, { day: '2-digit', month: '2-digit' })}`;

	const openEntry = (entry: CalorieCounterEntry) => {
		const changePortions = (portions: number) => {
			dispatch({ type: UPDATE_CALORIE_COUNTER_ENTRY, payload: { id: entry.id, portions } });
			close();
		};
		const remove = () => {
			dispatch({ type: REMOVE_CALORIE_COUNTER_ENTRY, payload: entry.id });
			close();
		};
		show({
			title: entry.name,
			children: (
				<View style={styles.sheet}>
					<Text style={{ color: theme.sheet.text }}>{translate(TranslationKeys.calorie_counter_portions)}</Text>
					<PortionOptions nutrients={entry.nutrients} selected={entry.portions} onSelect={changePortions} />
					<SettingsList title={translate(TranslationKeys.delete)} leftIcon={icon('trash-can-outline')} iconBackgroundColor="transparent" handleFunction={remove} groupPosition="single" />
				</View>
			),
		});
	};

	const openOwnEntry = () => {
		const save = (name: string, nutrients: CalorieCounterNutrients) => {
			dispatch({ type: ADD_CALORIE_COUNTER_ENTRY, payload: CalorieCounterHelper.createEntry({ date: day, name, portions: 1, nutrients }) });
			close();
		};
		show({ title: translate(TranslationKeys.calorie_counter_add_own_entry), children: <OwnEntryForm onSave={save} /> });
	};

	const saveFile = async (content: string, fileName: string, mimeType: string) => {
		try {
			const result = await saveJsonToFile(content, fileName, mimeType);
			if (result !== 'cancelled') {
				toast(translate(TranslationKeys.calorie_counter_exported), 'success');
			}
		} catch (error) {
			console.error('Exporting the calorie counter failed:', error);
			toast(translate(TranslationKeys.somethingWentWrong), 'error');
		}
	};

	const exportJson = () => saveFile(CalorieCounterHelper.exportToJson(calorieCounter), buildJsonExportFilename(EXPORT_FILE_NAME), 'application/json');
	const exportCsv = () => saveFile(CalorieCounterHelper.exportToCsv(calorieCounter), `${EXPORT_FILE_NAME}-${today}.csv`, 'text/csv');

	const importFile = async () => {
		try {
			const content = await pickJsonFromFile();
			if (content === null) {
				return;
			}
			const imported = CalorieCounterHelper.parseExport(content);
			if (!imported) {
				toast(translate(TranslationKeys.calorie_counter_import_invalid), 'error');
				return;
			}
			const count = CalorieCounterHelper.merge(calorieCounter, imported).entries.length - entries.length;
			dispatch({ type: IMPORT_CALORIE_COUNTER, payload: imported });
			toast(interpolateTranslation(translate(TranslationKeys.calorie_counter_imported), { count }), 'success');
		} catch (error) {
			console.error('Importing the calorie counter failed:', error);
			toast(translate(TranslationKeys.somethingWentWrong), 'error');
		}
	};

	const openDeleteAll = () => {
		const deleteAll = async () => {
			close();
			try {
				// First on the server, otherwise the next sync would bring everything back
				if (online && profileId) {
					await CalorieCounterOnlineHelper.turnOff(profileId);
				}
				dispatch({ type: CLEAR_CALORIE_COUNTER });
			} catch (error) {
				console.error('Deleting the calorie counter on the server failed:', error);
				toast(translate(TranslationKeys.somethingWentWrong), 'error');
			}
		};
		show({
			title: translate(TranslationKeys.calorie_counter_delete_all),
			children: (
				<View style={styles.sheet}>
					<Text style={{ color: theme.sheet.text }}>{translate(online ? TranslationKeys.calorie_counter_delete_all_question_online : TranslationKeys.calorie_counter_delete_all_question)}</Text>
					<ProjectButton text={translate(TranslationKeys.delete)} onPress={() => void deleteAll()} style={{ marginVertical: 0 }} />
					<TouchableOpacity onPress={close} style={styles.cancel} accessibilityRole="button">
						<Text style={{ color: theme.sheet.text }}>{translate(TranslationKeys.cancel)}</Text>
					</TouchableOpacity>
				</View>
			),
		});
	};

	const storedOnlineHintKey = online?.evaluationConsentDate ? TranslationKeys.calorie_counter_privacy_hint_shared : TranslationKeys.calorie_counter_privacy_hint_online;
	const dayNutrients = CALORIE_COUNTER_NUTRIENTS.filter(nutrient => nutrient !== 'calories_kcal');

	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.scrollContent}>
			<View style={styles.content} nativeID="calorie-counter-screen">
				<View style={styles.dayRow}>
					<TouchableOpacity onPress={() => selectDay(CalorieCounterHelper.addDays(day, -1))} style={styles.dayButton} accessibilityRole="button" accessibilityLabel={translate(TranslationKeys.calorie_counter_previous_day)}>
						{icon('chevron-left')}
					</TouchableOpacity>
					<TouchableOpacity onPress={() => openDatePickerModal({ selectedDateProp: day, onSelect: selectDay })} style={styles.dayButton} accessibilityRole="button">
						<Text style={[styles.dayText, { color: theme.screen.text }]}>{dayLabel}</Text>
					</TouchableOpacity>
					<TouchableOpacity onPress={() => selectDay(CalorieCounterHelper.addDays(day, 1))} style={styles.dayButton} accessibilityRole="button" accessibilityLabel={translate(TranslationKeys.calorie_counter_next_day)}>
						{icon('chevron-right')}
					</TouchableOpacity>
				</View>

				<View style={[styles.summary, { backgroundColor: theme.screen.iconBg }]}>
					<Text style={[styles.summaryValue, { color: theme.screen.text }]}>{formatEnergy(energy)}</Text>
					<Text style={[styles.summaryText, { color: theme.screen.text }]}>{interpolateTranslation(translate(isOverLimit ? TranslationKeys.calorie_counter_exceeded : TranslationKeys.calorie_counter_remaining), { total: formatEnergy(dailyEnergy), amount: formatEnergy(Math.abs(dailyEnergy - energy)) })}</Text>
					<View style={[styles.track, { backgroundColor: `${theme.screen.icon}30` }]}>
						<View style={[styles.fill, { backgroundColor: accentColor, width: `${Math.min(100, (energy / dailyEnergy) * 100)}%` }]} />
					</View>
				</View>

				<SettingsGroupTitle>{translate(TranslationKeys.calorie_counter_eaten)}</SettingsGroupTitle>
				{dayEntries.length === 0 ? <SettingsList title={translate(TranslationKeys.calorie_counter_no_entries)} leftIcon={icon('silverware-fork-knife')} iconBackgroundColor="transparent" groupPosition="top" /> : null}
				{dayEntries.map((entry, index) => (
					<SettingsList
						key={entry.id}
						title={entry.portions === 1 ? entry.name : `${formatPortions(entry.portions)} × ${entry.name}`}
						value={formatEnergy(CalorieCounterHelper.getAmountOfEntry(entry, 'calories_kcal'))}
						leftIcon={icon(entry.food_id ? 'silverware-fork-knife' : 'pencil')}
						iconBackgroundColor="transparent"
						rightIcon={icon('chevron-right')}
						handleFunction={() => openEntry(entry)}
						groupPosition={getSettingsGroupPosition(index, dayEntries.length + 1)}
					/>
				))}
				<SettingsList nativeID="calorie-counter-add-own-entry" title={translate(TranslationKeys.calorie_counter_add_own_entry)} leftIcon={icon('plus')} iconBackgroundColor="transparent" handleFunction={openOwnEntry} groupPosition="bottom" />

				<SettingsGroupTitle>{translate(TranslationKeys.calorie_counter_nutrients)}</SettingsGroupTitle>
				{dayNutrients.map((nutrient, index) => {
					const amount = CalorieCounterHelper.sum(dayEntries, nutrient);
					const percent = CalorieCounterHelper.getPercent(nutrient, amount, dailyEnergyKcal);
					return (
						<SettingsListProgress
							key={nutrient}
							title={translate(getNutrientLabelKey(nutrient))}
							description={interpolateTranslation(translate(TranslationKeys.calorie_counter_amount_of_total), {
								amount: CalorieCounterHelper.formatAmount(nutrient, amount),
								total: CalorieCounterHelper.formatAmount(nutrient, CalorieCounterHelper.getDailyAmount(nutrient, dailyEnergyKcal)),
							})}
							leftIcon={<NutrientIcon nutrient={nutrient} />}
							iconBackgroundColor="transparent"
							progress={percent / 100}
							progressText={`${percent}${StringHelper.NONBREAKING_HALF_SPACE}%`}
							progressColor={accentColor}
							groupPosition={getSettingsGroupPosition(index, dayNutrients.length)}
						/>
					);
				})}

				<DailyRequirement dailyEnergyKcal={dailyEnergyKcal} onChange={value => dispatch({ type: SET_CALORIE_COUNTER_DAILY_ENERGY, payload: value })} />

				<SettingsGroupTitle>{translate(TranslationKeys.calorie_counter_my_data)}</SettingsGroupTitle>
				{profileId ? <CalorieCounterOnlineRows profileId={profileId} /> : null}
				<SettingsList nativeID="calorie-counter-export-json" title={translate(TranslationKeys.calorie_counter_export)} value="JSON" leftIcon={icon('export-variant')} iconBackgroundColor="transparent" rightIcon={icon('chevron-right')} handleFunction={() => void exportJson()} groupPosition="top" />
				<SettingsList nativeID="calorie-counter-export-csv" title={translate(TranslationKeys.calorie_counter_export)} value="CSV" leftIcon={icon('file-delimited-outline')} iconBackgroundColor="transparent" rightIcon={icon('chevron-right')} handleFunction={() => void exportCsv()} groupPosition="middle" />
				<SettingsList nativeID="calorie-counter-import" title={translate(TranslationKeys.import)} value="JSON" leftIcon={icon('import')} iconBackgroundColor="transparent" rightIcon={icon('chevron-right')} handleFunction={() => void importFile()} groupPosition="middle" />
				<SettingsList nativeID="calorie-counter-turn-off" title={translate(TranslationKeys.calorie_counter_turn_off)} leftIcon={icon('power')} iconBackgroundColor="transparent" handleFunction={() => dispatch({ type: SET_CALORIE_COUNTER_ENABLED, payload: false })} groupPosition="middle" />
				<SettingsList nativeID="calorie-counter-delete-all" title={translate(TranslationKeys.calorie_counter_delete_all)} leftIcon={icon('trash-can-outline')} iconBackgroundColor="transparent" handleFunction={openDeleteAll} groupPosition="bottom" />
				<Text style={[styles.hint, { color: theme.screen.text }]}>{translate(online ? storedOnlineHintKey : TranslationKeys.calorie_counter_privacy_hint)}</Text>
			</View>
		</ScrollView>
	);
};

const CalorieCounterScreen = () => {
	useSetPageTitle(TranslationKeys.calorie_counter);
	const isEnabled = useAppSelector(state => state.calorieCounter.isEnabled);
	return isEnabled ? <CalorieCounterOverview /> : <CalorieCounterStart />;
};

const styles = StyleSheet.create({
	startText: { fontSize: 15, lineHeight: 22, paddingHorizontal: 10, paddingVertical: 6 },
	noticeContainer: { marginTop: 10 },
	notice: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 12 },
	noticeText: { flex: 1, fontSize: 14, lineHeight: 20 },
	scrollContent: { alignItems: 'center', padding: 10, paddingBottom: 40 },
	content: { width: '100%', maxWidth: 700 },
	dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
	dayButton: { padding: 12 },
	dayText: { fontSize: 17, fontWeight: '600' },
	summary: { borderRadius: 12, padding: 16, gap: 4 },
	summaryValue: { fontSize: 32, fontWeight: '700' },
	summaryText: { fontSize: 14 },
	track: { height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 10 },
	fill: { height: 10, borderRadius: 5 },
	hint: { fontSize: 13, lineHeight: 18, opacity: 0.7, paddingHorizontal: 10, paddingVertical: 10 },
	sheet: { gap: 12 },
	cancel: { alignSelf: 'center', paddingVertical: 6 },
	form: { gap: 10 },
	formField: { gap: 4 },
});

export default CalorieCounterScreen;
