import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { horizontalScreenPadding, MyButton, useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../../hooks/useTranslation';
import { GamesTranslationKeys } from '../../locales/keys';
import { EMPTY_LINEUP_STATS, loadLineupStats, saveLineupStats, type LineupStats } from '../../games/lineup/LineupStorage';

const ROWS: { key: keyof LineupStats; label: GamesTranslationKeys }[] = [
	{ key: 'played', label: GamesTranslationKeys.stats_played },
	{ key: 'solved', label: GamesTranslationKeys.stats_solved },
	{ key: 'currentStreak', label: GamesTranslationKeys.stats_current_streak },
	{ key: 'bestStreak', label: GamesTranslationKeys.stats_best_streak },
	{ key: 'totalPoints', label: GamesTranslationKeys.stats_total_points },
];

/** Statistics of the lineup game, reloaded whenever the screen comes into focus. */
export default function LineupStatsScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const [stats, setStats] = useState<LineupStats>(EMPTY_LINEUP_STATS);

	useFocusEffect(
		useCallback(() => {
			void loadLineupStats().then(setStats);
		}, []),
	);

	const reset = () => {
		setStats(EMPTY_LINEUP_STATS);
		void saveLineupStats(EMPTY_LINEUP_STATS);
	};

	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.content}>
			<View style={styles.grid}>
				{ROWS.map((row) => (
					<View key={row.key} style={[styles.tile, { backgroundColor: theme.card.background }]}>
						<Text style={[styles.value, { color: theme.screen.text }]}>{stats[row.key]}</Text>
						<Text style={[styles.label, { color: theme.screen.placeholder }]}>{translate(row.label)}</Text>
					</View>
				))}
			</View>
			<MyButton text={translate(GamesTranslationKeys.stats_reset)} icon="restore" variant="secondary" onPress={reset} />
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: {
		padding: horizontalScreenPadding,
		paddingBottom: 40,
		gap: 16,
		width: '100%',
		maxWidth: 720,
		alignSelf: 'center',
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 12,
	},
	tile: {
		flexGrow: 1,
		flexBasis: 140,
		borderRadius: 14,
		padding: 16,
		gap: 4,
	},
	value: {
		fontSize: 30,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
	label: {
		fontSize: 14,
	},
});
