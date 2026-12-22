import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import ProjectButton from '@/components/ProjectButton';
import SettingsListBoolean from '@/components/SettingsListBoolean';
import { CalorieCounterOnlineHelper } from '@/helper/CalorieCounterOnlineHelper';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import useToast from '@/hooks/useToast';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';

/**
 * The switch to store the calorie counter online, where the canteen can look at it. Off until the
 * user agrees to the text in the sheet, and off again with a single tap.
 */
const CalorieCounterOnlineRow: React.FC<{ profileId: string }> = ({ profileId }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const toast = useToast();
	const { show, close } = useMyScrollViewModal();
	const isOnline = useAppSelector(state => Boolean(state.calorieCounter.online));
	const [isSaving, setIsSaving] = useState(false);

	const save = async (change: (profileId: string) => Promise<void>) => {
		setIsSaving(true);
		try {
			await change(profileId);
		} catch (error) {
			console.error('Changing the consent of the calorie counter failed:', error);
			toast(translate(TranslationKeys.somethingWentWrong), 'error');
		} finally {
			setIsSaving(false);
		}
	};

	const askForConsent = () => {
		const agree = () => {
			close();
			void save(CalorieCounterOnlineHelper.turnOn);
		};
		show({
			title: translate(TranslationKeys.calorie_counter_online),
			children: (
				<View style={styles.sheet}>
					<Text style={[styles.consent, { color: theme.sheet.text }]}>{translate(TranslationKeys.calorie_counter_online_consent)}</Text>
					<ProjectButton text={translate(TranslationKeys.calorie_counter_agree)} onPress={agree} style={{ marginVertical: 0 }} />
					<TouchableOpacity onPress={close} style={styles.cancel} accessibilityRole="button">
						<Text style={{ color: theme.sheet.text }}>{translate(TranslationKeys.cancel)}</Text>
					</TouchableOpacity>
				</View>
			),
		});
	};

	return (
		<View style={styles.row}>
			<SettingsListBoolean
				nativeID="calorie-counter-online"
				title={translate(TranslationKeys.calorie_counter_online)}
				leftIcon={<MaterialCommunityIcons name="cloud-outline" size={20} color={theme.screen.text} />}
				iconBackgroundColor="transparent"
				valueActive={translate(TranslationKeys.active)}
				valueInactive={translate(TranslationKeys.inactive)}
				isEnabled={isOnline}
				onToggle={() => (isOnline ? void save(CalorieCounterOnlineHelper.turnOff) : askForConsent())}
				loading={isSaving}
				groupPosition="single"
			/>
		</View>
	);
};

const styles = StyleSheet.create({
	row: { marginBottom: 10 },
	sheet: { gap: 12 },
	consent: { fontSize: 15, lineHeight: 22 },
	cancel: { alignSelf: 'center', paddingVertical: 6 },
});

export default CalorieCounterOnlineRow;
