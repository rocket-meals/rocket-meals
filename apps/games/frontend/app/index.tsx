import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { horizontalScreenPadding, useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../hooks/useTranslation';
import { GamesTranslationKeys } from '../locales/keys';
import { GAMES, getGameStartRoute, getRouteHref } from '../games/registry';

/** The collection: one card per game, plus a placeholder for the games still to come. */
export default function CollectionScreen() {
	const router = useRouter();
	const { theme } = useTheme();
	const { translate } = useTranslation();

	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.content}>
			<Text style={[styles.subtitle, { color: theme.screen.placeholder }]}>{translate(GamesTranslationKeys.collection_subtitle)}</Text>
			<View style={styles.grid}>
				{GAMES.map((game) => (
					<Pressable
						key={game.id}
						accessibilityRole="button"
						onPress={() => router.navigate(getRouteHref(getGameStartRoute(game)) as never)}
						style={({ pressed }) => [styles.card, { backgroundColor: '#1b2233', opacity: pressed ? 0.85 : 1 }]}
					>
						<View style={[styles.iconCircle, { backgroundColor: game.color }]}>
							<Ionicons name={game.icon} size={34} color="#1b2233" />
						</View>
						<Text style={styles.cardTitle}>{translate(game.titleKey)}</Text>
						<Text style={styles.cardDescription}>{translate(game.descriptionKey)}</Text>
						<View style={[styles.playButton, { backgroundColor: game.color }]}>
							<Ionicons name="play" size={16} color="#1b2233" />
							<Text style={styles.playLabel}>{translate(GamesTranslationKeys.play)}</Text>
						</View>
					</Pressable>
				))}
				<View style={[styles.card, styles.placeholderCard, { borderColor: theme.screen.border }]}>
					<View style={[styles.iconCircle, { backgroundColor: theme.screen.iconBg }]}>
						<Ionicons name="sparkles-outline" size={30} color={theme.screen.icon} />
					</View>
					<Text style={[styles.cardTitle, { color: theme.screen.text }]}>{translate(GamesTranslationKeys.more_games_soon_title)}</Text>
					<Text style={[styles.cardDescription, { color: theme.screen.placeholder }]}>{translate(GamesTranslationKeys.more_games_soon_description)}</Text>
				</View>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: {
		padding: horizontalScreenPadding,
		paddingBottom: 40,
		gap: 16,
	},
	subtitle: {
		fontSize: 15,
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 16,
	},
	card: {
		flexGrow: 1,
		flexBasis: 280,
		maxWidth: 520,
		borderRadius: 18,
		padding: 20,
		gap: 10,
	},
	placeholderCard: {
		borderWidth: 2,
		borderStyle: 'dashed',
	},
	iconCircle: {
		width: 60,
		height: 60,
		borderRadius: 30,
		alignItems: 'center',
		justifyContent: 'center',
	},
	cardTitle: {
		color: '#ffffff',
		fontSize: 22,
		fontWeight: '700',
	},
	cardDescription: {
		color: '#c9d1e3',
		fontSize: 15,
		lineHeight: 21,
	},
	playButton: {
		alignSelf: 'flex-start',
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 16,
		paddingVertical: 9,
		borderRadius: 20,
		marginTop: 6,
	},
	playLabel: {
		color: '#1b2233',
		fontSize: 15,
		fontWeight: '700',
	},
});
