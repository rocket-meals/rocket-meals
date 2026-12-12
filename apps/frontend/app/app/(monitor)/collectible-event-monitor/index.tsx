import React, { useMemo } from 'react';
import { ImageBackground, SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CollectibleEventStatsHelper } from 'repo-depkit-common';
import { useTheme } from '@/hooks/useTheme';
import useSetPageTitle from '@/hooks/useSetPageTitle';
import { TranslationKeys } from '@/locales/keys';
import useActiveCollectibleEvent from '@/hooks/useActiveCollectibleEvent';
import useCollectibleEventLiveStats from '@/hooks/useCollectibleEventLiveStats';
import { useLanguage } from '@/hooks/useLanguage';
import CustomStackHeader from '@/components/CustomStackHeader/CustomStackHeader';
import CountUpBadge from '@/components/CountUpBadge';
import { getHighResImageUrl } from '@/constants/HelperFunctions';
import { getDescriptionFromTranslation, getTitleFromTranslation } from '@/helper/resourceHelper';

/**
 * Monitor of the active collectible event, meant for a big screen in the canteen: title, description
 * and the numbers the event enables (`monitor_display_number_of_collected_items`,
 * `monitor_display_number_of_participants`, shown when not switched off). The numbers are asked
 * every 10 seconds and count up to every new value instead of jumping (`CountUpBadge`).
 */
const CollectibleEventMonitor = () => {
	useSetPageTitle(TranslationKeys.collectible_event_monitor);
	const { theme } = useTheme();
	const router = useRouter();
	const { fullscreen } = useLocalSearchParams();
	const { translate, language } = useLanguage();
	const { activeCollectibleEvent } = useActiveCollectibleEvent();
	const liveStats = useCollectibleEventLiveStats(activeCollectibleEvent?.id);
	const isFullscreen = Array.isArray(fullscreen) ? fullscreen.includes('true') : fullscreen === 'true';

	const backgroundImageUrl = useMemo(() => {
		if (activeCollectibleEvent?.monitor_background_image_remote_url) {
			return activeCollectibleEvent.monitor_background_image_remote_url;
		}

		if (activeCollectibleEvent?.monitor_background_image) {
			return getHighResImageUrl(String(activeCollectibleEvent.monitor_background_image), 1920);
		}

		return null;
	}, [activeCollectibleEvent]);

	const textColor = backgroundImageUrl ? '#FFFFFF' : theme.screen.text;
	const subduedColor = backgroundImageUrl ? 'rgba(255,255,255,0.85)' : theme.inactiveText;
	const title = activeCollectibleEvent ? getTitleFromTranslation(activeCollectibleEvent.translations as any, language) || activeCollectibleEvent.alias || '' : '';
	const description = activeCollectibleEvent ? getDescriptionFromTranslation(activeCollectibleEvent.translations as any, language) : '';
	const showCollectedItems = activeCollectibleEvent?.monitor_display_number_of_collected_items !== false;
	const showParticipants = activeCollectibleEvent?.monitor_display_number_of_participants !== false;

	const toggleFullscreen = () => {
		if (isFullscreen) {
			router.replace('/collectible-event-monitor');
			return;
		}

		router.replace({
			pathname: '/collectible-event-monitor',
			params: { fullscreen: 'true' },
		});
	};

	const fullscreenButton = (
		<TouchableOpacity onPress={toggleFullscreen} style={[styles.actionButton, { backgroundColor: theme.screen.iconBg, borderColor: theme.screen.icon }]}>
			<MaterialCommunityIcons name={isFullscreen ? 'fullscreen-exit' : 'fullscreen'} size={20} color={theme.screen.text} />
		</TouchableOpacity>
	);

	const renderContent = () => {
		if (!activeCollectibleEvent) {
			return <Text style={[styles.description, { color: subduedColor }]}>{translate(TranslationKeys.collectible_event_no_active)}</Text>;
		}

		return (
			<>
				<View style={styles.titleBlock}>
					<Text style={[styles.title, { color: textColor }]}>{title}</Text>
					{description ? <Text style={[styles.description, { color: subduedColor }]}>{description}</Text> : null}
				</View>
				{showCollectedItems || showParticipants ? (
					<View style={styles.counters}>
						{showCollectedItems ? (
							<View style={styles.counter}>
								<CountUpBadge value={liveStats?.collected_items} stepDurationMs={CollectibleEventStatsHelper.POLL_INTERVAL_MS} size="large" label={translate(TranslationKeys.collectible_event_found_by_all)} textColor={textColor} testID="collectible-event-monitor-items" />
							</View>
						) : null}
						{showParticipants ? (
							<View style={styles.counter}>
								<CountUpBadge value={liveStats?.participants} stepDurationMs={CollectibleEventStatsHelper.POLL_INTERVAL_MS} size="large" label={translate(TranslationKeys.collectible_event_monitor_participants)} textColor={textColor} testID="collectible-event-monitor-participants" />
							</View>
						) : null}
					</View>
				) : (
					<Text style={[styles.description, { color: subduedColor }]}>{translate(TranslationKeys.collectible_event_monitor_no_numbers)}</Text>
				)}
			</>
		);
	};

	return (
		<SafeAreaView style={[styles.safeArea, { backgroundColor: theme.screen.background }]}>
			<ImageBackground source={backgroundImageUrl ? { uri: backgroundImageUrl } : undefined} style={styles.background} imageStyle={styles.backgroundImage}>
				<View style={[styles.overlay, { backgroundColor: backgroundImageUrl ? 'rgba(0,0,0,0.45)' : theme.screen.background }]}>
					{isFullscreen ? (
						<View style={styles.floatingButton}>{fullscreenButton}</View>
					) : (
						<View style={styles.headerContainer}>
							<CustomStackHeader label={translate(TranslationKeys.collectible_event_monitor)} rightElement={fullscreenButton} />
						</View>
					)}

					<ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
						{renderContent()}
					</ScrollView>
				</View>
			</ImageBackground>
		</SafeAreaView>
	);
};

const styles = StyleSheet.create({
	safeArea: {
		flex: 1,
	},
	background: {
		flex: 1,
	},
	backgroundImage: {
		opacity: 0.35,
	},
	overlay: {
		flex: 1,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	headerContainer: {
		marginBottom: 10,
	},
	container: {
		flex: 1,
	},
	contentContainer: {
		flexGrow: 1,
		justifyContent: 'center',
		alignItems: 'center',
		paddingVertical: 24,
		gap: 48,
	},
	titleBlock: {
		alignItems: 'center',
		gap: 12,
		maxWidth: 1100,
	},
	title: {
		fontSize: 48,
		fontWeight: '800',
		textAlign: 'center',
	},
	description: {
		fontSize: 22,
		textAlign: 'center',
	},
	counters: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'center',
		gap: 48,
		width: '100%',
	},
	counter: {
		minWidth: 320,
		alignItems: 'center',
	},
	actionButton: {
		padding: 10,
		borderRadius: 50,
		borderWidth: 1,
	},
	floatingButton: {
		position: 'absolute',
		right: 16,
		top: 12,
		zIndex: 1,
	},
});

export default CollectibleEventMonitor;
