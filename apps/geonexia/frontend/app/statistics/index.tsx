import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
	MaterialIcons,
	MaterialCommunityIcons,
	Ionicons,
} from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';

import { loadActivities, SavedActivity } from '../../helpers/ActivityStorage';
import { SPORT_TYPES, SportType, SportTypeDefinition } from '../../store/sportTypeSlice';
import ActivityAggregateStatsSection from '../../components/ActivityAggregateStatsSection';
import { GEONEXIA_BLUE } from '../../components/StartupLoader';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import { NumberFormatHelper } from '../../helpers/NumberFormatHelper';

const PRIMARY_COLOR = GEONEXIA_BLUE;
const WEEKS_IN_CHART = 12;
const CHART_HEIGHT = 96;
const DAY_MS = 24 * 60 * 60 * 1000;

type SportFilter = SportType | 'all';

const SPORT_LABEL_KEYS: Record<SportType, GeonexiaTranslationKeys> = {
	run: GeonexiaTranslationKeys.stats_sport_run,
	walk: GeonexiaTranslationKeys.stats_sport_walk,
	bicycle: GeonexiaTranslationKeys.stats_sport_bicycle,
	motorcycle: GeonexiaTranslationKeys.stats_sport_motorcycle,
	swim: GeonexiaTranslationKeys.stats_sport_swim,
};

function renderSportIcon(def: SportTypeDefinition, color: string, size: number): React.ReactElement {
	if (def.iconLibrary === 'MaterialCommunityIcons') {
		return (
			<MaterialCommunityIcons
				name={def.iconName as React.ComponentProps<typeof MaterialCommunityIcons>['name']}
				size={size}
				color={color}
			/>
		);
	}
	return (
		<MaterialIcons
			name={def.iconName as React.ComponentProps<typeof MaterialIcons>['name']}
			size={size}
			color={color}
		/>
	);
}

// ─── Week helpers ─────────────────────────────────────────────────────────────

/** Local midnight of the Monday of the week containing `date`. */
function startOfWeek(date: Date): Date {
	const daysSinceMonday = (date.getDay() + 6) % 7;
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday);
}

function getISOWeekNumber(date: Date): number {
	const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
	const dayNum = d.getUTCDay() || 7;
	d.setUTCDate(d.getUTCDate() + 4 - dayNum);
	const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
	return Math.ceil(((d.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
}

type WeekBucket = { start: Date; weekNumber: number; distanceKm: number };

/** Sums the distance of the activities per calendar week, oldest week first. */
function buildWeeklyBuckets(activities: SavedActivity[], weeks: number, now: Date): WeekBucket[] {
	const currentStart = startOfWeek(now);
	return Array.from({ length: weeks }, (_, i) => {
		const offset = weeks - 1 - i;
		const start = new Date(currentStart.getFullYear(), currentStart.getMonth(), currentStart.getDate() - offset * 7);
		const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
		const distanceKm = activities
			.filter((a) => a.startedAt >= start.getTime() && a.startedAt < end.getTime())
			.reduce((sum, a) => sum + (a.stats?.distanceKm ?? 0), 0);
		return { start, weekNumber: getISOWeekNumber(start), distanceKm };
	});
}

function formatKm(km: number): string {
	return km >= 100 ? `${Math.round(km)} km` : `${NumberFormatHelper.formatDecimal(km, 1)} km`;
}

// ─── Weekly distance chart ────────────────────────────────────────────────────

function WeeklyDistanceCard({ activities }: Readonly<{ activities: SavedActivity[] }>) {
	const { theme, isDark } = useTheme();
	const { translate } = useTranslation();
	const grow = useRef(new Animated.Value(0)).current;

	const buckets = useMemo(() => buildWeeklyBuckets(activities, WEEKS_IN_CHART, new Date()), [activities]);
	const maxKm = Math.max(...buckets.map((b) => b.distanceKm), 0.1);
	const maxIndex = buckets.findIndex((b) => b.distanceKm === maxKm);
	const thisWeek = buckets[buckets.length - 1]?.distanceKm ?? 0;
	const average = buckets.reduce((sum, b) => sum + b.distanceKm, 0) / buckets.length;

	useEffect(() => {
		grow.setValue(0);
		Animated.timing(grow, {
			toValue: 1,
			duration: 650,
			delay: 150,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start();
	}, [grow, activities]);

	const mutedBar = isDark ? 'rgba(96,165,250,0.35)' : 'rgba(37,99,235,0.22)';

	return (
		<View style={[styles.card, { backgroundColor: theme.screen.iconBg }]}>
			<View style={styles.cardHeader}>
				<View style={styles.cardHeaderText}>
					<Text style={[styles.cardTitle, { color: theme.screen.text }]}>
						{translate(GeonexiaTranslationKeys.stats_weekly_title)}
					</Text>
					<Text style={[styles.cardSubtitle, { color: theme.screen.placeholder }]}>
						{translate(GeonexiaTranslationKeys.stats_weekly_subtitle, { count: WEEKS_IN_CHART })}
					</Text>
				</View>
				<View style={styles.cardHeaderValue}>
					<Text style={[styles.cardSubtitle, { color: theme.screen.placeholder }]}>
						{translate(GeonexiaTranslationKeys.stats_weekly_this_week)}
					</Text>
					<Text style={[styles.cardValue, { color: theme.screen.text }]}>{formatKm(thisWeek)}</Text>
				</View>
			</View>

			<View style={styles.chartArea}>
				<View style={[styles.averageLine, { bottom: (average / maxKm) * CHART_HEIGHT, borderColor: theme.screen.placeholder }]} />
				{buckets.map((bucket, i) => {
					const isCurrent = i === buckets.length - 1;
					const height = Math.max(4, (bucket.distanceKm / maxKm) * CHART_HEIGHT);
					const scaleY = grow;
					const translateY = grow.interpolate({ inputRange: [0, 1], outputRange: [height / 2, 0] });
					const showValue = bucket.distanceKm > 0 && (isCurrent || i === maxIndex);
					return (
						<View key={bucket.start.getTime()} style={styles.barColumn}>
							{showValue ? (
								<Text style={[styles.barValue, { color: theme.screen.text }]} numberOfLines={1}>
									{NumberFormatHelper.formatDecimal(bucket.distanceKm, 1)}
								</Text>
							) : null}
							<Animated.View
								style={[
									styles.bar,
									{
										height,
										backgroundColor: isCurrent ? PRIMARY_COLOR : mutedBar,
										opacity: bucket.distanceKm > 0 ? 1 : 0.5,
										transform: [{ translateY }, { scaleY }],
									},
								]}
							/>
						</View>
					);
				})}
			</View>
			<View style={[styles.axis, { backgroundColor: theme.screen.border }]} />
			<View style={styles.labelRow}>
				{buckets.map((bucket, i) => {
					const isCurrent = i === buckets.length - 1;
					const showLabel = (buckets.length - 1 - i) % 3 === 0;
					return (
						<View key={bucket.start.getTime()} style={styles.axisLabelCell}>
							{showLabel ? (
								<Text
									style={[
										styles.axisLabel,
										{ color: isCurrent ? PRIMARY_COLOR : theme.screen.placeholder, fontWeight: isCurrent ? '700' : '500' },
									]}
								>
									{translate(GeonexiaTranslationKeys.stats_week_label, { week: bucket.weekNumber })}
								</Text>
							) : null}
						</View>
					);
				})}
			</View>

			<View style={[styles.cardFooter, { borderTopColor: theme.screen.border }]}>
				<View style={styles.legendDash} />
				<Text style={[styles.cardSubtitle, { color: theme.screen.placeholder }]}>
					{translate(GeonexiaTranslationKeys.stats_weekly_average)}
				</Text>
				<Text style={[styles.footerValue, { color: theme.screen.text }]}>{formatKm(average)}</Text>
			</View>
		</View>
	);
}

// ─── Sport filter chips ───────────────────────────────────────────────────────

type ChipProps = {
	label: string;
	count: number;
	selected: boolean;
	onPress: () => void;
	renderIcon: (color: string) => React.ReactNode;
};

function FilterChip({ label, count, selected, onPress, renderIcon }: Readonly<ChipProps>) {
	const { theme } = useTheme();
	const foreground = selected ? '#ffffff' : theme.screen.text;
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityState={{ selected }}
			accessibilityLabel={`${label}, ${count}`}
			style={({ pressed }) => [
				styles.chip,
				{ backgroundColor: selected ? PRIMARY_COLOR : theme.screen.iconBg, opacity: pressed ? 0.8 : 1 },
			]}
		>
			{renderIcon(foreground)}
			<Text style={[styles.chipLabel, { color: foreground }]}>{label}</Text>
			<View style={[styles.chipCount, { backgroundColor: selected ? 'rgba(255,255,255,0.25)' : theme.screen.background }]}>
				<Text style={[styles.chipCountText, { color: foreground }]}>{count}</Text>
			</View>
		</Pressable>
	);
}

// ─── Statistics Screen ────────────────────────────────────────────────────────

export default function StatisticsScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const [activities, setActivities] = useState<SavedActivity[]>([]);
	const [selectedFilter, setSelectedFilter] = useState<SportFilter>('all');

	useFocusEffect(
		useCallback(() => {
			loadActivities()
				.then(setActivities)
				.catch((err) => console.warn('[StatisticsScreen] Failed to load activities:', err));
		}, []),
	);

	const filtered = selectedFilter === 'all'
		? activities
		: activities.filter((a) => a.sportType === selectedFilter);

	// Only offer sports that actually have activities (plus the active filter).
	const sportOptions = SPORT_TYPES
		.map((def) => ({ def, count: activities.filter((a) => a.sportType === def.type).length }))
		.filter(({ def, count }) => count > 0 || def.type === selectedFilter);

	const currentFilterDef = SPORT_TYPES.find((s) => s.type === selectedFilter);
	const emptyLabel = currentFilterDef
		? translate(GeonexiaTranslationKeys.stats_filter_empty, { sport: translate(SPORT_LABEL_KEYS[currentFilterDef.type]) })
		: undefined;

	return (
		<View style={[styles.container, { backgroundColor: theme.screen.background }]}>
			<ScrollView contentContainerStyle={styles.listContent}>
				{activities.length > 0 ? (
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.chipRow}
						style={styles.chipScroller}
					>
						<FilterChip
							label={translate(GeonexiaTranslationKeys.stats_filter_all)}
							count={activities.length}
							selected={selectedFilter === 'all'}
							onPress={() => setSelectedFilter('all')}
							renderIcon={(color) => <Ionicons name="apps" size={16} color={color} />}
						/>
						{sportOptions.map(({ def, count }) => (
							<FilterChip
								key={def.type}
								label={translate(SPORT_LABEL_KEYS[def.type])}
								count={count}
								selected={selectedFilter === def.type}
								onPress={() => setSelectedFilter(def.type)}
								renderIcon={(color) => renderSportIcon(def, color, 18)}
							/>
						))}
					</ScrollView>
				) : null}

				<ActivityAggregateStatsSection
					activities={filtered}
					emptyLabel={emptyLabel}
					afterOverview={<WeeklyDistanceCard activities={filtered} />}
				/>
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	listContent: {
		paddingVertical: 16,
		paddingHorizontal: 16,
	},
	chipScroller: {
		marginHorizontal: -16,
		marginBottom: 4,
	},
	chipRow: {
		paddingHorizontal: 16,
		gap: 8,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingLeft: 12,
		paddingRight: 6,
		height: 36,
		borderRadius: 18,
	},
	chipLabel: {
		fontSize: 14,
		fontWeight: '600',
	},
	chipCount: {
		minWidth: 22,
		height: 22,
		borderRadius: 11,
		paddingHorizontal: 6,
		alignItems: 'center',
		justifyContent: 'center',
	},
	chipCountText: {
		fontSize: 12,
		fontWeight: '700',
	},
	card: {
		borderRadius: 16,
		padding: 16,
		marginTop: 10,
	},
	cardHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'flex-start',
		marginBottom: 14,
	},
	cardHeaderText: {
		flexShrink: 1,
	},
	cardHeaderValue: {
		alignItems: 'flex-end',
	},
	cardTitle: {
		fontSize: 17,
		fontWeight: '700',
	},
	cardSubtitle: {
		fontSize: 12,
		fontWeight: '500',
		marginTop: 2,
	},
	cardValue: {
		fontSize: 22,
		fontWeight: '800',
		letterSpacing: -0.3,
	},
	chartArea: {
		height: CHART_HEIGHT + 18,
		flexDirection: 'row',
		alignItems: 'flex-end',
		gap: 6,
	},
	averageLine: {
		position: 'absolute',
		left: 0,
		right: 0,
		borderTopWidth: 1,
		borderStyle: 'dashed',
		opacity: 0.6,
	},
	barColumn: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'flex-end',
	},
	barValue: {
		fontSize: 10,
		fontWeight: '700',
		marginBottom: 3,
	},
	bar: {
		width: '100%',
		borderTopLeftRadius: 5,
		borderTopRightRadius: 5,
		borderBottomLeftRadius: 2,
		borderBottomRightRadius: 2,
	},
	axis: {
		height: StyleSheet.hairlineWidth,
		marginTop: 0,
	},
	labelRow: {
		flexDirection: 'row',
		gap: 6,
		marginTop: 6,
	},
	axisLabelCell: {
		flex: 1,
		alignItems: 'center',
		overflow: 'visible',
	},
	axisLabel: {
		width: 48,
		fontSize: 10,
		textAlign: 'center',
	},
	cardFooter: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		marginTop: 12,
		paddingTop: 10,
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	legendDash: {
		width: 14,
		borderTopWidth: 1,
		borderStyle: 'dashed',
		borderColor: '#9ca3af',
	},
	footerValue: {
		marginLeft: 'auto',
		fontSize: 14,
		fontWeight: '700',
	},
});
