import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DatabaseTypes } from 'repo-depkit-common';
import { MyButton } from 'repo-depkit-common-ui';
import { BuildingSuggestionForm } from '@/components/BuildingSuggestion/useBuildingSuggestionModal';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { TranslationKeys } from '@/locales/keys';

/** An existing building without photo, as example data. */
const EXAMPLE_BUILDING = { id: 'playbook-building', alias: 'Hörsaalgebäude 15', url: 'https://www.uni-osnabrueck.de', image: null, image_remote_url: null } as unknown as DatabaseTypes.Buildings;

/**
 * Playbook page of the building suggestion form (`useBuildingSuggestionModal`). Opens the sheet
 * without the account check, so it can be looked at without being logged in. Sending goes to the
 * real endpoint. Developer page, so its texts are not translated, like the rest of the playbook.
 */
const BuildingSuggestionPlaybook = () => {
	const { theme } = useTheme();
	const { show, close } = useMyScrollViewModal();
	const { translate } = useLanguage();

	const open = (building: DatabaseTypes.Buildings | null, focusPhoto: boolean, title: string) => {
		show({ title, children: <BuildingSuggestionForm building={building} focusPhoto={focusPhoto} onSubmitted={close} /> });
	};

	return (
		<View style={styles.container}>
			<Text style={[styles.body, { color: theme.screen.text }]}>Opens the form as users see it from the campus header (new building) or from the details of a building (change, photo first).</Text>
			<MyButton text="New building" icon="office-building-plus-outline" onPress={() => open(null, false, translate(TranslationKeys.building_suggestion_new_title))} testID="playbook-building-suggestion-new" />
			<MyButton text="Change, building without photo" icon="camera-plus-outline" variant="secondary" onPress={() => open(EXAMPLE_BUILDING, true, translate(TranslationKeys.building_suggestion_change_title))} testID="playbook-building-suggestion-photo" />
			<MyButton text="Change, building with photo" icon="pencil-outline" variant="secondary" onPress={() => open(EXAMPLE_BUILDING, false, translate(TranslationKeys.building_suggestion_change_title))} testID="playbook-building-suggestion-change" />
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		gap: 12,
		padding: 16,
	},
	body: {
		fontSize: 14,
		lineHeight: 20,
	},
});

export default BuildingSuggestionPlaybook;
