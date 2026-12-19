import type React from 'react';
import PushNotificationOptInPlaybook from './PushNotificationOptInPlaybook';
import FoodFeedbackCommentTimelinePlaybook from './FoodFeedbackCommentTimelinePlaybook';
import FoodFeedbackResponsesPlaybook from './FoodFeedbackResponsesPlaybook';
import ToastDesignsPlaybook from './ToastDesignsPlaybook';
import CollectibleEventLiveCountPlaybook from './CollectibleEventLiveCountPlaybook';
import PopupEventSheetPlaybook from './PopupEventSheetPlaybook';
import MapSearchResultsPlaybook from './MapSearchResultsPlaybook';
import BusinessHoursDayChipPlaybook from './BusinessHoursDayChipPlaybook';
import SemesterBreakControlsPlaybook from './SemesterBreakControlsPlaybook';
import SelectOptionContrastPlaybook from './SelectOptionContrastPlaybook';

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
		description: 'The opening hours next to the day in the food offers list and the business hours modal, both following the setting "Semesterferien".',
		component: BusinessHoursDayChipPlaybook,
	},
	{
		name: 'SemesterBreakControls',
		description: 'Top of the business hours modal: own mode (automatic, semester break, lecture period) and reporting a change for everyone.',
		component: SemesterBreakControlsPlaybook,
	},
	{
		name: 'SelectOptionContrast',
		description: 'Design proposals for the selected state of SettingsListSelectOptionSingle (contrast of the yellow radio).',
		component: SelectOptionContrastPlaybook,
	},
];

export function getAppPlaybookEntry(name: string): AppPlaybookEntry | undefined {
	return appPlaybookEntries.find(entry => entry.name === name);
}
