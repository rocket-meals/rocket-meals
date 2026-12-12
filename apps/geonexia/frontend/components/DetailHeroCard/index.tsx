import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';
import { GEONEXIA_BLUE } from '../StartupLoader';
import { getAppLanguage } from '../../hooks/useTranslation';

export type DetailHeroStat = {
	/** Stable key, also used as testID suffix. */
	key: string;
	icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
	/** Accent colour of the tile, a 6 digit hex colour like #2563eb. */
	color: string;
	value: string;
	unit?: string;
	label: string;
};

type DetailHeroCardProps = {
	/** Icon shown inside the hexagon badge next to the title. */
	icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
	accentColor?: string;
	/** Small uppercase line above the title, e.g. the sport type. */
	eyebrow?: string;
	title: string;
	subtitle?: string;
	stats: DetailHeroStat[];
	/** Number of stat tiles per row. */
	columns?: 2 | 3;
	/** Optional content below the stat grid (chips, actions). */
	footer?: React.ReactNode;
	style?: StyleProp<ViewStyle>;
};

const BADGE_SIZE = 52;
const GRID_GAP = 8;

/** Adds an alpha channel to a #rrggbb colour. */
function withAlpha(hex: string, alpha: number): string {
	const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
		.toString(16)
		.padStart(2, '0');
	return `${hex}${a}`;
}

function StatTile({ stat, columns, index }: Readonly<{ stat: DetailHeroStat; columns: number; index: number }>) {
	const { theme, isDark } = useTheme();
	const intro = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		Animated.timing(intro, {
			toValue: 1,
			duration: 320,
			delay: 80 + index * 45,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start();
	}, [intro, index]);

	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });

	return (
		<Animated.View
			testID={`detail-hero-stat-${stat.key}`}
			style={[
				styles.tile,
				{
					width: `${(100 - (columns - 1) * 2.4) / columns}%`,
					backgroundColor: withAlpha(stat.color, isDark ? 0.16 : 0.08),
					borderColor: withAlpha(stat.color, isDark ? 0.3 : 0.16),
					opacity: intro,
					transform: [{ translateY }],
				},
			]}
		>
			<View style={[styles.tileIcon, { backgroundColor: stat.color }]}>
				<MaterialCommunityIcons name={stat.icon} size={15} color="#ffffff" />
			</View>
			<View style={styles.tileValueRow}>
				<Text style={[styles.tileValue, { color: theme.screen.text }]} numberOfLines={1} adjustsFontSizeToFit>
					{stat.value}
				</Text>
				{stat.unit ? (
					<Text style={[styles.tileUnit, { color: theme.screen.placeholder }]} numberOfLines={1}>
						{stat.unit}
					</Text>
				) : null}
			</View>
			<Text style={[styles.tileLabel, { color: theme.screen.placeholder }]} numberOfLines={1}>
				{stat.label}
			</Text>
		</Animated.View>
	);
}

/**
 * Hero block for the activity and route detail screens: hexagon badge, title,
 * subtitle and a grid of big stat tiles in the brand colours. It sits below
 * the map and never covers it, so the map attribution stays visible.
 */
export default function DetailHeroCard({
	icon,
	accentColor = GEONEXIA_BLUE,
	eyebrow,
	title,
	subtitle,
	stats,
	columns = 3,
	footer,
	style,
}: Readonly<DetailHeroCardProps>) {
	const { theme, isDark } = useTheme();
	const intro = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		Animated.timing(intro, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
	}, [intro]);

	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [18, 0] });

	return (
		<Animated.View
			testID="detail-hero-card"
			style={[
				styles.card,
				{
					backgroundColor: isDark ? theme.screen.iconBg : theme.screen.background,
					borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
					marginTop: 12,
					opacity: intro,
					transform: [{ translateY }],
				},
				style,
			]}
		>
			<View style={styles.header}>
				<View style={styles.badge}>
					<MaterialCommunityIcons name="hexagon" size={BADGE_SIZE} color={accentColor} style={styles.badgeLayer} />
					<MaterialCommunityIcons name={icon} size={24} color="#ffffff" />
				</View>
				<View style={styles.headerText}>
					{eyebrow ? (
						<Text style={[styles.eyebrow, { color: accentColor }]} numberOfLines={1}>
							{eyebrow}
						</Text>
					) : null}
					<Text style={[styles.title, { color: theme.screen.text }]} numberOfLines={2}>
						{title}
					</Text>
					{subtitle ? (
						<Text style={[styles.subtitle, { color: theme.screen.placeholder }]} numberOfLines={2}>
							{subtitle}
						</Text>
					) : null}
				</View>
			</View>

			{stats.length > 0 && (
				<View style={styles.grid}>
					{stats.map((stat, index) => (
						<StatTile key={stat.key} stat={stat} columns={columns} index={index} />
					))}
				</View>
			)}

			{footer}
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	card: {
		marginHorizontal: 12,
		borderRadius: 22,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 16,
		gap: 14,
		zIndex: 2,
		shadowColor: '#0f172a',
		shadowOffset: { width: 0, height: 6 },
		shadowOpacity: 0.12,
		shadowRadius: 16,
		elevation: 6,
	},
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	badge: {
		width: BADGE_SIZE,
		height: BADGE_SIZE,
		alignItems: 'center',
		justifyContent: 'center',
	},
	badgeLayer: {
		position: 'absolute',
	},
	headerText: {
		flex: 1,
		gap: 2,
	},
	eyebrow: {
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.8,
		textTransform: 'uppercase',
	},
	title: {
		fontSize: 22,
		fontWeight: '800',
		letterSpacing: -0.3,
	},
	subtitle: {
		fontSize: 13,
		fontWeight: '500',
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		rowGap: GRID_GAP,
	},
	tile: {
		borderRadius: 14,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 10,
		gap: 6,
		minHeight: 92,
	},
	tileIcon: {
		width: 26,
		height: 26,
		borderRadius: 8,
		alignItems: 'center',
		justifyContent: 'center',
	},
	tileValueRow: {
		flexDirection: 'row',
		alignItems: 'baseline',
		gap: 3,
	},
	tileValue: {
		fontSize: 20,
		fontWeight: '800',
		letterSpacing: -0.4,
		flexShrink: 1,
	},
	tileUnit: {
		fontSize: 12,
		fontWeight: '600',
	},
	tileLabel: {
		fontSize: 12,
		fontWeight: '500',
	},
});

// ─── Shared helpers for the detail screens ────────────────────────────────────

type HeroIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const SPORT_HERO_ICONS: Record<string, HeroIconName> = {
	run: 'run',
	walk: 'walk',
	bicycle: 'bike',
	motorcycle: 'motorbike',
	swim: 'swim',
};

/** Icon for the hero badge of a sport type, a hexagon when the sport is unknown. */
export function getSportHeroIcon(sportType: string | undefined | null): HeroIconName {
	return (sportType ? SPORT_HERO_ICONS[sportType] : undefined) ?? 'hexagon-multiple';
}

/** Compact date for the hero subtitle, e.g. "So., 6. Dez. 2026". */
export function formatHeroDate(timestamp: number): string {
	return new Date(timestamp).toLocaleDateString(getAppLanguage(), {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		year: 'numeric',
	});
}

/** Splits a distance into a big value and a small unit for a stat tile. */
export function splitDistance(km: number): { value: string; unit: string } {
	if (km < 1) return { value: String(Math.round(km * 1000)), unit: 'm' };
	return { value: km.toLocaleString(getAppLanguage(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }), unit: 'km' };
}

/** Formats a duration as h:mm (unit h) or m:ss (unit min). */
export function splitDuration(seconds: number): { value: string; unit: string } {
	const total = Math.max(0, Math.round(seconds));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	if (h > 0) return { value: `${h}:${String(m).padStart(2, '0')}`, unit: 'h' };
	return { value: `${m}:${String(s).padStart(2, '0')}`, unit: 'min' };
}

/** Formats a pace in min/km as m:ss with unit /km. */
export function splitPace(minPerKm: number): { value: string; unit: string } {
	if (minPerKm <= 0 || !Number.isFinite(minPerKm)) return { value: '--:--', unit: '/km' };
	const totalSeconds = Math.round(minPerKm * 60);
	const m = Math.floor(totalSeconds / 60);
	const s = totalSeconds % 60;
	return { value: `${m}:${String(s).padStart(2, '0')}`, unit: '/km' };
}

/** Pill shaped action button used in the hero footer. */
export function DetailHeroAction({
	icon,
	label,
	onPress,
	variant = 'primary',
	color = GEONEXIA_BLUE,
	testID,
}: Readonly<{
	icon: HeroIconName;
	label: string;
	onPress: () => void;
	variant?: 'primary' | 'tinted';
	color?: string;
	testID?: string;
}>) {
	const { isDark } = useTheme();
	const isPrimary = variant === 'primary';
	return (
		<TouchableOpacity
			testID={testID}
			accessibilityRole="button"
			accessibilityLabel={label}
			onPress={onPress}
			activeOpacity={0.8}
			style={[actionStyles.button, { backgroundColor: isPrimary ? color : withAlpha(color, isDark ? 0.22 : 0.1) }]}
		>
			<MaterialCommunityIcons name={icon} size={18} color={isPrimary ? '#ffffff' : color} />
			<Text style={[actionStyles.label, { color: isPrimary ? '#ffffff' : color }]} numberOfLines={1}>
				{label}
			</Text>
		</TouchableOpacity>
	);
}

/** Horizontal row for {@link DetailHeroAction} buttons. */
export function DetailHeroActionRow({ children }: Readonly<{ children: React.ReactNode }>) {
	return <View style={actionStyles.row}>{children}</View>;
}

const actionStyles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		gap: 8,
	},
	button: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
		paddingVertical: 11,
		paddingHorizontal: 12,
		borderRadius: 12,
	},
	label: {
		fontSize: 14,
		fontWeight: '700',
		flexShrink: 1,
	},
});
