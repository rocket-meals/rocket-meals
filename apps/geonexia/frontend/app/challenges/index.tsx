import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';
import { useFocusEffect } from 'expo-router';
import { useDebugMode } from '../../hooks/useDebugMode';
import { loadActivities, SavedActivity } from '../../helpers/ActivityStorage';
import { GEONEXIA_BLUE, GEONEXIA_GREEN } from '../../components/StartupLoader';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import { NumberFormatHelper } from '../../helpers/NumberFormatHelper';

// ─── Colors ────────────────────────────────────────────────────────────────────

const COLOR_VOLUME = GEONEXIA_BLUE;
const COLOR_LONG_RUN = '#ea580c';
const COLOR_STABILIZATION = '#16a34a';
const COLOR_DELOAD = '#64748b';
const COLOR_PAST = '#9ca3af';
const WHITE = '#ffffff';
const DAY_MS = 86400000;
const RAIL_COLOR = 'rgba(127,127,127,0.35)';

// ─── Challenge algorithm ────────────────────────────────────────────────────────

type ChallengeType = 'volume' | 'long-run' | 'stabilization' | 'deload';

interface PrevState {
  totalKm: number;
  longestKm: number;
}

interface WeekChallenge {
  type: ChallengeType;
  totalKm: number;
  longestKm: number;
  debugInfo: string;
}

/** Fallback baseline when no previous-week activity data is available. */
const FALLBACK_BASELINE: PrevState = { totalKm: 5, longestKm: 2 };

/** Round to the nearest 0.5 km increment. */
function roundToHalf(km: number): number {
  return Math.round(km * 2) / 2;
}

/** Max additional km a single week's total distance may grow by. */
const MAX_WEEKLY_INCREASE_KM = 5;

interface WeekComputation {
  newTotal: number;
  newLongest: number;
  debugInfo: string;
}

function computeVolumeWeek(prev: PrevState, isSecondBlock: boolean, inputDebug: string): WeekComputation {
  const pct = isSecondBlock ? 0.10 : 0.08;
  const increase = Math.min(prev.totalKm * pct, MAX_WEEKLY_INCREASE_KM);
  const newTotal = roundToHalf(prev.totalKm + increase);
  const longestIncrease = isSecondBlock ? 0.03 : 0.02;
  const newLongest = roundToHalf(Math.min(prev.longestKm * (1 + longestIncrease), newTotal * 0.40));
  const debugInfo =
    `${inputDebug}\n` +
    `Block ${isSecondBlock ? '2' : '1'} | ` +
    `Gesamt: ${prev.totalKm} + ${increase.toFixed(1)} km (+${(pct * 100).toFixed(0)}%) = ${newTotal} km | ` +
    `Langer Lauf: ${prev.longestKm} × ${(1 + longestIncrease).toFixed(2)} = ${newLongest} km (max 40% von ${newTotal} km)`;
  return { newTotal, newLongest, debugInfo };
}

function computeLongRunWeek(prev: PrevState, isSecondBlock: boolean, inputDebug: string): WeekComputation {
  const pct = isSecondBlock ? 0.12 : 0.10;
  const newLongest = roundToHalf(prev.longestKm * (1 + pct));
  const diff = newLongest - prev.longestKm;
  const cappedTotal = roundToHalf(Math.min(prev.totalKm + diff, prev.totalKm + MAX_WEEKLY_INCREASE_KM));
  const newTotal = newLongest > cappedTotal * 0.40 ? roundToHalf(newLongest / 0.40) : cappedTotal;
  const debugInfo =
    `${inputDebug}\n` +
    `Block ${isSecondBlock ? '2' : '1'} | ` +
    `Langer Lauf: ${prev.longestKm} × ${(1 + pct).toFixed(2)} = ${newLongest} km (+${diff.toFixed(1)} km) | ` +
    `Gesamt: ${newTotal} km (Diff + Total, max +5 km, LR ≤ 40%)`;
  return { newTotal, newLongest, debugInfo };
}

function computeStabilizationWeek(prev: PrevState, isSecondBlock: boolean, inputDebug: string): WeekComputation {
  const pct = isSecondBlock ? 0.05 : 0.03;
  const increase = Math.min(prev.totalKm * pct, MAX_WEEKLY_INCREASE_KM);
  const newTotal = roundToHalf(prev.totalKm + increase);
  const newLongest = prev.longestKm;
  const debugInfo =
    `${inputDebug}\n` +
    `Block ${isSecondBlock ? '2' : '1'} | ` +
    `Gesamt: ${prev.totalKm} + ${increase.toFixed(1)} km (+${(pct * 100).toFixed(0)}%) = ${newTotal} km | ` +
    `Langer Lauf: ${newLongest} km (unverändert)`;
  return { newTotal, newLongest, debugInfo };
}

function computeDeloadWeek(prev: PrevState, inputDebug: string): WeekComputation {
  const newTotal = roundToHalf(prev.totalKm * 0.75);
  const newLongest = roundToHalf(prev.longestKm * 0.80);
  const debugInfo =
    `${inputDebug}\n` +
    `Gesamt: ${prev.totalKm} × 0.75 = ${newTotal} km | ` +
    `Langer Lauf: ${prev.longestKm} × 0.80 = ${newLongest} km`;
  return { newTotal, newLongest, debugInfo };
}

function challengeTypeForWeek(weekIndex: number): ChallengeType {
  const mod = weekIndex % 4;
  if (mod === 0) return 'deload';
  if (mod === 2) return 'long-run';
  if (mod === 3) return 'stabilization';
  return 'volume';
}

function computeForType(type: ChallengeType, prev: PrevState, isSecondBlock: boolean, inputDebug: string): WeekComputation {
  switch (type) {
    case 'volume':
      return computeVolumeWeek(prev, isSecondBlock, inputDebug);
    case 'long-run':
      return computeLongRunWeek(prev, isSecondBlock, inputDebug);
    case 'stabilization':
      return computeStabilizationWeek(prev, isSecondBlock, inputDebug);
    case 'deload':
      return computeDeloadWeek(prev, inputDebug);
  }
}

/**
 * Compute the challenge for a given week index (1 = KW 1 of the year).
 * Returns the challenge description and the resulting state to carry forward.
 *
 * Cycle structure (repeating 4-week blocks, 8-week super-cycle):
 *   weekIndex % 4 === 1  → volume week
 *   weekIndex % 4 === 2  → long-run week
 *   weekIndex % 4 === 3  → stabilization week
 *   weekIndex % 4 === 0  → deload week
 *
 * The second 4-week block inside each 8-week cycle uses slightly higher
 * factors to reflect improved adaptation.
 *
 * Deload weeks carry the PRE-deload state forward so that the progression
 * doesn't trend downward over successive cycles.
 */
function computeWeekChallenge(prev: PrevState, weekIndex: number): { challenge: WeekChallenge; next: PrevState } {
  const posIn8 = ((weekIndex - 1) % 8) + 1; // 1–8
  const isSecondBlock = posIn8 >= 5;

  const type = challengeTypeForWeek(weekIndex);

  const inputDebug = `Eingabe: Gesamt ${prev.totalKm} km | LR ${prev.longestKm} km | KW-Index ${weekIndex}`;

  const computation = computeForType(type, prev, isSecondBlock, inputDebug);
  const newTotal = computation.newTotal;
  // Hard constraint: longest run must not exceed 40 % of total distance
  const newLongest = computation.newLongest > newTotal * 0.40
    ? roundToHalf(newTotal * 0.40)
    : computation.newLongest;
  const debugInfo = computation.debugInfo;

  const challenge: WeekChallenge = { type, totalKm: newTotal, longestKm: newLongest, debugInfo };
  // Deload weeks carry forward the PRE-deload state so the next volume week
  // continues the upward progression rather than building from reduced values.
  const next: PrevState = type === 'deload'
    ? { totalKm: prev.totalKm, longestKm: prev.longestKm }
    : { totalKm: newTotal, longestKm: newLongest };
  return { challenge, next };
}

// ─── Activity helpers ──────────────────────────────────────────────────────────

/**
 * Derive a baseline (totalKm, longestKm) from running activities that fall
 * within the given ISO year+week.  Only 'run' activities (or activities with
 * no sport type recorded, for backward-compat) are counted.
 * Returns null when there are no matching activities.
 */
function sumRunsInWeek(
  activities: SavedActivity[],
  isoYear: number,
  isoWeek: number,
): { totalKm: number; longestKm: number; count: number } {
  const matching = activities.filter((a) => {
    const d = new Date(a.startedAt);
    if (getISOWeekYear(d) !== isoYear) return false;
    if (getISOWeekNumber(d) !== isoWeek) return false;
    // Only count run activities (or untyped older activities)
    const t = a.sportType;
    return t === undefined || t === 'run';
  });
  return {
    totalKm: matching.reduce((sum, a) => sum + (a.stats?.distanceKm ?? 0), 0),
    longestKm: matching.reduce((max, a) => Math.max(max, a.stats?.distanceKm ?? 0), 0),
    count: matching.length,
  };
}

function computeWeekBaseline(
  activities: SavedActivity[],
  isoYear: number,
  isoWeek: number,
): PrevState | null {
  const runs = sumRunsInWeek(activities, isoYear, isoWeek);
  if (runs.count === 0) return null;
  return {
    totalKm: Math.max(roundToHalf(runs.totalKm), 0.5),
    longestKm: Math.max(roundToHalf(runs.longestKm), 0.5),
  };
}

// ─── ISO week helpers ──────────────────────────────────────────────────────────

function getISOWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function getISOWeekYear(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  return d.getUTCFullYear();
}

/** Returns the number of ISO weeks in the given year (52 or 53). */
function getISOWeeksInYear(year: number): number {
  const dec28 = new Date(Date.UTC(year, 11, 28));
  return getISOWeekNumber(dec28);
}

// ─── Week dates ────────────────────────────────────────────────────────────────

/** Local midnight of the Monday that starts ISO week `week` of ISO year `year`. */
function isoWeekStart(year: number, week: number): Date {
  const jan4 = new Date(year, 0, 4);
  const mondayOfWeek1 = new Date(year, 0, 4 - ((jan4.getDay() + 6) % 7));
  return new Date(mondayOfWeek1.getFullYear(), mondayOfWeek1.getMonth(), mondayOfWeek1.getDate() + (week - 1) * 7);
}

function formatDayMonth(date: Date): string {
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.`;
}

function previousIsoWeek(year: number, week: number): { year: number; week: number } {
  return week > 1 ? { year, week: week - 1 } : { year: year - 1, week: getISOWeeksInYear(year - 1) };
}

function formatKm(km: number): string {
  return NumberFormatHelper.formatDecimal(km, Number.isInteger(km) ? 0 : 1);
}

// ─── Challenge config per type ─────────────────────────────────────────────────

type ChallengeConfig = {
  labelKey: GeonexiaTranslationKeys;
  descriptionKey: GeonexiaTranslationKeys;
  iconName: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
};

function challengeConfig(type: ChallengeType): ChallengeConfig {
  switch (type) {
    case 'volume':
      return {
        labelKey: GeonexiaTranslationKeys.stats_challenge_type_volume,
        descriptionKey: GeonexiaTranslationKeys.stats_challenge_desc_volume,
        iconName: 'trending-up-outline',
        color: COLOR_VOLUME,
      };
    case 'long-run':
      return {
        labelKey: GeonexiaTranslationKeys.stats_challenge_type_long_run,
        descriptionKey: GeonexiaTranslationKeys.stats_challenge_desc_long_run,
        iconName: 'footsteps-outline',
        color: COLOR_LONG_RUN,
      };
    case 'stabilization':
      return {
        labelKey: GeonexiaTranslationKeys.stats_challenge_type_stabilization,
        descriptionKey: GeonexiaTranslationKeys.stats_challenge_desc_stabilization,
        iconName: 'checkmark-circle-outline',
        color: COLOR_STABILIZATION,
      };
    case 'deload':
      return {
        labelKey: GeonexiaTranslationKeys.stats_challenge_type_deload,
        descriptionKey: GeonexiaTranslationKeys.stats_challenge_desc_deload,
        iconName: 'moon-outline',
        color: COLOR_DELOAD,
      };
  }
}

function useEntrance(index: number): { opacity: Animated.Value; transform: { translateY: Animated.AnimatedInterpolation<number> }[] } {
  const intro = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(intro, {
      toValue: 1,
      duration: 420,
      delay: index * 80,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [intro, index]);
  const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  return { opacity: intro, transform: [{ translateY }] };
}

// ─── Current week hero ─────────────────────────────────────────────────────────

type GoalProgressProps = {
  label: string;
  iconName: React.ComponentProps<typeof Ionicons>['name'];
  doneKm: number;
  targetKm: number;
};

function GoalProgress({ label, iconName, doneKm, targetKm }: Readonly<GoalProgressProps>) {
  const { translate } = useTranslation();
  const ratio = targetKm > 0 ? Math.min(1, doneKm / targetKm) : 0;
  const done = doneKm >= targetKm;
  return (
    <View style={styles.goal}>
      <View style={styles.goalHeader}>
        <Ionicons name={done ? 'checkmark-circle' : iconName} size={16} color={WHITE} />
        <Text style={styles.goalLabel} numberOfLines={1}>{label}</Text>
      </View>
      <Text style={styles.goalValue} numberOfLines={1}>
        {translate(GeonexiaTranslationKeys.stats_challenge_progress_km, { done: formatKm(Math.round(doneKm * 10) / 10), target: formatKm(targetKm) })}
      </Text>
      <View style={styles.goalTrack}>
        <View style={[styles.goalFill, { width: `${Math.max(2, ratio * 100)}%` }]} />
      </View>
      {done ? <Text style={styles.goalDone}>{translate(GeonexiaTranslationKeys.stats_challenge_completed)}</Text> : null}
    </View>
  );
}

type CurrentWeekHeroProps = {
  weekNum: number;
  challenge: WeekChallenge;
  doneTotalKm: number;
  doneLongestKm: number;
  daysLeft: number;
  isDebug: boolean;
};

function CurrentWeekHero({ weekNum, challenge, doneTotalKm, doneLongestKm, daysLeft, isDebug }: Readonly<CurrentWeekHeroProps>) {
  const { translate } = useTranslation();
  const entrance = useEntrance(0);
  const config = challengeConfig(challenge.type);
  const daysLeftText = daysLeft <= 1
    ? translate(GeonexiaTranslationKeys.stats_challenge_last_day)
    : translate(GeonexiaTranslationKeys.stats_challenge_days_left, { count: daysLeft });
  return (
    <Animated.View style={[styles.hero, { backgroundColor: config.color }, entrance]}>
      <Ionicons name={config.iconName} size={140} color="rgba(255,255,255,0.08)" style={styles.heroWatermark} />
      <View style={styles.heroTopRow}>
        <View style={styles.heroPill}>
          <Text style={styles.heroPillText}>
            {translate(GeonexiaTranslationKeys.stats_challenge_week_label, { week: weekNum })} · {translate(GeonexiaTranslationKeys.stats_challenge_this_week)}
          </Text>
        </View>
        <View style={styles.heroDays}>
          <Ionicons name="time-outline" size={14} color={WHITE} />
          <Text style={styles.heroDaysText}>{daysLeftText}</Text>
        </View>
      </View>
      <Text style={styles.heroTitle}>{translate(config.labelKey)}</Text>
      <Text style={styles.heroDescription}>{translate(config.descriptionKey)}</Text>
      <View style={styles.goalRow}>
        <GoalProgress
          label={translate(GeonexiaTranslationKeys.stats_challenge_weekly_distance)}
          iconName="map-outline"
          doneKm={doneTotalKm}
          targetKm={challenge.totalKm}
        />
        <GoalProgress
          label={translate(GeonexiaTranslationKeys.stats_challenge_long_run)}
          iconName="footsteps-outline"
          doneKm={doneLongestKm}
          targetKm={challenge.longestKm}
        />
      </View>
      <Text style={styles.heroHint}>{translate(GeonexiaTranslationKeys.stats_challenge_runs_hint)}</Text>
      {isDebug ? <Text style={styles.heroDebug}>{challenge.debugInfo}</Text> : null}
    </Animated.View>
  );
}

// ─── Timeline ──────────────────────────────────────────────────────────────────

type TimelineEntry = {
  weekNum: number;
  challenge: WeekChallenge;
  start: Date;
  /** Only for past weeks: the run distance actually covered. */
  actualKm?: number;
};

function TimelineRow({ entry, isFirst, isLast, isDebug }: Readonly<{ entry: TimelineEntry; isFirst: boolean; isLast: boolean; isDebug: boolean }>) {
  const { theme } = useTheme();
  const { translate } = useTranslation();
  const config = challengeConfig(entry.challenge.type);
  const isPast = entry.actualKm !== undefined;
  const reached = isPast && (entry.actualKm ?? 0) >= entry.challenge.totalKm;
  const end = new Date(entry.start.getFullYear(), entry.start.getMonth(), entry.start.getDate() + 6);
  const label = translate(config.labelKey);
  const weekLabel = translate(GeonexiaTranslationKeys.stats_challenge_week_label, { week: entry.weekNum });
  const range = translate(GeonexiaTranslationKeys.stats_challenge_date_range, { start: formatDayMonth(entry.start), end: formatDayMonth(end) });
  const targets = translate(GeonexiaTranslationKeys.stats_challenge_targets, {
    total: formatKm(entry.challenge.totalKm),
    long: formatKm(entry.challenge.longestKm),
  });
  const dotColor = isPast ? (reached ? GEONEXIA_GREEN : COLOR_PAST) : config.color;
  const iconName = reached ? 'checkmark' : config.iconName;
  return (
    <View style={styles.timelineRow} accessible accessibilityLabel={`${weekLabel}, ${range}. ${label}. ${targets}`}>
      <View style={styles.rail}>
        <View style={[styles.railLine, { backgroundColor: isFirst ? 'transparent' : RAIL_COLOR }]} />
        <View style={[styles.railDot, { backgroundColor: dotColor }]}>
          <Ionicons name={iconName} size={16} color={WHITE} />
        </View>
        <View style={[styles.railLine, { backgroundColor: isLast ? 'transparent' : RAIL_COLOR }]} />
      </View>
      <View style={styles.timelineBody}>
        <Text style={[styles.timelineMeta, { color: isPast ? theme.screen.placeholder : config.color }]}>
          {weekLabel} · {range}
        </Text>
        <Text style={[styles.timelineTitle, { color: isPast ? theme.screen.placeholder : theme.screen.text }]}>{label}</Text>
        <Text style={[styles.timelineTargets, { color: theme.screen.placeholder }]}>{targets}</Text>
        {isPast ? (
          <Text style={[styles.timelineActual, { color: reached ? theme.screen.text : theme.screen.placeholder }]}>
            {translate(GeonexiaTranslationKeys.stats_challenge_past_result, { km: formatKm(Math.round((entry.actualKm ?? 0) * 10) / 10) })}
          </Text>
        ) : null}
        {isDebug ? (
          <Text style={[styles.timelineDebug, { color: theme.screen.placeholder }]}>{entry.challenge.debugInfo}</Text>
        ) : null}
      </View>
      <View style={styles.timelineKm}>
        <Text style={[styles.timelineKmValue, { color: isPast ? theme.screen.placeholder : theme.screen.text }]}>
          {formatKm(entry.challenge.totalKm)}
        </Text>
        <Text style={[styles.timelineKmUnit, { color: theme.screen.placeholder }]}>km</Text>
      </View>
    </View>
  );
}

function Timeline({ title, entries, isDebug, index }: Readonly<{ title: string; entries: TimelineEntry[]; isDebug: boolean; index: number }>) {
  const { theme } = useTheme();
  const entrance = useEntrance(index);
  if (entries.length === 0) return null;
  return (
    <Animated.View style={entrance}>
      <Text style={[styles.sectionTitle, { color: theme.screen.placeholder }]}>{title}</Text>
      <View style={[styles.timelineCard, { backgroundColor: theme.screen.iconBg }]}>
        {entries.map((entry, i) => (
          <TimelineRow
            key={entry.weekNum}
            entry={entry}
            isFirst={i === 0}
            isLast={i === entries.length - 1}
            isDebug={isDebug}
          />
        ))}
      </View>
    </Animated.View>
  );
}

// ─── Main screen ───────────────────────────────────────────────────────────────

export default function ChallengesScreen() {
  const { theme } = useTheme();
  const { translate } = useTranslation();
  const isDebug = useDebugMode();
  const [showPastWeeks, setShowPastWeeks] = useState(false);
  const [activities, setActivities] = useState<SavedActivity[]>([]);

  useFocusEffect(
    useCallback(() => {
      loadActivities()
        .then(setActivities)
        .catch((err) => console.warn('[ChallengesScreen] Failed to load activities:', err));
    }, []),
  );

  const now = new Date();
  const currentWeek = getISOWeekNumber(now);
  const currentYear = getISOWeekYear(now);
  const totalWeeks = getISOWeeksInYear(currentYear);

  // Baseline from the previous ISO week's actual run data, looking back one more week if empty.
  const baseline = useMemo<PrevState>(() => {
    const prev1 = previousIsoWeek(currentYear, currentWeek);
    const prev2 = previousIsoWeek(prev1.year, prev1.week);
    return computeWeekBaseline(activities, prev1.year, prev1.week)
      ?? computeWeekBaseline(activities, prev2.year, prev2.week)
      ?? FALLBACK_BASELINE;
  }, [activities, currentWeek, currentYear]);

  // Build challenge for every ISO week of the year (week indices 1 … totalWeeks)
  const weekChallenges = useMemo<WeekChallenge[]>(() => {
    const acc = { state: baseline, list: [] as WeekChallenge[] };
    for (const w of Array.from({ length: totalWeeks }, (_, i) => i + 1)) {
      const { challenge, next } = computeWeekChallenge(acc.state, w);
      acc.list.push(challenge);
      acc.state = next;
    }
    return acc.list;
  }, [totalWeeks, baseline]);

  const toEntry = (weekNum: number, withActual: boolean): TimelineEntry => ({
    weekNum,
    challenge: weekChallenges[weekNum - 1],
    start: isoWeekStart(currentYear, weekNum),
    actualKm: withActual ? sumRunsInWeek(activities, currentYear, weekNum).totalKm : undefined,
  });

  // Past weeks newest first, upcoming weeks chronological
  const pastEntries = Array.from({ length: currentWeek - 1 }, (_, i) => toEntry(currentWeek - 1 - i, true));
  const futureEntries = Array.from({ length: totalWeeks - currentWeek }, (_, i) => toEntry(currentWeek + 1 + i, false));
  const currentChallenge = weekChallenges[currentWeek - 1];
  const thisWeekRuns = sumRunsInWeek(activities, currentYear, currentWeek);
  const weekEnd = isoWeekStart(currentYear, currentWeek).getTime() + 7 * DAY_MS;
  const daysLeft = Math.max(1, Math.ceil((weekEnd - now.getTime()) / DAY_MS));

  return (
    <View style={[styles.container, { backgroundColor: theme.screen.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <CurrentWeekHero
          weekNum={currentWeek}
          challenge={currentChallenge}
          doneTotalKm={thisWeekRuns.totalKm}
          doneLongestKm={thisWeekRuns.longestKm}
          daysLeft={daysLeft}
          isDebug={isDebug}
        />

        <Timeline
          title={translate(GeonexiaTranslationKeys.stats_challenge_upcoming)}
          entries={futureEntries}
          isDebug={isDebug}
          index={1}
        />

        {pastEntries.length > 0 ? (
          <Pressable
            onPress={() => setShowPastWeeks((prev) => !prev)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showPastWeeks }}
            style={({ pressed }) => [styles.pastToggle, { backgroundColor: theme.screen.iconBg, opacity: pressed ? 0.8 : 1 }]}
          >
            <Ionicons name="time-outline" size={18} color={theme.screen.text} />
            <Text style={[styles.pastToggleText, { color: theme.screen.text }]}>
              {translate(showPastWeeks ? GeonexiaTranslationKeys.stats_challenge_hide_past : GeonexiaTranslationKeys.stats_challenge_show_past)}
            </Text>
            <Ionicons name={showPastWeeks ? 'chevron-up' : 'chevron-down'} size={18} color={theme.screen.placeholder} />
          </Pressable>
        ) : null}

        {showPastWeeks ? (
          <Timeline
            title={translate(GeonexiaTranslationKeys.stats_challenge_past)}
            entries={pastEntries}
            isDebug={isDebug}
            index={0}
          />
        ) : null}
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

  // Hero
  hero: {
    borderRadius: 20,
    padding: 18,
    overflow: 'hidden',
  },
  heroWatermark: {
    position: 'absolute',
    right: -36,
    bottom: -30,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroPill: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroPillText: {
    color: WHITE,
    fontSize: 12,
    fontWeight: '700',
  },
  heroDays: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heroDaysText: {
    color: WHITE,
    fontSize: 12,
    fontWeight: '600',
  },
  heroTitle: {
    color: WHITE,
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginTop: 14,
  },
  heroDescription: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  heroHint: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    marginTop: 10,
  },
  heroDebug: {
    color: WHITE,
    fontSize: 10,
    marginTop: 8,
    fontFamily: 'monospace',
  },
  goalRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  goal: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  goalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  goalLabel: {
    flexShrink: 1,
    color: 'rgba(255,255,255,0.9)',
    fontSize: 12,
    fontWeight: '600',
  },
  goalValue: {
    color: WHITE,
    fontSize: 16,
    fontWeight: '800',
  },
  goalTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
    marginTop: 4,
  },
  goalFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: WHITE,
  },
  goalDone: {
    color: WHITE,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },

  // Sections
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: 24,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  pastToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 20,
    paddingHorizontal: 14,
    height: 48,
    borderRadius: 14,
  },
  pastToggleText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },

  // Timeline
  timelineCard: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  rail: {
    width: 32,
    alignItems: 'center',
  },
  railLine: {
    flex: 1,
    width: 2,
    minHeight: 10,
  },
  railDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineBody: {
    flex: 1,
    paddingVertical: 12,
    gap: 1,
  },
  timelineMeta: {
    fontSize: 12,
    fontWeight: '700',
  },
  timelineTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  timelineTargets: {
    fontSize: 13,
  },
  timelineActual: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  timelineDebug: {
    fontSize: 10,
    marginTop: 4,
    fontFamily: 'monospace',
  },
  timelineKm: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  timelineKmValue: {
    fontSize: 20,
    fontWeight: '800',
  },
  timelineKmUnit: {
    fontSize: 11,
    fontWeight: '600',
  },
});
