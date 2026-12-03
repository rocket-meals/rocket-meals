import type React from 'react';
import PushNotificationOptInPlaybook from './PushNotificationOptInPlaybook';
import FoodFeedbackCommentTimelinePlaybook from './FoodFeedbackCommentTimelinePlaybook';
import FoodFeedbackResponsesPlaybook from './FoodFeedbackResponsesPlaybook';
import BuildingSuggestionPlaybook from './BuildingSuggestionPlaybook';

/**
 * Playbook pages of the app itself, next to the common-ui components of the registry. They use app
 * hooks (store, modals), which the common-ui registry cannot.
 */
export type AppPlaybookEntry = { name: string; description: string; component: React.ComponentType };

export const appPlaybookEntries: readonly AppPlaybookEntry[] = [
	{
		name: 'PushNotificationOptInPrompt',
		description: 'The push question after an app feedback, a feature wish or a food comment.',
		component: PushNotificationOptInPlaybook,
	},
	{
		name: 'FoodFeedbackCommentTimeline',
		description: 'The own comments on a food as timeline: new comment on top, one block per day, edit and delete.',
		component: FoodFeedbackCommentTimelinePlaybook,
	},
	{
		name: 'FoodFeedbackResponses',
		description: 'Own food feedback cards with and without a reaction of the canteen, and the push status row of the settings.',
		component: FoodFeedbackResponsesPlaybook,
	},
	{
		name: 'BuildingSuggestion',
		description: 'The form to suggest a missing building or a change to an existing one (name, website, position, photo).',
		component: BuildingSuggestionPlaybook,
	},
];

export function getAppPlaybookEntry(name: string): AppPlaybookEntry | undefined {
	return appPlaybookEntries.find(entry => entry.name === name);
}
