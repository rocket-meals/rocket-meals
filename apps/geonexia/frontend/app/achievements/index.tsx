import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	Animated,
	Easing,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSelector } from 'react-redux';
import {
	Ionicons,
	MaterialCommunityIcons,
	MaterialIcons,
	FontAwesome5,
} from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';
import type { Translator } from 'repo-depkit-common';

import { loadActivities, SavedActivity } from '../../helpers/ActivityStorage';
import { HexTileRecord } from '../../helpers/HexTileStorage';
import type { RootState } from '../../store/store';
import EmptyState from '../../components/EmptyState';
import { GEONEXIA_BLUE, GEONEXIA_GREEN } from '../../components/StartupLoader';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import { NumberFormatHelper } from '../../helpers/NumberFormatHelper';

const PRIMARY_COLOR = GEONEXIA_BLUE;
const ICON_FOREGROUND_COLOR = '#ffffff';
/** Darker shade of the brand green for small texts on light backgrounds. */
const UNLOCKED_GREEN = '#2e8b3e';

// ─── Achievement data model ────────────────────────────────────────────────────

type AchievementData = {
	activities: SavedActivity[];
	hexTileRecords: Record<string, HexTileRecord>;
};

type AchievementProgress = {
	current: number;
	goal: number;
};

type AchievementCategory = 'explorer' | 'territory' | 'activities' | 'distance' | 'speed' | 'elevation';

type AchievementDefinition = {
	id: string;
	titleKey: GeonexiaTranslationKeys;
	descriptionKey: GeonexiaTranslationKeys;
	/** Tier colour (bronze, silver, gold, platinum) shown once unlocked. */
	iconBgColor: string;
	category: AchievementCategory;
	renderIcon: (color: string) => React.ReactElement;
	getProgress: (data: AchievementData) => AchievementProgress;
	formatProgress?: (current: number, goal: number, translate: Translator<GeonexiaTranslationKeys>) => string;
};

// ─── Achievement definitions ───────────────────────────────────────────────────

const ACHIEVEMENTS: AchievementDefinition[] = [
	// ── Explorer ─────────────────────────────────────────────────────────────
	{
		id: 'first_tile',
		category: 'explorer',
		titleKey: GeonexiaTranslationKeys.stats_ach_first_tile_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_first_tile_desc,
		iconBgColor: '#cd7f32',
		renderIcon: (color) => <Ionicons name="footsteps-outline" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Math.min(1, Object.values(hexTileRecords).filter((r) => r.walkedOn).length),
			goal: 1,
		}),
	},
	{
		id: 'tiles_50',
		category: 'explorer',
		titleKey: GeonexiaTranslationKeys.stats_ach_tiles_50_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_tiles_50_desc,
		iconBgColor: '#cd7f32',
		renderIcon: (color) => <Ionicons name="map-outline" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Object.values(hexTileRecords).filter((r) => r.walkedOn).length,
			goal: 50,
		}),
	},
	{
		id: 'tiles_200',
		category: 'explorer',
		titleKey: GeonexiaTranslationKeys.stats_ach_tiles_200_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_tiles_200_desc,
		iconBgColor: '#7b8ba5',
		renderIcon: (color) => <Ionicons name="navigate-outline" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Object.values(hexTileRecords).filter((r) => r.walkedOn).length,
			goal: 200,
		}),
	},
	{
		id: 'tiles_1000',
		category: 'explorer',
		titleKey: GeonexiaTranslationKeys.stats_ach_tiles_1000_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_tiles_1000_desc,
		iconBgColor: '#f59e0b',
		renderIcon: (color) => <MaterialCommunityIcons name="earth" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Object.values(hexTileRecords).filter((r) => r.walkedOn).length,
			goal: 1000,
		}),
	},
	{
		id: 'tiles_5000',
		category: 'explorer',
		titleKey: GeonexiaTranslationKeys.stats_ach_tiles_5000_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_tiles_5000_desc,
		iconBgColor: '#3b82f6',
		renderIcon: (color) => <MaterialCommunityIcons name="earth-plus" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Object.values(hexTileRecords).filter((r) => r.walkedOn).length,
			goal: 5000,
		}),
	},

	// ── Territorium ───────────────────────────────────────────────────────────
	{
		id: 'first_enclosure',
		category: 'territory',
		titleKey: GeonexiaTranslationKeys.stats_ach_first_enclosure_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_first_enclosure_desc,
		iconBgColor: '#cd7f32',
		renderIcon: (color) => <MaterialCommunityIcons name="vector-polygon" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Math.min(1, Object.values(hexTileRecords).some((r) => r.enclosedCount > 0) ? 1 : 0),
			goal: 1,
		}),
	},
	{
		id: 'enclosed_tiles_10',
		category: 'territory',
		titleKey: GeonexiaTranslationKeys.stats_ach_enclosed_tiles_10_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_enclosed_tiles_10_desc,
		iconBgColor: '#7b8ba5',
		renderIcon: (color) => <MaterialCommunityIcons name="hexagon-multiple-outline" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Object.values(hexTileRecords).filter((r) => r.enclosedCount > 0).length,
			goal: 10,
		}),
	},
	{
		id: 'enclosed_tiles_50',
		category: 'territory',
		titleKey: GeonexiaTranslationKeys.stats_ach_enclosed_tiles_50_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_enclosed_tiles_50_desc,
		iconBgColor: '#f59e0b',
		renderIcon: (color) => <MaterialCommunityIcons name="hexagon-multiple" size={22} color={color} />,
		getProgress: ({ hexTileRecords }) => ({
			current: Object.values(hexTileRecords).filter((r) => r.enclosedCount > 0).length,
			goal: 50,
		}),
	},

	// ── Erste Schritte / Aktivitäten ─────────────────────────────────────────
	{
		id: 'first_activity',
		category: 'activities',
		titleKey: GeonexiaTranslationKeys.stats_ach_first_activity_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_first_activity_desc,
		iconBgColor: '#cd7f32',
		renderIcon: (color) => <MaterialIcons name="directions-run" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: Math.min(1, activities.length),
			goal: 1,
		}),
	},
	{
		id: 'activities_10',
		category: 'activities',
		titleKey: GeonexiaTranslationKeys.stats_ach_activities_10_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_activities_10_desc,
		iconBgColor: '#cd7f32',
		renderIcon: (color) => <MaterialIcons name="event-repeat" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.length,
			goal: 10,
		}),
	},
	{
		id: 'activities_50',
		category: 'activities',
		titleKey: GeonexiaTranslationKeys.stats_ach_activities_50_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_activities_50_desc,
		iconBgColor: '#7b8ba5',
		renderIcon: (color) => <MaterialCommunityIcons name="medal-outline" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.length,
			goal: 50,
		}),
	},
	{
		id: 'activities_200',
		category: 'activities',
		titleKey: GeonexiaTranslationKeys.stats_ach_activities_200_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_activities_200_desc,
		iconBgColor: '#f59e0b',
		renderIcon: (color) => <MaterialCommunityIcons name="medal" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.length,
			goal: 200,
		}),
	},

	// ── Distanz ───────────────────────────────────────────────────────────────
	{
		id: 'dist_5km',
		category: 'distance',
		titleKey: GeonexiaTranslationKeys.stats_ach_dist_5km_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_dist_5km_desc,
		iconBgColor: '#cd7f32',
		renderIcon: (color) => <MaterialIcons name="straighten" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.distanceKm, 0),
			goal: 5,
		}),
		formatProgress: (cur, goal) => formatKmProgress(cur, goal, 1),
	},
	{
		id: 'dist_halfmarathon',
		category: 'distance',
		titleKey: GeonexiaTranslationKeys.stats_ach_dist_halfmarathon_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_dist_halfmarathon_desc,
		iconBgColor: '#7b8ba5',
		renderIcon: (color) => <MaterialIcons name="directions-run" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.distanceKm, 0),
			goal: 21.1,
		}),
		formatProgress: (cur, goal) => formatKmProgress(cur, goal, 1),
	},
	{
		id: 'dist_marathon',
		category: 'distance',
		titleKey: GeonexiaTranslationKeys.stats_ach_dist_marathon_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_dist_marathon_desc,
		iconBgColor: '#f59e0b',
		renderIcon: (color) => <FontAwesome5 name="running" size={20} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.distanceKm, 0),
			goal: 42.195,
		}),
		formatProgress: (cur, goal) => formatKmProgress(cur, goal, 1),
	},
	{
		id: 'dist_100km',
		category: 'distance',
		titleKey: GeonexiaTranslationKeys.stats_ach_dist_100km_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_dist_100km_desc,
		iconBgColor: '#f59e0b',
		renderIcon: (color) => <MaterialCommunityIcons name="road-variant" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.distanceKm, 0),
			goal: 100,
		}),
		formatProgress: (cur, goal) => formatKmProgress(cur, goal, 1),
	},
	{
		id: 'dist_500km',
		category: 'distance',
		titleKey: GeonexiaTranslationKeys.stats_ach_dist_500km_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_dist_500km_desc,
		iconBgColor: '#3b82f6',
		renderIcon: (color) => <MaterialCommunityIcons name="airplane-takeoff" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.distanceKm, 0),
			goal: 500,
		}),
		formatProgress: (cur, goal) => formatKmProgress(cur, goal, 0),
	},

	// ── Geschwindigkeit ───────────────────────────────────────────────────────
	{
		id: 'pace_5',
		category: 'speed',
		titleKey: GeonexiaTranslationKeys.stats_ach_pace_5_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_pace_5_desc,
		iconBgColor: '#7b8ba5',
		renderIcon: (color) => <MaterialCommunityIcons name="speedometer" size={22} color={color} />,
		getProgress: ({ activities }) => {
			const best = activities
				.filter((a) => a.stats.paceMinPerKm > 0)
				.reduce((min, a) => Math.min(min, a.stats.paceMinPerKm), Infinity);
			return { current: best <= 5 ? 1 : 0, goal: 1 };
		},
		formatProgress: (_cur, _goal, translate) => translate(GeonexiaTranslationKeys.stats_pace_under, { pace: '5:00' }),
	},
	{
		id: 'pace_4',
		category: 'speed',
		titleKey: GeonexiaTranslationKeys.stats_ach_pace_4_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_pace_4_desc,
		iconBgColor: '#f59e0b',
		renderIcon: (color) => <MaterialCommunityIcons name="lightning-bolt" size={22} color={color} />,
		getProgress: ({ activities }) => {
			const best = activities
				.filter((a) => a.stats.paceMinPerKm > 0)
				.reduce((min, a) => Math.min(min, a.stats.paceMinPerKm), Infinity);
			return { current: best <= 4 ? 1 : 0, goal: 1 };
		},
		formatProgress: (_cur, _goal, translate) => translate(GeonexiaTranslationKeys.stats_pace_under, { pace: '4:00' }),
	},

	// ── Höhenmeter ────────────────────────────────────────────────────────────
	{
		id: 'elevation_500',
		category: 'elevation',
		titleKey: GeonexiaTranslationKeys.stats_ach_elevation_500_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_elevation_500_desc,
		iconBgColor: '#cd7f32',
		renderIcon: (color) => <Ionicons name="trending-up-outline" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.elevationGainM, 0),
			goal: 500,
		}),
		formatProgress: (cur, goal) => `${NumberFormatHelper.formatInteger(cur)} / ${NumberFormatHelper.formatInteger(goal)} m`,
	},
	{
		id: 'elevation_5000',
		category: 'elevation',
		titleKey: GeonexiaTranslationKeys.stats_ach_elevation_5000_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_elevation_5000_desc,
		iconBgColor: '#7b8ba5',
		renderIcon: (color) => <MaterialCommunityIcons name="image-filter-hdr" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.elevationGainM, 0),
			goal: 5000,
		}),
		formatProgress: (cur, goal) => `${NumberFormatHelper.formatInteger(cur)} / ${NumberFormatHelper.formatInteger(goal)} m`,
	},
	{
		id: 'elevation_20000',
		category: 'elevation',
		titleKey: GeonexiaTranslationKeys.stats_ach_elevation_20000_title,
		descriptionKey: GeonexiaTranslationKeys.stats_ach_elevation_20000_desc,
		iconBgColor: '#f59e0b',
		renderIcon: (color) => <MaterialCommunityIcons name="summit" size={22} color={color} />,
		getProgress: ({ activities }) => ({
			current: activities.reduce((sum, a) => sum + a.stats.elevationGainM, 0),
			goal: 20000,
		}),
		formatProgress: (cur, goal) => `${NumberFormatHelper.formatInteger(cur)} / ${NumberFormatHelper.formatInteger(goal)} m`,
	},
];

const CATEGORY_ORDER: { category: AchievementCategory; titleKey: GeonexiaTranslationKeys }[] = [
	{ category: 'explorer', titleKey: GeonexiaTranslationKeys.stats_category_explorer },
	{ category: 'territory', titleKey: GeonexiaTranslationKeys.stats_category_territory },
	{ category: 'activities', titleKey: GeonexiaTranslationKeys.stats_category_activities },
	{ category: 'distance', titleKey: GeonexiaTranslationKeys.stats_category_distance },
	{ category: 'speed', titleKey: GeonexiaTranslationKeys.stats_category_speed },
	{ category: 'elevation', titleKey: GeonexiaTranslationKeys.stats_category_elevation },
];

// ─── Helper functions ──────────────────────────────────────────────────────────

type EvaluatedAchievement = {
	definition: AchievementDefinition;
	current: number;
	goal: number;
	ratio: number;
	unlocked: boolean;
};

function evaluate(def: AchievementDefinition, data: AchievementData): EvaluatedAchievement {
	const { current, goal } = def.getProgress(data);
	const ratio = goal > 0 ? Math.max(0, Math.min(1, current / goal)) : 0;
	return { definition: def, current, goal, ratio, unlocked: current >= goal };
}

/** "15,6 / 21,1 km": the goal keeps its decimal only when it has one. */
function formatKmProgress(current: number, goal: number, fractionDigits: number): string {
	const goalDigits = Number.isInteger(goal) ? 0 : 1;
	return `${NumberFormatHelper.formatDecimal(current, fractionDigits)} / ${NumberFormatHelper.formatDecimal(goal, goalDigits)} km`;
}

function formatProgressText(item: EvaluatedAchievement, translate: Translator<GeonexiaTranslationKeys>): string {
	const { definition, current, goal } = item;
	if (definition.formatProgress) return definition.formatProgress(current, goal, translate);
	return `${NumberFormatHelper.formatInteger(Math.min(current, goal))} / ${NumberFormatHelper.formatInteger(goal)}`;
}

/** Fade and slide in, staggered by `index`. */
function useEntrance(index: number): { opacity: Animated.Value; transform: { translateY: Animated.AnimatedInterpolation<number> }[] } {
	const intro = useRef(new Animated.Value(0)).current;
	useEffect(() => {
		Animated.timing(intro, {
			toValue: 1,
			duration: 420,
			delay: Math.min(index, 8) * 70,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start();
	}, [intro, index]);
	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
	return { opacity: intro, transform: [{ translateY }] };
}

// ─── Progress ring (plain Views, two rotating half rings) ─────────────────────

type ProgressRingProps = {
	progress: number;
	size: number;
	stroke: number;
	color: string;
	trackColor: string;
	children?: React.ReactNode;
};

function ProgressRing({ progress, size, stroke, color, trackColor, children }: Readonly<ProgressRingProps>) {
	const half = size / 2;
	const clamped = Math.max(0, Math.min(1, progress));
	const rightDeg = Math.min(clamped, 0.5) * 360;
	const leftDeg = Math.max(0, clamped - 0.5) * 360;
	return (
		<View style={{ width: size, height: size }}>
			<View style={[StyleSheet.absoluteFill, { borderRadius: half, borderWidth: stroke, borderColor: trackColor }]} />
			{rightDeg > 0 ? (
				<View style={[styles.ringClip, { left: half, width: half, height: size }]}>
					<View style={[styles.ringRotor, { left: -half, width: size, height: size, transform: [{ rotate: `${rightDeg}deg` }] }]}>
						<View
							style={{
								width: half,
								height: size,
								borderTopLeftRadius: half,
								borderBottomLeftRadius: half,
								borderWidth: stroke,
								borderRightWidth: 0,
								borderColor: color,
							}}
						/>
					</View>
				</View>
			) : null}
			{leftDeg > 0 ? (
				<View style={[styles.ringClip, { left: 0, width: half, height: size }]}>
					<View style={[styles.ringRotor, { left: 0, width: size, height: size, transform: [{ rotate: `${leftDeg}deg` }] }]}>
						<View
							style={{
								position: 'absolute',
								left: half,
								width: half,
								height: size,
								borderTopRightRadius: half,
								borderBottomRightRadius: half,
								borderWidth: stroke,
								borderLeftWidth: 0,
								borderColor: color,
							}}
						/>
					</View>
				</View>
			) : null}
			<View style={[StyleSheet.absoluteFill, styles.ringCenter]}>{children}</View>
		</View>
	);
}

// ─── Hero card ─────────────────────────────────────────────────────────────────

type HeroProps = {
	unlockedCount: number;
	total: number;
	next: EvaluatedAchievement | undefined;
};

function AchievementsHero({ unlockedCount, total, next }: Readonly<HeroProps>) {
	const { translate } = useTranslation();
	const entrance = useEntrance(0);
	const ratio = total > 0 ? unlockedCount / total : 0;
	return (
		<Animated.View style={[styles.hero, entrance]}>
			<MaterialCommunityIcons name="hexagon-outline" size={180} color="rgba(255,255,255,0.08)" style={styles.heroWatermark} />
			<View style={styles.heroTop}>
				<ProgressRing progress={ratio} size={84} stroke={8} color="#ffffff" trackColor="rgba(255,255,255,0.22)">
					<MaterialCommunityIcons name="trophy" size={30} color={ICON_FOREGROUND_COLOR} />
				</ProgressRing>
				<View style={styles.heroText}>
					<Text style={styles.heroLabel}>{translate(GeonexiaTranslationKeys.stats_achievements_unlocked)}</Text>
					<View style={styles.heroValueRow}>
						<Text style={styles.heroValue}>{unlockedCount}</Text>
						<Text style={styles.heroValueTotal}>
							{translate(GeonexiaTranslationKeys.stats_achievements_of, { total })}
						</Text>
					</View>
					<Text style={styles.heroPercent}>{Math.round(ratio * 100)} %</Text>
				</View>
			</View>
			<View style={styles.heroNext}>
				{next ? (
					<>
						<View style={styles.heroNextHeader}>
							<Text style={styles.heroNextLabel}>{translate(GeonexiaTranslationKeys.stats_achievements_next)}</Text>
							<Text style={styles.heroNextPercent}>{Math.round(next.ratio * 100)} %</Text>
						</View>
						<View style={styles.heroNextRow}>
							{next.definition.renderIcon(ICON_FOREGROUND_COLOR)}
							<Text style={styles.heroNextTitle} numberOfLines={1}>
								{translate(next.definition.titleKey)}
							</Text>
						</View>
						<View style={styles.heroTrack}>
							<View style={[styles.heroFill, { width: `${Math.max(3, next.ratio * 100)}%` }]} />
						</View>
					</>
				) : (
					<View style={styles.heroNextRow}>
						<Ionicons name="sparkles" size={18} color={ICON_FOREGROUND_COLOR} />
						<Text style={styles.heroNextTitle}>{translate(GeonexiaTranslationKeys.stats_achievements_all_done)}</Text>
					</View>
				)}
			</View>
		</Animated.View>
	);
}

// ─── Achievement row ───────────────────────────────────────────────────────────

function HexBadge({ item }: Readonly<{ item: EvaluatedAchievement }>) {
	const { theme, isDark } = useTheme();
	const { unlocked, definition } = item;
	const lockedFill = isDark ? '#3a3a3a' : '#d4d4d4';
	const lockedIcon = isDark ? '#8a8a8a' : '#8f8f8f';
	return (
		<View style={styles.badge}>
			<MaterialCommunityIcons
				name="hexagon"
				size={52}
				color={unlocked ? definition.iconBgColor : lockedFill}
				style={styles.badgeHex}
			/>
			{unlocked ? null : (
				<MaterialCommunityIcons name="hexagon-outline" size={52} color={theme.screen.border} style={styles.badgeHex} />
			)}
			{definition.renderIcon(unlocked ? ICON_FOREGROUND_COLOR : lockedIcon)}
			{unlocked ? (
				<View style={[styles.badgeCheck, { borderColor: theme.screen.iconBg }]}>
					<Ionicons name="checkmark" size={10} color={ICON_FOREGROUND_COLOR} />
				</View>
			) : null}
		</View>
	);
}

function AchievementRow({ item, showSeparator }: Readonly<{ item: EvaluatedAchievement; showSeparator: boolean }>) {
	const { theme, isDark } = useTheme();
	const { translate } = useTranslation();
	const { unlocked, definition, ratio } = item;
	const title = translate(definition.titleKey);
	const description = translate(definition.descriptionKey);
	const trackColor = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';
	return (
		<View>
			<View
				style={styles.row}
				accessible
				accessibilityLabel={`${title}. ${description}. ${unlocked ? translate(GeonexiaTranslationKeys.stats_achievement_unlocked_badge) : formatProgressText(item, translate)}`}
			>
				<HexBadge item={item} />
				<View style={styles.rowBody}>
					<View style={styles.rowTitleLine}>
						<Text
							style={[styles.rowTitle, { color: unlocked ? theme.screen.text : theme.screen.placeholder }]}
							numberOfLines={1}
						>
							{title}
						</Text>
						{unlocked ? (
							<View style={[styles.unlockedPill, { backgroundColor: isDark ? 'rgba(76,175,80,0.22)' : 'rgba(76,175,80,0.16)' }]}>
								<Ionicons name="checkmark-circle" size={12} color={isDark ? GEONEXIA_GREEN : UNLOCKED_GREEN} />
								<Text style={[styles.unlockedPillText, { color: isDark ? GEONEXIA_GREEN : UNLOCKED_GREEN }]}>
									{translate(GeonexiaTranslationKeys.stats_achievement_unlocked_badge)}
								</Text>
							</View>
						) : null}
					</View>
					<Text style={[styles.rowDescription, { color: theme.screen.placeholder }]}>{description}</Text>
					{unlocked ? null : (
						<View style={styles.progressLine}>
							<View style={[styles.progressTrack, { backgroundColor: trackColor }]}>
								<View style={[styles.progressFill, { width: `${ratio * 100}%` }]} />
							</View>
							<Text style={[styles.progressText, { color: theme.screen.placeholder }]} numberOfLines={1}>
								{formatProgressText(item, translate)}
							</Text>
						</View>
					)}
				</View>
			</View>
			{showSeparator ? <View style={[styles.separator, { backgroundColor: theme.screen.background }]} /> : null}
		</View>
	);
}

// ─── Category card ─────────────────────────────────────────────────────────────

type CategoryCardProps = {
	title: string;
	items: EvaluatedAchievement[];
	index: number;
};

function CategoryCard({ title, items, index }: Readonly<CategoryCardProps>) {
	const { theme } = useTheme();
	const entrance = useEntrance(index + 1);
	const unlocked = items.filter((i) => i.unlocked).length;
	const complete = unlocked === items.length;
	return (
		<Animated.View style={entrance}>
			<View style={styles.categoryHeader}>
				<Text style={[styles.categoryTitle, { color: theme.screen.placeholder }]}>{title}</Text>
				<View style={[styles.categoryCount, { backgroundColor: complete ? GEONEXIA_GREEN : theme.screen.iconBg }]}>
					<Text style={[styles.categoryCountText, { color: complete ? ICON_FOREGROUND_COLOR : theme.screen.placeholder }]}>
						{unlocked} / {items.length}
					</Text>
				</View>
			</View>
			<View style={[styles.categoryCard, { backgroundColor: theme.screen.iconBg }]}>
				{items.map((item, i) => (
					<AchievementRow key={item.definition.id} item={item} showSeparator={i < items.length - 1} />
				))}
			</View>
		</Animated.View>
	);
}

// ─── Main screen ───────────────────────────────────────────────────────────────

export default function AchievementsScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const hexTileRecords = useSelector((state: RootState) => state.hexTiles.records);
	const [activities, setActivities] = useState<SavedActivity[]>([]);

	useFocusEffect(
		useCallback(() => {
			loadActivities()
				.then(setActivities)
				.catch((err) => console.warn('[AchievementsScreen] Failed to load activities:', err));
		}, []),
	);

	const evaluated = useMemo(() => {
		const data: AchievementData = { activities, hexTileRecords };
		return ACHIEVEMENTS.map((def) => evaluate(def, data));
	}, [activities, hexTileRecords]);

	const unlockedCount = evaluated.filter((e) => e.unlocked).length;
	// The locked achievement that is closest to being unlocked.
	const next = evaluated
		.filter((e) => !e.unlocked)
		.reduce<EvaluatedAchievement | undefined>((best, e) => (best === undefined || e.ratio > best.ratio ? e : best), undefined);
	const isEmpty = activities.length === 0 && Object.keys(hexTileRecords).length === 0;

	return (
		<View style={[styles.container, { backgroundColor: theme.screen.background }]}>
			<ScrollView contentContainerStyle={styles.scrollContent}>
				<AchievementsHero unlockedCount={unlockedCount} total={ACHIEVEMENTS.length} next={next} />

				{isEmpty ? (
					<EmptyState
						renderIcon={(color) => <Ionicons name="trophy-outline" size={36} color={color} />}
						title={translate(GeonexiaTranslationKeys.stats_achievements_empty_hint)}
						style={styles.empty}
					/>
				) : null}

				{CATEGORY_ORDER.map(({ category, titleKey }, index) => (
					<CategoryCard
						key={category}
						title={translate(titleKey)}
						items={evaluated.filter((e) => e.definition.category === category)}
						index={index}
					/>
				))}
			</ScrollView>
		</View>
	);
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	scrollContent: {
		paddingVertical: 16,
		paddingHorizontal: 16,
		paddingBottom: 32,
	},
	empty: {
		marginTop: 8,
	},

	// Hero
	hero: {
		backgroundColor: PRIMARY_COLOR,
		borderRadius: 20,
		padding: 18,
		overflow: 'hidden',
	},
	heroWatermark: {
		position: 'absolute',
		right: -50,
		top: -40,
	},
	heroTop: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 18,
	},
	heroText: {
		flex: 1,
	},
	heroLabel: {
		fontSize: 13,
		color: 'rgba(255,255,255,0.85)',
		fontWeight: '600',
	},
	heroValueRow: {
		flexDirection: 'row',
		alignItems: 'baseline',
		gap: 6,
	},
	heroValue: {
		fontSize: 40,
		fontWeight: '800',
		color: ICON_FOREGROUND_COLOR,
		letterSpacing: -1,
	},
	heroValueTotal: {
		fontSize: 17,
		fontWeight: '600',
		color: 'rgba(255,255,255,0.85)',
	},
	heroPercent: {
		fontSize: 12,
		fontWeight: '700',
		color: 'rgba(255,255,255,0.75)',
	},
	heroNext: {
		marginTop: 16,
		padding: 12,
		borderRadius: 14,
		backgroundColor: 'rgba(255,255,255,0.14)',
		gap: 8,
	},
	heroNextHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
	},
	heroNextLabel: {
		fontSize: 11,
		fontWeight: '700',
		letterSpacing: 0.6,
		textTransform: 'uppercase',
		color: 'rgba(255,255,255,0.8)',
	},
	heroNextPercent: {
		fontSize: 12,
		fontWeight: '700',
		color: ICON_FOREGROUND_COLOR,
	},
	heroNextRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	heroNextTitle: {
		flex: 1,
		fontSize: 16,
		fontWeight: '700',
		color: ICON_FOREGROUND_COLOR,
	},
	heroTrack: {
		height: 6,
		borderRadius: 3,
		backgroundColor: 'rgba(255,255,255,0.25)',
		overflow: 'hidden',
	},
	heroFill: {
		height: 6,
		borderRadius: 3,
		backgroundColor: ICON_FOREGROUND_COLOR,
	},

	// Ring
	ringClip: {
		position: 'absolute',
		top: 0,
		overflow: 'hidden',
	},
	ringRotor: {
		position: 'absolute',
		top: 0,
	},
	ringCenter: {
		alignItems: 'center',
		justifyContent: 'center',
	},

	// Category
	categoryHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 22,
		marginBottom: 8,
		paddingHorizontal: 4,
	},
	categoryTitle: {
		fontSize: 13,
		fontWeight: '700',
		letterSpacing: 0.8,
		textTransform: 'uppercase',
	},
	categoryCount: {
		paddingHorizontal: 8,
		paddingVertical: 2,
		borderRadius: 10,
	},
	categoryCountText: {
		fontSize: 12,
		fontWeight: '700',
	},
	categoryCard: {
		borderRadius: 16,
		overflow: 'hidden',
	},

	// Row
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 14,
		paddingVertical: 12,
		gap: 12,
	},
	rowBody: {
		flex: 1,
		gap: 2,
	},
	rowTitleLine: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	rowTitle: {
		flexShrink: 1,
		fontSize: 16,
		fontWeight: '700',
	},
	rowDescription: {
		fontSize: 13,
		lineHeight: 18,
	},
	unlockedPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 3,
		paddingHorizontal: 7,
		paddingVertical: 2,
		borderRadius: 10,
	},
	unlockedPillText: {
		fontSize: 11,
		fontWeight: '700',
	},
	progressLine: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 6,
	},
	progressTrack: {
		flex: 1,
		height: 6,
		borderRadius: 3,
		overflow: 'hidden',
	},
	progressFill: {
		height: 6,
		borderRadius: 3,
		backgroundColor: PRIMARY_COLOR,
	},
	progressText: {
		fontSize: 12,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	separator: {
		height: 2,
		marginLeft: 78,
	},

	// Badge
	badge: {
		width: 52,
		height: 52,
		alignItems: 'center',
		justifyContent: 'center',
	},
	badgeHex: {
		position: 'absolute',
	},
	badgeCheck: {
		position: 'absolute',
		right: 0,
		bottom: 2,
		width: 18,
		height: 18,
		borderRadius: 9,
		borderWidth: 2,
		backgroundColor: GEONEXIA_GREEN,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
