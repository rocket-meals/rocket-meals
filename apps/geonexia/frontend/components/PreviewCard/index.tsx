import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';

import { GEONEXIA_BLUE } from '../StartupLoader';
import type { SportType } from '../../store/sportTypeSlice';
import { GeonexiaTranslationKeys } from '../../locales/keys';

/**
 * PreviewCard – the shared shell of the activity and route cards: a rounded
 * card with a visual on top (usually a RoutePreview), a body below, a calm
 * staggered entrance and a slight scale on press. Also exports the small
 * building blocks both cards use (stat chip, overlay pill, formatters).
 */

const MAX_STAGGER_INDEX = 8;
const STAGGER_MS = 55;

type PreviewCardProps = {
	/** Position in the list, used to stagger the entrance animation. */
	index: number;
	visual: React.ReactNode;
	children: React.ReactNode;
	onPress: () => void;
	accessibilityLabel: string;
	/** Draws an accent border, e.g. for the chosen route in a picker. */
	selectedColor?: string;
	style?: StyleProp<ViewStyle>;
};

export default function PreviewCard({ index, visual, children, onPress, accessibilityLabel, selectedColor, style }: Readonly<PreviewCardProps>) {
	const { isDark } = useTheme();
	const intro = useRef(new Animated.Value(0)).current;
	const press = useRef(new Animated.Value(1)).current;

	useEffect(() => {
		Animated.timing(intro, {
			toValue: 1,
			duration: 360,
			delay: Math.min(index, MAX_STAGGER_INDEX) * STAGGER_MS,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start();
	}, [intro, index]);

	const springTo = (toValue: number) => Animated.spring(press, { toValue, friction: 7, tension: 220, useNativeDriver: true }).start();
	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [18, 0] });

	return (
		<Animated.View style={[{ opacity: intro, transform: [{ translateY }, { scale: press }] }, style]}>
			<Pressable
				onPress={onPress}
				onPressIn={() => springTo(0.975)}
				onPressOut={() => springTo(1)}
				accessibilityRole="button"
				accessibilityLabel={accessibilityLabel}
				accessibilityState={selectedColor ? { selected: true } : undefined}
				style={[
					styles.card,
					isDark ? styles.cardDark : styles.cardLight,
					selectedColor ? [styles.cardSelected, { borderColor: selectedColor }] : null,
				]}
			>
				{visual}
				<View style={styles.body}>{children}</View>
			</Pressable>
		</Animated.View>
	);
}

// ─── Building blocks ─────────────────────────────────────────────────────────

type IconSpec = { library: 'MaterialIcons' | 'MaterialCommunityIcons'; name: string };

export function CardIcon({ icon, size, color }: Readonly<{ icon: IconSpec; size: number; color: string }>) {
	if (icon.library === 'MaterialCommunityIcons') {
		return <MaterialCommunityIcons name={icon.name as React.ComponentProps<typeof MaterialCommunityIcons>['name']} size={size} color={color} />;
	}
	return <MaterialIcons name={icon.name as React.ComponentProps<typeof MaterialIcons>['name']} size={size} color={color} />;
}

/** Compact stat with icon, e.g. distance or duration. */
export function StatChip({ icon, label, color }: Readonly<{ icon: IconSpec; label: string; color?: string }>) {
	const { theme, isDark } = useTheme();
	const tint = color ?? (isDark ? '#93c5fd' : GEONEXIA_BLUE);
	return (
		<View style={[styles.chip, { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.045)' }]}>
			<CardIcon icon={icon} size={14} color={tint} />
			<Text style={[styles.chipText, { color: theme.screen.text }]} numberOfLines={1}>
				{label}
			</Text>
		</View>
	);
}

/** Small frosted pill that sits on top of the preview (sport, manual badge). */
export function OverlayPill({ icon, label, color }: Readonly<{ icon?: IconSpec; label: string; color: string }>) {
	const { isDark } = useTheme();
	return (
		<View style={[styles.pill, { backgroundColor: isDark ? 'rgba(15,23,42,0.78)' : 'rgba(255,255,255,0.92)' }]}>
			{icon ? <CardIcon icon={icon} size={14} color={color} /> : null}
			<Text style={[styles.pillText, { color: isDark ? '#f1f5f9' : '#0f172a' }]} numberOfLines={1}>
				{label}
			</Text>
		</View>
	);
}

export function CardTitle({ title, subtitle }: Readonly<{ title: string; subtitle?: string }>) {
	const { theme } = useTheme();
	return (
		<View style={styles.titleBlock}>
			<Text style={[styles.title, { color: theme.screen.text }]} numberOfLines={1}>
				{title}
			</Text>
			{subtitle ? (
				<Text style={[styles.subtitle, { color: theme.screen.placeholder }]} numberOfLines={1}>
					{subtitle}
				</Text>
			) : null}
		</View>
	);
}

export function ChipRow({ children }: Readonly<{ children: React.ReactNode }>) {
	return <View style={styles.chipRow}>{children}</View>;
}

/** Absolute container for pills on top of the preview. */
export function PreviewOverlay({ left, right }: Readonly<{ left?: React.ReactNode; right?: React.ReactNode }>) {
	return (
		<View style={styles.overlay} pointerEvents="none">
			<View style={styles.overlayGroup}>{left}</View>
			<View style={styles.overlayGroup}>{right}</View>
		</View>
	);
}

// ─── Sport metadata ──────────────────────────────────────────────────────────

type SportMeta = { icon: IconSpec; color: string; labelKey: GeonexiaTranslationKeys; usesSpeed: boolean };

const SPORT_META: Record<SportType, SportMeta> = {
	run: { icon: { library: 'MaterialIcons', name: 'directions-run' }, color: GEONEXIA_BLUE, labelKey: GeonexiaTranslationKeys.cards_sport_run, usesSpeed: false },
	walk: { icon: { library: 'MaterialIcons', name: 'directions-walk' }, color: '#16a34a', labelKey: GeonexiaTranslationKeys.cards_sport_walk, usesSpeed: false },
	bicycle: { icon: { library: 'MaterialIcons', name: 'directions-bike' }, color: '#ea580c', labelKey: GeonexiaTranslationKeys.cards_sport_bicycle, usesSpeed: true },
	motorcycle: { icon: { library: 'MaterialCommunityIcons', name: 'motorbike' }, color: '#9333ea', labelKey: GeonexiaTranslationKeys.cards_sport_motorcycle, usesSpeed: true },
	swim: { icon: { library: 'MaterialIcons', name: 'pool' }, color: '#0891b2', labelKey: GeonexiaTranslationKeys.cards_sport_swim, usesSpeed: false },
};

export function getSportMeta(sportType: SportType | undefined): SportMeta {
	return SPORT_META[sportType ?? 'run'] ?? SPORT_META.run;
}

// ─── Formatters ──────────────────────────────────────────────────────────────

function formatNumber(value: number, language: string, fractionDigits: number): string {
	try {
		return value.toLocaleString(language, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
	} catch {
		return value.toFixed(fractionDigits);
	}
}

export function formatCardDistance(km: number, language: string): string {
	if (!(km > 0)) return '0 km';
	if (km < 1) return `${Math.round(km * 1000)} m`;
	return `${formatNumber(km, language, km >= 100 ? 0 : 2)} km`;
}

export function formatCardDuration(totalSeconds: number): string {
	const total = Math.max(0, Math.round(totalSeconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = total % 60;
	const mm = String(minutes).padStart(hours > 0 ? 2 : 1, '0');
	const ss = String(seconds).padStart(2, '0');
	return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatCardPace(minPerKm: number): string {
	if (!(minPerKm > 0) || !Number.isFinite(minPerKm)) return '0:00 /km';
	const totalSeconds = Math.round(minPerKm * 60);
	return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')} /km`;
}

export function formatCardSpeed(kmh: number, language: string): string {
	return `${formatNumber(kmh > 0 ? kmh : 0, language, 1)} km/h`;
}

function isSameDay(a: Date, b: Date): boolean {
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "Heute, 07:15", "Gestern, 07:15", "11. Dez., 07:15" or "11. Dez. 2025, 07:15". */
export function formatCardDateTime(timestamp: number, language: string, labels: { today: string; yesterday: string }): string {
	const date = new Date(timestamp);
	const now = new Date();
	const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
	const time = date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
	if (isSameDay(date, now)) return `${labels.today}, ${time}`;
	if (isSameDay(date, yesterday)) return `${labels.yesterday}, ${time}`;
	const day = date.toLocaleDateString(language, {
		day: 'numeric',
		month: 'short',
		...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
	});
	return `${day}, ${time}`;
}

const styles = StyleSheet.create({
	card: {
		borderRadius: 18,
		overflow: 'hidden',
	},
	cardLight: {
		backgroundColor: '#ffffff',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(15,23,42,0.08)',
		...Platform.select({
			web: { boxShadow: '0px 6px 18px rgba(15,23,42,0.08)' },
			default: { shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
		}),
	},
	cardDark: {
		backgroundColor: '#242424',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255,255,255,0.08)',
	},
	cardSelected: {
		borderWidth: 2,
	},
	body: {
		paddingHorizontal: 14,
		paddingTop: 12,
		paddingBottom: 14,
		gap: 10,
	},
	titleBlock: {
		gap: 2,
	},
	title: {
		fontSize: 17,
		fontWeight: '700',
		letterSpacing: -0.2,
	},
	subtitle: {
		fontSize: 13,
	},
	chipRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 6,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 9,
		paddingVertical: 5,
		borderRadius: 999,
	},
	chipText: {
		fontSize: 13,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	overlay: {
		position: 'absolute',
		top: 10,
		left: 10,
		right: 10,
		flexDirection: 'row',
		justifyContent: 'space-between',
	},
	overlayGroup: {
		flexDirection: 'row',
		gap: 6,
	},
	pill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 9,
		paddingVertical: 4,
		borderRadius: 999,
	},
	pillText: {
		fontSize: 12,
		fontWeight: '700',
	},
});
