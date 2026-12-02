import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons, Octicons } from '@expo/vector-icons';
import { DatabaseTypes, FoodFeedbackReaction } from 'repo-depkit-common';

import OwnFoodFeedbackItem from '@/components/OwnFoodFeedbackItem';
import SettingsList from '@/components/SettingsList';
import { PushNotificationStatus } from '@/helper/PushNotificationOptInHelper';
import { getPushNotificationStatusDisplay } from '@/hooks/usePushNotificationStatus';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/redux/hooks';
import { TranslationKeys } from '@/locales/keys';

/** Sample feedbacks, only kept on this page: one the canteen reacted to, one with only a chat. */
function buildSampleFeedback(id: string, foodName: string, comment: string, reaction: FoodFeedbackReaction | null): DatabaseTypes.FoodsFeedbacks {
	return {
		id,
		comment,
		rating: null,
		notify: null,
		chat: `playbook-chat-${id}`,
		support_reaction: reaction,
		support_reaction_date: reaction ? new Date().toISOString() : null,
		food: { id: `playbook-food-${id}`, alias: foodName, translations: [] } as unknown as DatabaseTypes.Foods,
	} as unknown as DatabaseTypes.FoodsFeedbacks;
}

const SAMPLE_FEEDBACKS = [buildSampleFeedback('1', 'Thymiankartoffeln', 'Toll', FoodFeedbackReaction.THUMBS_UP), buildSampleFeedback('2', 'Mini-Röstinchen', 'Toll toll', null)];

const STATUSES: readonly PushNotificationStatus[] = ['active', 'not_registered', 'off'];

/**
 * Playbook page of what comes back on own food feedbacks: the cards of the own ratings (reaction of
 * the canteen left of the chat button) and the row in the settings
 * that tells whether push messages reach this device, in each of its states.
 */
const FoodFeedbackResponsesPlaybook = () => {
	const { translate } = useLanguage();
	const { theme } = useTheme();
	const { primaryColor, appSettings } = useAppSelector(state => state.settings);
	const iconBgColor = appSettings?.foods_area_color || primaryColor;
	const chevron = <Octicons name="chevron-right" size={24} color={theme.screen.icon} />;

	return (
		<View style={styles.container}>
			<Text style={[styles.heading, { color: theme.screen.text }]}>{translate(TranslationKeys.own_food_feedbacks_title)}</Text>
			{SAMPLE_FEEDBACKS.map(feedback => (
				<OwnFoodFeedbackItem key={feedback.id} feedback={feedback} onToggleNotify={() => {}} />
			))}
			<Text style={[styles.heading, { color: theme.screen.text }]}>{translate(TranslationKeys.push_notification_status)}</Text>
			{STATUSES.map(status => {
				const display = getPushNotificationStatusDisplay(status, translate);
				return (
					<SettingsList
						key={status}
						iconBgColor={iconBgColor}
						leftIcon={<Ionicons name={display.bellIcon} size={24} color={theme.screen.icon} />}
						label={translate(TranslationKeys.push_notification_status)}
						value={display.label}
						rightIcon={
							<View style={styles.rightRow}>
								<MaterialCommunityIcons name={display.markIcon} size={20} color={theme.screen.icon} />
								{chevron}
							</View>
						}
						handleFunction={() => {}}
						groupPosition="single"
					/>
				);
			})}
		</View>
	);
};

export default FoodFeedbackResponsesPlaybook;

const styles = StyleSheet.create({
	container: {
		width: '100%',
		gap: 12,
		padding: 10,
	},
	rightRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	heading: {
		fontSize: 20,
		fontFamily: 'Poppins_700Bold',
		marginTop: 12,
	},
});
