import type React from 'react';
import PushNotificationOptInPlaybook from './PushNotificationOptInPlaybook';
import FoodFeedbackCommentTimelinePlaybook from './FoodFeedbackCommentTimelinePlaybook';
import FoodFeedbackResponsesPlaybook from './FoodFeedbackResponsesPlaybook';
import ToastDesignsPlaybook from './ToastDesignsPlaybook';
import CollectibleEventLiveCountPlaybook from './CollectibleEventLiveCountPlaybook';
import PopupEventSheetPlaybook from './PopupEventSheetPlaybook';
import MapSearchResultsPlaybook from './MapSearchResultsPlaybook';
import BusinessHoursDayChipPlaybook from './BusinessHoursDayChipPlaybook';
import DayHeaderDesignsPlaybook from './DayHeaderDesignsPlaybook';
import SelectOptionSinglePlaybook from './SelectOptionSinglePlaybook';
import FoodOffersPullHeaderPlaybook from './FoodOffersPullHeaderPlaybook';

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
		name: 'ToastDesigns',
		description: 'The toast in every design and type, light and dark, and a real toast above an open modal.',
		component: ToastDesignsPlaybook,
	},
	{
		name: 'CollectibleEventLiveCount',
		description: 'Items found by all in a collectible event: the rows of the event screen and the big numbers of the monitor, counting up every 10 seconds.',
		component: CollectibleEventLiveCountPlaybook,
	},
	{
		name: 'PopupEventSheet',
		description: 'The popup of a news with a text of several paragraphs and a list of lines, like it comes from the communication module.',
		component: PopupEventSheetPlaybook,
	},
	{
		name: 'MapSearchResults',
		description: 'The search results of the map: a card with a small image per building, above the map buttons on the right.',
		component: MapSearchResultsPlaybook,
	},
	{
		name: 'BusinessHoursDayChip',
		description: 'The opening hours next to the day in the food offers list: the time with one group of hours, a button with several groups.',
		component: BusinessHoursDayChipPlaybook,
	},
	{
		name: 'DayHeaderDesigns',
		description: 'Design variants for the day box with opening hours and the visits box in one line, also on narrow phones.',
		component: DayHeaderDesignsPlaybook,
	},
	{
		name: 'SelectOptionSingle',
		description: 'The selected option of a select list as filled circle with check, in the project color and in a dark color.',
		component: SelectOptionSinglePlaybook,
	},
	{
		name: 'FoodOffersPullHeader',
		description: 'What scrolling up in the food offers list reveals: previous week, start date and the hint to pull further to reload.',
		component: FoodOffersPullHeaderPlaybook,
	},
];

export function getAppPlaybookEntry(name: string): AppPlaybookEntry | undefined {
	return appPlaybookEntries.find(entry => entry.name === name);
}
