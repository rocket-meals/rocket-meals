import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CollectibleEventStatsHelper, interpolateTranslation } from 'repo-depkit-common';

import CountUpBadge from '@/components/CountUpBadge';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { TranslationKeys } from '@/locales/keys';

/**
 * Playbook page of the live numbers of a collectible event: the badge of the event screen and the
 * two big numbers of the event monitor. Instead of the server a made up count grows every 10 seconds,
 * like the real poll, so the slow counting up can be watched. Developer page, its own labels are not
 * translated, like the rest of the playbook.
 */
const START_ITEMS = 1716;
const START_PARTICIPANTS = 186;

const CollectibleEventLiveCountPlaybook = () => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const [stats, setStats] = useState({ items: START_ITEMS, participants: START_PARTICIPANTS });

	useEffect(() => {
		const interval = setInterval(() => {
			setStats(previous => ({ items: previous.items + 12 + Math.floor(Math.random() * 25), participants: previous.participants + Math.floor(Math.random() * 3) }));
		}, CollectibleEventStatsHelper.POLL_INTERVAL_MS);
		return () => clearInterval(interval);
	}, []);

	return (
		<View style={styles.container}>
			<Text style={[styles.title, { color: theme.screen.text }]}>Event screen</Text>
			<View style={[styles.block, { backgroundColor: theme.screen.iconBg }]} nativeID="collectible-live-count-event-screen">
				<CountUpBadge value={stats.items} stepDurationMs={CollectibleEventStatsHelper.POLL_INTERVAL_MS} size="medium" label={translate(TranslationKeys.collectible_event_found_by_all)} caption={interpolateTranslation(translate(TranslationKeys.collectible_event_participants_count), { count: String(stats.participants) })} />
			</View>

			<Text style={[styles.title, { color: theme.screen.text }]}>Event monitor</Text>
			<View style={[styles.block, styles.monitor]} nativeID="collectible-live-count-monitor">
				<Text style={styles.monitorTitle}>Schneeflocken Sammeln</Text>
				<View style={styles.monitorCounters}>
					<CountUpBadge value={stats.items} stepDurationMs={CollectibleEventStatsHelper.POLL_INTERVAL_MS} size="large" label={translate(TranslationKeys.collectible_event_found_by_all)} textColor="#FFFFFF" />
					<CountUpBadge value={stats.participants} stepDurationMs={CollectibleEventStatsHelper.POLL_INTERVAL_MS} size="large" label={translate(TranslationKeys.collectible_event_monitor_participants)} textColor="#FFFFFF" />
				</View>
			</View>

			<Text style={[styles.title, { color: theme.screen.text }]}>Sizes</Text>
			<View style={[styles.block, styles.sizes, { backgroundColor: theme.screen.iconBg }]}>
				<CountUpBadge value={stats.participants} size="small" label="small" />
				<CountUpBadge value={stats.participants} size="medium" label="medium" />
			</View>
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		gap: 16,
		padding: 16,
	},
	title: {
		fontSize: 18,
		fontWeight: '700',
	},
	block: {
		borderRadius: 16,
		padding: 24,
	},
	monitor: {
		backgroundColor: '#1B2A3A',
		alignItems: 'center',
		gap: 32,
		paddingVertical: 40,
	},
	monitorTitle: {
		color: '#FFFFFF',
		fontSize: 40,
		fontWeight: '800',
		textAlign: 'center',
	},
	monitorCounters: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'center',
		gap: 48,
	},
	sizes: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'center',
		gap: 32,
	},
});

export default CollectibleEventLiveCountPlaybook;
