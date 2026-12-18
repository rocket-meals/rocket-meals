import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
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
	clampSpeedLevel,
	DEFAULT_LAKE_SETTINGS,
	LAKE_MAX_SPEED_LEVEL,
	loadLakeSettings,
	saveLakeSettings,
	toSceneSettingsMessage,
	type LakeSettingsValue,
} from '../../games/lake/LakeSettings';

/** Controls fade out after this long without a touch. */
const UI_HIDE_DELAY_MS = 3500;
const UI_FADE_MS = 350;
const LAKE_COLOR = '#4fb3d9';
const OVERLAY_BACKGROUND = 'rgba(8, 16, 30, 0.55)';

/**
 * Lake: a 3D lake in the mountains. Dragging steers (horizontal) and tilts the camera (vertical).
 * Back to the collection on the top left, settings (time of day, vehicle, waves) on the top right,
 * speed at the bottom. Without touches all controls fade out, the next touch brings them back.
 */
export default function LakeScreen() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const { translate } = useTranslation();
	const { show: showModal } = useMyScrollViewModal();
	const lakeRef = useRef<LakeViewHandle>(null);
	const [settings, setSettings] = useState<LakeSettingsValue>(DEFAULT_LAKE_SETTINGS);
	const settingsRef = useRef(settings);
	const [uiVisible, setUiVisible] = useState(true);
	const opacity = useRef(new Animated.Value(1)).current;
	const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const lastDrag = useRef({ dx: 0, dy: 0 });

	const applySettings = useCallback((next: LakeSettingsValue, persist: boolean) => {
		settingsRef.current = next;
		setSettings(next);
		lakeRef.current?.send(toSceneSettingsMessage(next));
		if (persist) void saveLakeSettings(next);
	}, []);

	useEffect(() => {
		void loadLakeSettings().then((stored) => applySettings(stored, false));
	}, [applySettings]);


	const clearHideTimer = useCallback(() => {
		if (hideTimer.current) clearTimeout(hideTimer.current);
		hideTimer.current = null;
	}, []);

	const scheduleHide = useCallback(() => {
		clearHideTimer();
		hideTimer.current = setTimeout(() => {
			Animated.timing(opacity, { toValue: 0, duration: UI_FADE_MS, useNativeDriver: true }).start(({ finished }) => {
				if (finished) setUiVisible(false);
			});
		}, UI_HIDE_DELAY_MS);
	}, [clearHideTimer, opacity]);

	const showUi = useCallback(() => {
		opacity.stopAnimation();
		setUiVisible(true);
		Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
		scheduleHide();
	}, [opacity, scheduleHide]);

	useEffect(() => clearHideTimer, [clearHideTimer]);

	// The controls start to fade only once the lake is visible, not while it is still loading.
	const handleSceneReady = useCallback(() => {
		lakeRef.current?.send(toSceneSettingsMessage(settingsRef.current));
		scheduleHide();
	}, [scheduleHide]);

	const panResponder = useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: () => true,
				onMoveShouldSetPanResponder: () => true,
				onPanResponderGrant: () => {
					lastDrag.current = { dx: 0, dy: 0 };
					showUi();
				},
				onPanResponderMove: (_, gesture) => {
					const dx = gesture.dx - lastDrag.current.dx;
					const dy = gesture.dy - lastDrag.current.dy;
					lastDrag.current = { dx: gesture.dx, dy: gesture.dy };
					lakeRef.current?.send({ type: 'look', dx, dy });
				},
				onPanResponderRelease: () => scheduleHide(),
				onPanResponderTerminate: () => scheduleHide(),
			}),
		[showUi, scheduleHide],
	);

	const changeSpeed = (delta: number) => {
		showUi();
		const current = settingsRef.current;
		applySettings({ ...current, speedLevel: clampSpeedLevel(current.speedLevel + delta) }, true);
	};

	const openSettings = () => {
		clearHideTimer();
		showModal(
			{
				title: translate(GamesTranslationKeys.settings),
				children: <LakeSettingsSheet initial={settingsRef.current} color={LAKE_COLOR} onChange={(next) => applySettings({ ...next, speedLevel: settingsRef.current.speedLevel }, true)} />,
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
			<LakeView ref={lakeRef} onReady={handleSceneReady} />
			<View style={StyleSheet.absoluteFill} {...panResponder.panHandlers} testID="lake-touch-layer" />
			<Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents={uiVisible ? 'box-none' : 'none'}>
				<View style={[styles.topRow, { paddingTop: insets.top + 10, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]} pointerEvents="box-none">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={translate(GamesTranslationKeys.back_to_collection)}
						onPress={goBack}
						style={styles.roundButton}
						testID="lake-back"
					>
						<Ionicons name="arrow-back" size={24} color="#ffffff" />
					</Pressable>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={translate(GamesTranslationKeys.settings)}
						onPress={openSettings}
						style={styles.roundButton}
						testID="lake-settings"
					>
						<Ionicons name="options-outline" size={24} color="#ffffff" />
					</Pressable>
				</View>
				<View style={[styles.bottomArea, { paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none">
					<Text style={styles.hint}>{translate(GamesTranslationKeys.lake_drag_hint)}</Text>
					<View style={styles.speedPanel}>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={translate(GamesTranslationKeys.lake_slower)}
							onPress={() => changeSpeed(-1)}
							disabled={settings.speedLevel <= 0}
							style={[styles.speedButton, settings.speedLevel <= 0 && styles.disabled]}
							testID="lake-slower"
						>
							<Ionicons name="remove" size={26} color="#ffffff" />
						</Pressable>
						<View style={styles.speedInfo}>
							<Text style={styles.speedLabel}>{translate(GamesTranslationKeys.lake_speed)}</Text>
							<View style={styles.speedDots}>
								{Array.from({ length: LAKE_MAX_SPEED_LEVEL }, (_, index) => (
									<View key={index} style={[styles.speedDot, index < settings.speedLevel && styles.speedDotActive]} />
								))}
							</View>
						</View>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={translate(GamesTranslationKeys.lake_faster)}
							onPress={() => changeSpeed(1)}
							disabled={settings.speedLevel >= LAKE_MAX_SPEED_LEVEL}
							style={[styles.speedButton, settings.speedLevel >= LAKE_MAX_SPEED_LEVEL && styles.disabled]}
							testID="lake-faster"
						>
							<Ionicons name="add" size={26} color="#ffffff" />
						</Pressable>
					</View>
				</View>
			</Animated.View>
		</View>
	);
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: '#0b1424',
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
	bottomArea: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		alignItems: 'center',
		gap: 10,
	},
	hint: {
		color: '#ffffff',
		fontSize: 13,
		backgroundColor: OVERLAY_BACKGROUND,
		paddingHorizontal: 12,
		paddingVertical: 5,
		borderRadius: 12,
		overflow: 'hidden',
	},
	speedPanel: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		backgroundColor: OVERLAY_BACKGROUND,
		borderRadius: 30,
		padding: 6,
	},
	speedButton: {
		width: 48,
		height: 48,
		borderRadius: 24,
		backgroundColor: LAKE_COLOR,
		alignItems: 'center',
		justifyContent: 'center',
	},
	disabled: {
		opacity: 0.35,
	},
	speedInfo: {
		alignItems: 'center',
		gap: 6,
		minWidth: 80,
	},
	speedLabel: {
		color: '#ffffff',
		fontSize: 13,
		fontWeight: '600',
	},
	speedDots: {
		flexDirection: 'row',
		gap: 6,
	},
	speedDot: {
		width: 12,
		height: 12,
		borderRadius: 6,
		borderWidth: 2,
		borderColor: '#ffffff',
	},
	speedDotActive: {
		backgroundColor: '#ffffff',
	},
});
