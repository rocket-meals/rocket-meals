import React from 'react';
import { StyleSheet, View } from 'react-native';

import PopupEventSheet from '@/components/PopupEventSheet/PopupEventSheet';
import { useAppSelector } from '@/redux/hooks';

/**
 * Playbook page of the popup of a news: the sheet content with a text whose paragraphs are separated by
 * blank lines and whose list lines are separated by single line breaks, like an editor writes it in the
 * communication module. Shows that the paragraphs keep their gap. Developer page, its sample text is not
 * translated, like the rest of the playbook.
 */
const SAMPLE_CONTENT = 'Studis aufgepasst: Wir bringen Weihnachtsstimmung auf eure Mensateller! ❤️\n\n' + 'Am 17.12. wartet in allen unseren Mensen ein festliches Weihnachtsessen auf euch. Freut euch auf:\n\n' + '🌱 Gulasch mit Brew Bites Chunks und Paprika\n🦆 Entenkeule mit Orangensauce\n🥔 Dazu wahlweise Kartoffelklöße, Dampfkartoffeln und Rotkohl\n\n' + 'Für den süßen Abschluss habt ihr die Wahl zwischen Zimtmousse und Mini-Germknödeln. 😍\n\n' + 'Also schnappt euch eure Freunde und gönnt euch eine weihnachtliche Mittagspause! 🎅\n\n';

const PopupEventSheetPlaybook = () => {
	const language = useAppSelector(state => state.settings.language);
	const eventData = {
		id: 'playbook-popup-event',
		alias: 'Weihnachtsessen',
		translations: [{ languages_code: language, title: 'Weihnachtsessen am 17.12. 🎄', content: SAMPLE_CONTENT }],
	};

	return (
		<View style={styles.container}>
			<PopupEventSheet closeSheet={() => {}} eventData={eventData} />
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
		padding: 16,
	},
});

export default PopupEventSheetPlaybook;
