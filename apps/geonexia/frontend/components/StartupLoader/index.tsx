import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getAppIconInsideExpoLocalSaved } from '../../config';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

/** Brand colours taken from the app icon (blue runner half, green bike half). */
export const GEONEXIA_BLUE = '#2563eb';
export const GEONEXIA_GREEN = '#4caf50';

const RIPPLE_COUNT = 3;
const RIPPLE_DURATION_MS = 2400;
const ICON_SIZE = 112;

type StartupLoaderProps = {
	/** Status line below the logo, e.g. "Checking for updates". */
	status: string;
	/** Shows the skip button (fades in). */
	showCancel?: boolean;
	onCancel?: () => void;
	/** Forces a colour scheme (playbook), defaults to the device setting. */
	forceScheme?: 'light' | 'dark';
};

function useLoop(duration: number, delay = 0, easing = Easing.linear) {
	const value = useRef(new Animated.Value(0)).current;
	useEffect(() => {
		const loop = Animated.loop(
			Animated.sequence([
				Animated.delay(delay),
				Animated.timing(value, { toValue: 1, duration, easing, useNativeDriver: true }),
				Animated.timing(value, { toValue: 0, duration: 0, useNativeDriver: true }),
			]),
		);
		loop.start();
		return () => loop.stop();
	}, [value, duration, delay, easing]);
	return value;
}

/** One hexagon outline that grows out of the logo and fades away. */
function HexRipple({ index, color }: Readonly<{ index: number; color: string }>) {
	const progress = useLoop(RIPPLE_DURATION_MS, (RIPPLE_DURATION_MS / RIPPLE_COUNT) * index, Easing.out(Easing.quad));
	const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.6] });
	const opacity = progress.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.45, 0] });
	return (
		<Animated.View style={[styles.ripple, { opacity, transform: [{ scale }, { rotate: '30deg' }] }]} pointerEvents="none">
			<MaterialCommunityIcons name="hexagon-outline" size={ICON_SIZE * 2} color={color} />
		</Animated.View>
	);
}

/** Three dots that light up one after another. */
export function LoadingDots({ color }: Readonly<{ color: string }>) {
	const progress = useLoop(1200);
	return (
		<View style={styles.dots}>
			{[0, 1, 2].map((i) => {
				const start = i / 3;
				const opacity = progress.interpolate({
					inputRange: [0, start, start + 0.17, start + 0.34, 1],
					outputRange: [0.25, 0.25, 1, 0.25, 0.25],
					extrapolate: 'clamp',
				});
				const translateY = progress.interpolate({
					inputRange: [0, start, start + 0.17, start + 0.34, 1],
					outputRange: [0, 0, -3, 0, 0],
					extrapolate: 'clamp',
				});
				return <Animated.View key={i} style={[styles.dot, { backgroundColor: color, opacity, transform: [{ translateY }] }]} />;
			})}
		</View>
	);
}

/**
 * Branded full screen loader shown while the app starts (OTA update check).
 * The app icon breathes inside hexagon ripples, the name and tagline slide in,
 * and a status line with animated dots sits at the bottom. Works without the
 * app ThemeProvider (it renders before it), so it follows the device scheme.
 */
export default function StartupLoader({ status, showCancel = false, onCancel, forceScheme }: Readonly<StartupLoaderProps>) {
	const { translate } = useTranslation();
	const deviceScheme = useColorScheme();
	const isDark = (forceScheme ?? deviceScheme) === 'dark';

	const palette = isDark
		? { background: '#0b1220', text: '#f8fafc', subtle: '#94a3b8', card: '#111a2e', border: '#1e293b' }
		: { background: '#f5f8ff', text: '#0f172a', subtle: '#64748b', card: '#ffffff', border: '#e2e8f0' };

	const intro = useRef(new Animated.Value(0)).current;
	const breathe = useLoop(2800, 0, Easing.inOut(Easing.sin));
	const cancelOpacity = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		Animated.spring(intro, { toValue: 1, friction: 7, tension: 40, useNativeDriver: true }).start();
	}, [intro]);

	useEffect(() => {
		Animated.timing(cancelOpacity, { toValue: showCancel ? 1 : 0, duration: 350, useNativeDriver: true }).start();
	}, [showCancel, cancelOpacity]);

	const iconScale = Animated.multiply(
		intro.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }),
		breathe.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.045, 1] }),
	);
	const textTranslate = intro.interpolate({ inputRange: [0, 1], outputRange: [18, 0] });

	return (
		<View style={[styles.container, { backgroundColor: palette.background }]}>
			{/* Soft colour glows in the brand colours */}
			<View style={[styles.glow, styles.glowTop, { backgroundColor: GEONEXIA_BLUE, opacity: isDark ? 0.22 : 0.1 }]} />
			<View style={[styles.glow, styles.glowBottom, { backgroundColor: GEONEXIA_GREEN, opacity: isDark ? 0.18 : 0.1 }]} />

			<View style={styles.center}>
				<View style={styles.logoArea}>
					{Array.from({ length: RIPPLE_COUNT }, (_, i) => (
						<HexRipple key={i} index={i} color={i % 2 === 0 ? GEONEXIA_BLUE : GEONEXIA_GREEN} />
					))}
					<Animated.View
						style={[
							styles.iconCard,
							// Always white: the icon artwork has a white background.
							{ backgroundColor: '#ffffff', borderColor: palette.border, opacity: intro, transform: [{ scale: iconScale }] },
						]}
					>
						<Image source={getAppIconInsideExpoLocalSaved()} style={styles.icon} resizeMode="contain" />
					</Animated.View>
				</View>

				<Animated.View style={{ opacity: intro, transform: [{ translateY: textTranslate }], alignItems: 'center' }}>
					<Text style={[styles.title, { color: palette.text }]}>Geonexia</Text>
					<Text style={[styles.tagline, { color: palette.subtle }]}>{translate(GeonexiaTranslationKeys.app_tagline)}</Text>
				</Animated.View>
			</View>

			<View style={styles.bottom}>
				<View style={styles.statusRow}>
					<Text style={[styles.status, { color: palette.subtle }]}>{status}</Text>
					<LoadingDots color={GEONEXIA_BLUE} />
				</View>
				<Animated.View style={{ opacity: cancelOpacity }} pointerEvents={showCancel ? 'auto' : 'none'}>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={translate(GeonexiaTranslationKeys.update_skip)}
						onPress={onCancel}
						style={({ pressed }) => [styles.skipButton, { borderColor: palette.border, backgroundColor: palette.card, opacity: pressed ? 0.7 : 1 }]}
					>
						<Text style={[styles.skipLabel, { color: palette.text }]}>{translate(GeonexiaTranslationKeys.update_skip)}</Text>
					</Pressable>
				</Animated.View>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		overflow: 'hidden',
	},
	glow: {
		position: 'absolute',
		width: 420,
		height: 420,
		borderRadius: 210,
	},
	glowTop: {
		top: -180,
		left: -140,
	},
	glowBottom: {
		bottom: -200,
		right: -160,
	},
	center: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	logoArea: {
		width: ICON_SIZE * 2.4,
		height: ICON_SIZE * 2.4,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 8,
	},
	ripple: {
		position: 'absolute',
	},
	iconCard: {
		width: ICON_SIZE + 28,
		height: ICON_SIZE + 28,
		borderRadius: 36,
		borderWidth: StyleSheet.hairlineWidth,
		alignItems: 'center',
		justifyContent: 'center',
		shadowColor: '#0f172a',
		shadowOpacity: 0.18,
		shadowRadius: 24,
		shadowOffset: { width: 0, height: 12 },
		elevation: 10,
	},
	icon: {
		width: ICON_SIZE,
		height: ICON_SIZE,
	},
	title: {
		fontSize: 34,
		fontWeight: '800',
		letterSpacing: 0.5,
	},
	tagline: {
		marginTop: 6,
		fontSize: 15,
		fontWeight: '500',
		textAlign: 'center',
		paddingHorizontal: 32,
	},
	bottom: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 48,
		alignItems: 'center',
		gap: 18,
	},
	statusRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	status: {
		fontSize: 14,
		fontWeight: '600',
		letterSpacing: 0.3,
	},
	dots: {
		flexDirection: 'row',
		gap: 4,
		paddingTop: 2,
	},
	dot: {
		width: 6,
		height: 6,
		borderRadius: 3,
	},
	skipButton: {
		minWidth: 160,
		paddingHorizontal: 24,
		paddingVertical: 12,
		borderRadius: 999,
		borderWidth: 1,
		alignItems: 'center',
	},
	skipLabel: {
		fontSize: 15,
		fontWeight: '600',
	},
});
