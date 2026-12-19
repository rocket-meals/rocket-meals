import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { horizontalScreenPadding, useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../../hooks/useTranslation';
import { GamesTranslationKeys } from '../../locales/keys';
import type { IoniconName } from '../../games/registry';

const SECTIONS: { icon: IoniconName; title: GamesTranslationKeys; text: GamesTranslationKeys }[] = [
	{ icon: 'flag-outline', title: GamesTranslationKeys.rules_goal_title, text: GamesTranslationKeys.rules_goal_text },
	{ icon: 'videocam-outline', title: GamesTranslationKeys.rules_camera_title, text: GamesTranslationKeys.rules_camera_text },
	{ icon: 'chatbubbles-outline', title: GamesTranslationKeys.rules_witness_title, text: GamesTranslationKeys.rules_witness_text },
	{ icon: 'reorder-four-outline', title: GamesTranslationKeys.rules_notes_title, text: GamesTranslationKeys.rules_notes_text },
	{ icon: 'checkbox-outline', title: GamesTranslationKeys.rules_check_title, text: GamesTranslationKeys.rules_check_text },
	{ icon: 'close-circle-outline', title: GamesTranslationKeys.rules_exclude_title, text: GamesTranslationKeys.rules_exclude_text },
	{ icon: 'trophy-outline', title: GamesTranslationKeys.rules_points_title, text: GamesTranslationKeys.rules_points_text },
];

/** How to play the lineup game. */
export default function LineupRulesScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.content}>
			<Text style={[styles.intro, { color: theme.screen.text }]}>{translate(GamesTranslationKeys.lineup_description)}</Text>
			{SECTIONS.map((section) => (
				<View key={section.title} style={[styles.card, { backgroundColor: theme.card.background }]}>
					<Ionicons name={section.icon} size={26} color={theme.screen.text} />
					<View style={styles.texts}>
						<Text style={[styles.title, { color: theme.screen.text }]}>{translate(section.title)}</Text>
						<Text style={[styles.text, { color: theme.screen.text }]}>{translate(section.text)}</Text>
					</View>
				</View>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: {
		padding: horizontalScreenPadding,
		paddingBottom: 40,
		gap: 12,
		width: '100%',
		maxWidth: 720,
		alignSelf: 'center',
	},
	intro: {
		fontSize: 16,
		lineHeight: 22,
	},
	card: {
		flexDirection: 'row',
		gap: 14,
		borderRadius: 14,
		padding: 16,
	},
	texts: {
		flex: 1,
		gap: 4,
	},
	title: {
		fontSize: 17,
		fontWeight: '700',
	},
	text: {
		fontSize: 15,
		lineHeight: 21,
	},
});
