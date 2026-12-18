import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMyScrollViewModal } from 'repo-depkit-common-ui';
import { useTranslation } from '../../hooks/useTranslation';
import { GamesTranslationKeys } from '../../locales/keys';
import { getRouteHref, COLLECTION_ROUTE } from '../../games/registry';
import LakeView, { type LakeViewHandle } from '../../games/lake/components/LakeView';
import LakeSettingsSheet from '../../games/lake/components/LakeSettingsSheet';
import {
	DEFAULT_LAKE_SETTINGS,
	hostFocus,
	hostLayout,
	hostMap,
	hostUi,
	isSierraVisible,
	loadLakeSettings,
	saveLakeSettings,
	sierraRestart,
	sierraVisible,
	toSierraChanges,
	toSierraMessages,
	type EndlessTexts,
	type LakeQuality,
	type LakeSettingsValue,
	type SceneMessage,
} from '../../games/lake/LakeSettings';

/** Controls fade out after this long without a touch. */
const UI_HIDE_DELAY_MS = 3500;
const UI_FADE_MS = 350;
const LAKE_COLOR = '#4fb3d9';
const OVERLAY_BACKGROUND = 'rgba(8, 16, 30, 0.55)';

/**
 * Lake: "Sierra Water" (MIT / CC BY 4.0, @rehan) full screen. Sierra handles dragging (look around),
 * steering and its own helm. The app adds the back button on the top left and the settings on the
 * top right (activity, shore ride, map, time of day, wind, graphics). Without touches the buttons and
 * Sierra's controls fade out together, the next touch brings them back.
 */
export default function LakeScreen() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const { translate } = useTranslation();
	const { show: showModal, close: closeModal } = useMyScrollViewModal();
	const lakeRef = useRef<LakeViewHandle>(null);
	const settingsRef = useRef<LakeSettingsValue>(DEFAULT_LAKE_SETTINGS);
	const sceneReady = useRef(false);
	const [progress, setProgress] = useState<{ value: number } | null>({ value: 0 });
	const [uiVisible, setUiVisible] = useState(true);
	const [quality, setQuality] = useState<LakeQuality | null>(null);
	const mapVisible = useRef(false);
	const opacity = useRef(new Animated.Value(1)).current;
	const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const send = useCallback((messages: SceneMessage[]) => {
		messages.forEach((message) => lakeRef.current?.send(message));
	}, []);

	const endlessTextsRef = useRef<EndlessTexts>({ brake: '', faster: '', left: '', right: '' });
	endlessTextsRef.current = {
		brake: translate(GamesTranslationKeys.lake_endless_brake),
		faster: translate(GamesTranslationKeys.lake_endless_paddle),
		left: translate(GamesTranslationKeys.lake_endless_left),
		right: translate(GamesTranslationKeys.lake_endless_right),
	};

	const applySettings = useCallback(
		(next: LakeSettingsValue, persist: boolean) => {
			const previous = settingsRef.current;
			settingsRef.current = next;
			if (next.quality !== previous.quality || !persist) {
				// The scene reads the quality when it loads: the stored settings mount it, a new quality loads it again.
				sceneReady.current = false;
				setProgress({ value: 0 });
				setQuality(next.quality);
			} else if (sceneReady.current) {
				send(toSierraChanges(previous, next, endlessTextsRef.current));
			}
			if (persist) void saveLakeSettings(next);
		},
		[send],
	);

	useEffect(() => {
		void loadLakeSettings().then((stored) => applySettings(stored, false));
	}, [applySettings]);

	const clearHideTimer = useCallback(() => {
		if (hideTimer.current) clearTimeout(hideTimer.current);
		hideTimer.current = null;
	}, []);

	const scheduleHide = useCallback(() => {
		clearHideTimer();
		// The map stays open with the buttons until it is closed.
		if (mapVisible.current) return;
		hideTimer.current = setTimeout(() => {
			lakeRef.current?.send(hostUi(false));
			Animated.timing(opacity, { toValue: 0, duration: UI_FADE_MS, useNativeDriver: true }).start(({ finished }) => {
				if (finished) setUiVisible(false);
			});
		}, UI_HIDE_DELAY_MS);
	}, [clearHideTimer, opacity]);

	const showUi = useCallback(() => {
		// Right away instead of animated: a touch should never land on a button that is still fading in.
		opacity.stopAnimation();
		opacity.setValue(1);
		setUiVisible(true);
		lakeRef.current?.send(hostUi(true));
		scheduleHide();
	}, [opacity, scheduleHide]);

	useEffect(() => clearHideTimer, [clearHideTimer]);

	// Sierra and the endless river pause while the screen is not shown (the drawer keeps it mounted).
	// Behind the endless river Sierra stays paused.
	useFocusEffect(
		useCallback(() => {
			if (sceneReady.current) send([sierraVisible(isSierraVisible(true, settingsRef.current)), hostFocus(true)]);
			return () => send([sierraVisible(false), hostFocus(false)]);
		}, [send]),
	);

	const handleSceneMessage = useCallback(
		(message: SceneMessage) => {
			if (message.type === 'progress' && typeof message.value === 'number') {
				setProgress({ value: message.value });
			} else if (message.type === 'ready') {
				// Sierra answers every hello with ready, the settings only need to go out the first time.
				if (!sceneReady.current) {
					sceneReady.current = true;
					send([hostLayout(insets.top), ...toSierraMessages(settingsRef.current, endlessTextsRef.current)]);
					scheduleHide();
				}
				setProgress(null);
			} else if (message.type === 'interaction') {
				showUi();
			} else if (message.type === 'map' && message.visible === false) {
				mapVisible.current = false;
				showUi();
			}
		},
		[insets.top, scheduleHide, send, showUi],
	);

	const showMap = () => {
		closeModal();
		clearHideTimer();
		mapVisible.current = true;
		send([
			hostMap(true, {
				title: translate(GamesTranslationKeys.lake_map_title),
				drivable: translate(GamesTranslationKeys.lake_map_drivable),
				route: translate(GamesTranslationKeys.lake_map_route),
				you: translate(GamesTranslationKeys.lake_map_you),
				close: translate(GamesTranslationKeys.lake_map_close),
			}),
		]);
	};

	const openSettings = () => {
		clearHideTimer();
		showModal(
			{
				title: translate(GamesTranslationKeys.settings),
				children: (
					<LakeSettingsSheet
						initial={settingsRef.current}
						color={LAKE_COLOR}
						onChange={(next) => applySettings(next, true)}
						onRestart={() => send([sierraRestart()])}
						onShowMap={showMap}
					/>
				),
			},
			{ onClosed: scheduleHide },
		);
	};

	const goBack = () => {
		clearHideTimer();
		router.navigate(getRouteHref(COLLECTION_ROUTE) as never);
	};

	return (
		<View style={styles.root} testID="lake-screen">
			<StatusBar hidden={!uiVisible} style="light" />
			{quality ? <LakeView ref={lakeRef} quality={quality} onMessage={handleSceneMessage} /> : null}
			{progress ? (
				<View style={styles.loading} pointerEvents="none" testID="lake-loading">
					<Text style={styles.loadingTitle}>{translate(GamesTranslationKeys.lake_loading)}</Text>
					<View style={styles.progressTrack}>
						<View style={[styles.progressBar, { width: `${Math.round(Math.max(progress.value, 0.03) * 100)}%` }]} />
					</View>
				</View>
			) : null}
			<Animated.View
				style={[styles.topRow, { opacity, paddingTop: insets.top + 10, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}
				pointerEvents={uiVisible ? 'box-none' : 'none'}
			>
				<Pressable accessibilityRole="button" accessibilityLabel={translate(GamesTranslationKeys.back_to_collection)} onPress={goBack} style={styles.roundButton} testID="lake-back">
					<Ionicons name="arrow-back" size={24} color="#ffffff" />
				</Pressable>
				<Pressable accessibilityRole="button" accessibilityLabel={translate(GamesTranslationKeys.settings)} onPress={openSettings} style={styles.roundButton} testID="lake-settings">
					<Ionicons name="options-outline" size={24} color="#ffffff" />
				</Pressable>
			</Animated.View>
		</View>
	);
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: '#132824',
	},
	topRow: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		flexDirection: 'row',
		justifyContent: 'space-between',
	},
	roundButton: {
		width: 46,
		height: 46,
		borderRadius: 23,
		backgroundColor: OVERLAY_BACKGROUND,
		alignItems: 'center',
		justifyContent: 'center',
	},
	loading: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 14,
		backgroundColor: '#132824',
	},
	loadingTitle: {
		color: '#ffffff',
		fontSize: 16,
		fontWeight: '600',
	},
	progressTrack: {
		width: 200,
		height: 6,
		borderRadius: 3,
		backgroundColor: 'rgba(255, 255, 255, 0.2)',
		overflow: 'hidden',
	},
	progressBar: {
		height: 6,
		borderRadius: 3,
		backgroundColor: LAKE_COLOR,
	},
});
