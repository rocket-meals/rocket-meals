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

/** Design B: the bell itself tells the state. */
const STATUS_BELLS: Record<PushNotificationStatus, React.ComponentProps<typeof Ionicons>['name']> = {
	active: 'notifications',
	not_registered: 'notifications-outline',
	off: 'notifications-off',
	unsupported: 'notifications-off',
};

/** Design C: a small mark left of the chevron. */
const STATUS_MARKS: Record<PushNotificationStatus, React.ComponentProps<typeof MaterialCommunityIcons>['name']> = {
	active: 'check-circle',
	not_registered: 'alert-circle-outline',
	off: 'minus-circle-outline',
	unsupported: 'minus-circle-outline',
};

function groupPosition(index: number): 'top' | 'middle' | 'bottom' {
	if (index === 0) return 'top';
	return index === STATUSES.length - 1 ? 'bottom' : 'middle';
}

/**
 * Playbook page of what comes back on own food feedbacks: the cards of the own ratings (reaction of
 * the canteen left of the chat button, "Noch keine Reaktion" without one) and the row in the settings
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
						leftIcon={<Ionicons name="notifications" size={24} color={theme.screen.icon} />}
						label={translate(TranslationKeys.push_notification_status)}
						value={display.label}
						valueColor={display.color}
						rightIcon={chevron}
						handleFunction={() => {}}
						groupPosition="single"
					/>
				);
			})}
			{/* Design ideas for the push status row, to choose one */}
			<Text style={[styles.heading, { color: theme.screen.text }]}>A</Text>
			{STATUSES.map((status, index) => (
				<SettingsList
					key={status}
					iconBgColor={iconBgColor}
					leftIcon={<Ionicons name="notifications" size={24} color={theme.screen.icon} />}
					label={translate(TranslationKeys.push_notification_status)}
					value={getPushNotificationStatusDisplay(status, translate).label}
					rightIcon={chevron}
					handleFunction={() => {}}
					groupPosition={groupPosition(index)}
					showSeparator={index < STATUSES.length - 1}
				/>
			))}
			<Text style={[styles.heading, { color: theme.screen.text }]}>B</Text>
			{STATUSES.map((status, index) => (
				<SettingsList
					key={status}
					iconBgColor={iconBgColor}
					leftIcon={<Ionicons name={STATUS_BELLS[status]} size={24} color={theme.screen.icon} />}
					label={translate(TranslationKeys.push_notification_status)}
					value={getPushNotificationStatusDisplay(status, translate).label}
					rightIcon={chevron}
					handleFunction={() => {}}
					groupPosition={groupPosition(index)}
					showSeparator={index < STATUSES.length - 1}
				/>
			))}
			<Text style={[styles.heading, { color: theme.screen.text }]}>C</Text>
			{STATUSES.map((status, index) => (
				<SettingsList
					key={status}
					iconBgColor={iconBgColor}
					leftIcon={<Ionicons name="notifications" size={24} color={theme.screen.icon} />}
					label={translate(TranslationKeys.push_notification_status)}
					value={getPushNotificationStatusDisplay(status, translate).label}
					rightIcon={
						<View style={styles.rightRow}>
							<MaterialCommunityIcons name={STATUS_MARKS[status]} size={20} color={status === 'active' ? primaryColor : theme.screen.placeholder} />
							{chevron}
						</View>
					}
					handleFunction={() => {}}
					groupPosition={groupPosition(index)}
					showSeparator={index < STATUSES.length - 1}
				/>
			))}
			<Text style={[styles.heading, { color: theme.screen.text }]}>D</Text>
			{STATUSES.map((status, index) => (
				<SettingsList
					key={status}
					iconBgColor={iconBgColor}
					leftIcon={<Ionicons name="notifications" size={24} color={theme.screen.icon} />}
					label={translate(TranslationKeys.push_notification_status)}
					value={status === 'not_registered' ? translate(TranslationKeys.push_notification_status_not_registered_hint) : getPushNotificationStatusDisplay(status, translate).label}
					stackedValue={status === 'not_registered'}
					valueFontSize={status === 'not_registered' ? 12 : undefined}
					rightIcon={chevron}
					handleFunction={() => {}}
					groupPosition={groupPosition(index)}
					showSeparator={index < STATUSES.length - 1}
				/>
			))}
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
