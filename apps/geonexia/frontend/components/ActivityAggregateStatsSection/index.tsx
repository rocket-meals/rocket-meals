import React, { useCallback, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import {
	MaterialIcons,
	MaterialCommunityIcons,
	Ionicons,
	FontAwesome5,
} from '@expo/vector-icons';
import { SettingsList, SettingsListGroupTitle, useMyScrollViewModal, useTheme } from 'repo-depkit-common-ui';

import { SavedActivity } from '../../helpers/ActivityStorage';
import {
	computeStats,
	formatSpeed,
	formatPace,
} from '../../helpers/ActivityStatsHelper';
import MetricHistoryBarChart, { MetricHistoryEntry } from './MetricHistoryBarChart';
import EmptyState from '../EmptyState';
import { GEONEXIA_BLUE } from '../StartupLoader';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import { NumberFormatHelper } from '../../helpers/NumberFormatHelper';

const PRIMARY_COLOR = GEONEXIA_BLUE;
/** Darker shade of the brand green so white text on the tile stays readable. */
const KPI_GREEN = '#2e8b3e';
/** Deep brand blue for the third tile. */
const KPI_NAVY = '#1e3a8a';
const ICON_COLOR = '#ffffff';

type Props = {
	/** Activities to aggregate. Expected sorted newest-first. */
	activities: SavedActivity[];
	/** Optional label shown when activities list is empty. */
	emptyLabel?: string;
	/** Optional content rendered right below the KPI tiles (e.g. a weekly chart). */
	afterOverview?: React.ReactNode;
};

/** Formats a pace value as a short "m:ss" label (without the "/km" suffix). */
function formatPaceShort(minPerKm: number): string {
	const m = Math.floor(minPerKm);
	const s = Math.round((minPerKm - m) * 60);
	return `${m}:${String(s).padStart(2, '0')}`;
}

/** Splits a distance into a big number and a small unit for the KPI tile. */
function splitDistance(km: number): { value: string; unit: string } {
	if (km < 1) return { value: String(Math.round(km * 1000)), unit: 'm' };
	if (km < 100) return { value: NumberFormatHelper.formatDecimal(km, 1), unit: 'km' };
	return { value: String(Math.round(km)), unit: 'km' };
}

/** Splits a duration into "h:mm" + "h" (or minutes only below one hour). */
function splitDuration(totalSeconds: number): { value: string; unit: string } {
	const totalMinutes = Math.round(totalSeconds / 60);
	if (totalMinutes < 60) return { value: String(totalMinutes), unit: 'min' };
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	return { value: `${hours}:${String(minutes).padStart(2, '0')}`, unit: 'h' };
}

/**
 * Builds the chronological (oldest-first) per-activity history of a metric.
 * Activities without a usable value (0 / negative / non-finite) are skipped.
 */
function buildMetricHistory(
	activities: SavedActivity[],
	getValue: (activity: SavedActivity) => number,
): MetricHistoryEntry[] {
	const entries: MetricHistoryEntry[] = [];
	for (const act of activities) {
		const value = getValue(act);
		if (Number.isFinite(value) && value > 0) {
			entries.push({ date: act.startedAt, value });
		}
	}
	// activities are sorted newest-first, the chart wants oldest-first
	entries.reverse();
	return entries;
}

// ─── KPI tile ─────────────────────────────────────────────────────────────────

type KpiTileProps = {
	label: string;
	value: string;
	unit?: string;
	color: string;
	index: number;
	renderIcon: (color: string) => React.ReactNode;
};

/** A bold, coloured tile with one headline number. Fades in with a small stagger. */
function KpiTile({ label, value, unit, color, index, renderIcon }: Readonly<KpiTileProps>) {
	const intro = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		Animated.timing(intro, {
			toValue: 1,
			duration: 380,
			delay: index * 70,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start();
	}, [intro, index]);

	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });

	return (
		<Animated.View
			style={[styles.kpiTile, { backgroundColor: color, opacity: intro, transform: [{ translateY }] }]}
			accessible
			accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`}
		>
			<MaterialCommunityIcons name="hexagon-outline" size={86} color="rgba(255,255,255,0.13)" style={styles.kpiWatermark} />
			<View style={styles.kpiIcon}>{renderIcon(ICON_COLOR)}</View>
			<View style={styles.kpiValueRow}>
				<Text style={styles.kpiValue} numberOfLines={1} adjustsFontSizeToFit>
					{value}
				</Text>
				{unit ? <Text style={styles.kpiUnit}>{unit}</Text> : null}
			</View>
			<Text style={styles.kpiLabel} numberOfLines={1}>
				{label}
			</Text>
		</Animated.View>
	);
}

// ─── Section ──────────────────────────────────────────────────────────────────

/**
 * Renders aggregate statistics for a list of activities: three KPI tiles
 * (activities, distance, time) followed by SettingsList rows grouped into
 * speed, pace, elevation and health. Speed and pace rows open a modal with a
 * bar chart showing the metric per activity over time (x-axis: activity date).
 */
const ActivityAggregateStatsSection: React.FC<Props> = ({ activities, emptyLabel, afterOverview }) => {
	const { translate } = useTranslation();
	const { theme } = useTheme();
	const { show: showHistoryModal } = useMyScrollViewModal();

	const openHistoryModal = useCallback(
		(options: {
			title: string;
			barColor: string;
			unitLabel: string;
			formatValue: (value: number) => string;
			getValue: (activity: SavedActivity) => number;
		}) => {
			const entries = buildMetricHistory(activities, options.getValue);
			showHistoryModal({
				title: options.title,
				children: (
					<View>
						<MetricHistoryBarChart
							entries={entries}
							barColor={options.barColor}
							formatValue={options.formatValue}
							unitLabel={options.unitLabel}
							emptyText={translate(GeonexiaTranslationKeys.stats_history_empty)}
						/>
					</View>
				),
			});
		},
		[activities, showHistoryModal, translate],
	);

	const openMaxSpeedHistory = useCallback(() => {
		openHistoryModal({
			title: translate(GeonexiaTranslationKeys.stats_history_max_speed_title),
			barColor: PRIMARY_COLOR,
			unitLabel: 'km/h',
			formatValue: (v) => NumberFormatHelper.formatDecimal(v, 1),
			getValue: (act) => act.stats.maxSpeedKmh,
		});
	}, [openHistoryModal, translate]);

	const openAvgSpeedHistory = useCallback(() => {
		openHistoryModal({
			title: translate(GeonexiaTranslationKeys.stats_history_avg_speed_title),
			barColor: PRIMARY_COLOR,
			unitLabel: translate(GeonexiaTranslationKeys.stats_history_avg_speed_unit),
			formatValue: (v) => NumberFormatHelper.formatDecimal(v, 1),
			getValue: (act) => act.stats.avgSpeedKmh,
		});
	}, [openHistoryModal, translate]);

	const openPaceHistory = useCallback(() => {
		openHistoryModal({
			title: translate(GeonexiaTranslationKeys.stats_history_pace_title),
			barColor: PRIMARY_COLOR,
			unitLabel: translate(GeonexiaTranslationKeys.stats_history_pace_unit),
			formatValue: formatPaceShort,
			getValue: (act) => act.stats.paceMinPerKm,
		});
	}, [openHistoryModal, translate]);

	if (activities.length === 0) {
		return (
			<EmptyState
				renderIcon={(color) => <Ionicons name="bar-chart-outline" size={36} color={color} />}
				title={translate(GeonexiaTranslationKeys.empty_statistics_title)}
				description={emptyLabel ?? translate(GeonexiaTranslationKeys.empty_activities_description)}
			/>
		);
	}

	const stats = computeStats(activities);
	const avgSpeed = stats.totalAvgSpeedSum / stats.count;
	const bestPace = stats.bestPaceMinPerKm === Infinity ? 0 : stats.bestPaceMinPerKm;
	const chevron = <Ionicons name="chevron-forward" size={20} color={theme.screen.placeholder} />;
	const distance = splitDistance(stats.totalDistanceKm);
	const duration = splitDuration(stats.totalDurationSeconds);
	const noValue = formatPace(0);

	return (
		<>
			{/* Overview: three KPI tiles */}
			<View style={styles.kpiRow}>
				<KpiTile
					index={0}
					color={PRIMARY_COLOR}
					label={translate(GeonexiaTranslationKeys.stats_kpi_activities)}
					value={String(stats.count)}
					renderIcon={(color) => <Ionicons name="pulse" size={18} color={color} />}
				/>
				<KpiTile
					index={1}
					color={KPI_GREEN}
					label={translate(GeonexiaTranslationKeys.stats_kpi_distance)}
					value={distance.value}
					unit={distance.unit}
					renderIcon={(color) => <MaterialCommunityIcons name="map-marker-path" size={18} color={color} />}
				/>
				<KpiTile
					index={2}
					color={KPI_NAVY}
					label={translate(GeonexiaTranslationKeys.stats_kpi_time)}
					value={duration.value}
					unit={duration.unit}
					renderIcon={(color) => <Ionicons name="time-outline" size={18} color={color} />}
				/>
			</View>

			{afterOverview}

			{/* Speed */}
			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.stats_group_speed)} />
			<SettingsList
				iconBgColor={PRIMARY_COLOR}
				leftIcon={<MaterialCommunityIcons name="speedometer" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_max_speed)}
				value={formatSpeed(stats.maxSpeedKmh)}
				rightIcon={chevron}
				handleFunction={openMaxSpeedHistory}
				groupPosition="top"
			/>
			<SettingsList
				iconBgColor={PRIMARY_COLOR}
				leftIcon={<MaterialCommunityIcons name="speedometer-medium" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_avg_speed)}
				value={formatSpeed(avgSpeed)}
				rightIcon={chevron}
				handleFunction={openAvgSpeedHistory}
				groupPosition="bottom"
			/>

			{/* Pace */}
			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.stats_group_pace)} />
			<SettingsList
				iconBgColor={KPI_GREEN}
				leftIcon={<MaterialCommunityIcons name="trophy-outline" size={20} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_best_pace)}
				value={bestPace > 0 ? formatPace(bestPace) : noValue}
				rightIcon={chevron}
				handleFunction={openPaceHistory}
				groupPosition="top"
			/>
			<SettingsList
				iconBgColor={KPI_GREEN}
				leftIcon={<MaterialIcons name="timer" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_avg_pace)}
				value={stats.avgPaceMinPerKm > 0 ? formatPace(stats.avgPaceMinPerKm) : noValue}
				rightIcon={chevron}
				handleFunction={openPaceHistory}
				groupPosition="middle"
			/>
			<SettingsList
				iconBgColor={KPI_GREEN}
				leftIcon={<MaterialCommunityIcons name="history" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_last_pace)}
				value={stats.lastPaceMinPerKm > 0 ? formatPace(stats.lastPaceMinPerKm) : noValue}
				rightIcon={chevron}
				handleFunction={openPaceHistory}
				groupPosition="bottom"
			/>

			{/* Elevation */}
			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.stats_group_elevation)} />
			<SettingsList
				iconBgColor={KPI_NAVY}
				leftIcon={<Ionicons name="trending-up-outline" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_elevation_gain)}
				value={`${NumberFormatHelper.formatInteger(stats.totalElevationGainM)} m`}
				groupPosition="top"
			/>
			<SettingsList
				iconBgColor={KPI_NAVY}
				leftIcon={<Ionicons name="trending-down-outline" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_elevation_loss)}
				value={`${NumberFormatHelper.formatInteger(stats.totalElevationLossM)} m`}
				groupPosition="bottom"
			/>

			{/* Health */}
			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.stats_group_health)} />
			<SettingsList
				iconBgColor="#ea580c"
				leftIcon={<MaterialCommunityIcons name="fire" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_calories)}
				value={`${NumberFormatHelper.formatInteger(stats.totalKcal)} kcal`}
				groupPosition="top"
			/>
			<SettingsList
				iconBgColor="#ea580c"
				leftIcon={<FontAwesome5 name="shoe-prints" size={18} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_steps)}
				value={NumberFormatHelper.formatInteger(stats.totalSteps)}
				groupPosition="middle"
			/>
			<SettingsList
				iconBgColor="#0891b2"
				leftIcon={<Ionicons name="water-outline" size={22} color={ICON_COLOR} />}
				label={translate(GeonexiaTranslationKeys.stats_fluid)}
				value={`${NumberFormatHelper.formatInteger(stats.totalFluidNeedsMl)} ml`}
				groupPosition="bottom"
			/>
		</>
	);
};

const styles = StyleSheet.create({
	kpiRow: {
		flexDirection: 'row',
		gap: 10,
		marginTop: 8,
		marginBottom: 4,
	},
	kpiTile: {
		flex: 1,
		minHeight: 112,
		borderRadius: 16,
		padding: 12,
		overflow: 'hidden',
		justifyContent: 'space-between',
	},
	kpiWatermark: {
		position: 'absolute',
		right: -22,
		bottom: -22,
	},
	kpiIcon: {
		width: 30,
		height: 30,
		borderRadius: 15,
		backgroundColor: 'rgba(255,255,255,0.2)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	kpiValueRow: {
		flexDirection: 'row',
		alignItems: 'baseline',
		gap: 3,
		marginTop: 12,
	},
	kpiValue: {
		color: ICON_COLOR,
		fontSize: 26,
		fontWeight: '800',
		letterSpacing: -0.5,
		flexShrink: 1,
	},
	kpiUnit: {
		color: 'rgba(255,255,255,0.85)',
		fontSize: 13,
		fontWeight: '600',
	},
	kpiLabel: {
		color: 'rgba(255,255,255,0.85)',
		fontSize: 12,
		fontWeight: '600',
		marginTop: 2,
	},
});

export default ActivityAggregateStatsSection;
