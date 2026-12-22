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

type Consent = 'storage' | 'evaluation';

/**
 * The two consents for the calorie counter: store it online, and let the canteen look at it. Both
 * are off until the user agrees to the text in the sheet, and go off again with a single tap.
 */
const CalorieCounterOnlineRows: React.FC<{ profileId: string }> = ({ profileId }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const toast = useToast();
	const { show, close } = useMyScrollViewModal();
	const online = useAppSelector(state => state.calorieCounter.online);
	const [saving, setSaving] = useState<Consent | null>(null);

	const save = async (consent: Consent, change: () => Promise<void>) => {
		setSaving(consent);
		try {
			await change();
		} catch (error) {
			console.error('Changing the consent of the calorie counter failed:', error);
			toast(translate(TranslationKeys.somethingWentWrong), 'error');
		} finally {
			setSaving(null);
		}
	};

	const ask = (title: string, text: string, onAgree: () => void) => {
		const agree = () => {
			close();
			onAgree();
		};
		show({
			title,
			children: (
				<View style={styles.sheet}>
					<Text style={[styles.consent, { color: theme.sheet.text }]}>{text}</Text>
					<ProjectButton text={translate(TranslationKeys.calorie_counter_agree)} onPress={agree} style={{ marginVertical: 0 }} />
					<TouchableOpacity onPress={close} style={styles.cancel} accessibilityRole="button">
						<Text style={{ color: theme.sheet.text }}>{translate(TranslationKeys.cancel)}</Text>
					</TouchableOpacity>
				</View>
			),
		});
	};

	const toggleStorage = () => {
		if (online) {
			void save('storage', () => CalorieCounterOnlineHelper.turnOff(profileId));
			return;
		}
		ask(translate(TranslationKeys.calorie_counter_online), translate(TranslationKeys.calorie_counter_online_consent), () => void save('storage', () => CalorieCounterOnlineHelper.turnOn(profileId)));
	};

	const toggleEvaluation = () => {
		if (online?.evaluationConsentDate) {
			void save('evaluation', () => CalorieCounterOnlineHelper.setEvaluationAllowed(profileId, false));
			return;
		}
		ask(translate(TranslationKeys.calorie_counter_share), translate(TranslationKeys.calorie_counter_share_consent), () => void save('evaluation', () => CalorieCounterOnlineHelper.setEvaluationAllowed(profileId, true)));
	};

	const labels = { valueActive: translate(TranslationKeys.active), valueInactive: translate(TranslationKeys.inactive) };

	return (
		<View style={styles.rows}>
			<SettingsListBoolean
				{...labels}
				nativeID="calorie-counter-online"
				title={translate(TranslationKeys.calorie_counter_online)}
				leftIcon={<MaterialCommunityIcons name="cloud-outline" size={20} color={theme.screen.text} />}
				iconBackgroundColor="transparent"
				isEnabled={Boolean(online)}
				onToggle={toggleStorage}
				loading={saving === 'storage'}
				disabled={saving !== null}
				groupPosition={online ? 'top' : 'single'}
			/>
			{online ? (
				<SettingsListBoolean
					{...labels}
					nativeID="calorie-counter-share"
					title={translate(TranslationKeys.calorie_counter_share)}
					leftIcon={<MaterialCommunityIcons name="silverware-fork-knife" size={20} color={theme.screen.text} />}
					iconBackgroundColor="transparent"
					isEnabled={Boolean(online.evaluationConsentDate)}
					onToggle={toggleEvaluation}
					loading={saving === 'evaluation'}
					disabled={saving !== null}
					groupPosition="bottom"
				/>
			) : null}
		</View>
	);
};

const styles = StyleSheet.create({
	rows: { marginBottom: 10 },
	sheet: { gap: 12 },
	consent: { fontSize: 15, lineHeight: 22 },
	cancel: { alignSelf: 'center', paddingVertical: 6 },
});

export default CalorieCounterOnlineRows;
