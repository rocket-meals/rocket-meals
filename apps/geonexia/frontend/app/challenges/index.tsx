import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, SettingsList, SettingsListGroupTitle } from 'repo-depkit-common-ui';
import { useFocusEffect } from 'expo-router';
import { useDebugMode } from '../../hooks/useDebugMode';
import { loadActivities, SavedActivity } from '../../helpers/ActivityStorage';

// ─── Colors ────────────────────────────────────────────────────────────────────

const COLOR_VOLUME = '#2563eb';
const COLOR_LONG_RUN = '#ea580c';
const COLOR_STABILIZATION = '#16a34a';
const COLOR_DELOAD = '#6b7280';
const COLOR_PAST = '#9ca3af';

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
  let newTotal: number;
  const newLongest = roundToHalf(prev.longestKm * (1 + pct));
  const diff = newLongest - prev.longestKm;
  newTotal = roundToHalf(Math.min(prev.totalKm + diff, prev.totalKm + MAX_WEEKLY_INCREASE_KM));
  if (newLongest > newTotal * 0.40) {
    newTotal = roundToHalf(newLongest / 0.40);
  }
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
  const mod = weekIndex % 4;
  const posIn8 = ((weekIndex - 1) % 8) + 1; // 1–8
  const isSecondBlock = posIn8 >= 5;

  let type: ChallengeType;
  if (mod === 0) type = 'deload';
  else if (mod === 2) type = 'long-run';
  else if (mod === 3) type = 'stabilization';
  else type = 'volume';

  const inputDebug = `Eingabe: Gesamt ${prev.totalKm} km | LR ${prev.longestKm} km | KW-Index ${weekIndex}`;

  let computation: WeekComputation;
  switch (type) {
    case 'volume':
      computation = computeVolumeWeek(prev, isSecondBlock, inputDebug);
      break;
    case 'long-run':
      computation = computeLongRunWeek(prev, isSecondBlock, inputDebug);
      break;
    case 'stabilization':
      computation = computeStabilizationWeek(prev, isSecondBlock, inputDebug);
      break;
    case 'deload':
      computation = computeDeloadWeek(prev, inputDebug);
      break;
  }

  let newTotal = computation.newTotal;
  let newLongest = computation.newLongest;
  const debugInfo = computation.debugInfo;

  // Hard constraint: longest run must not exceed 40 % of total distance
  if (newLongest > newTotal * 0.40) {
    newLongest = roundToHalf(newTotal * 0.40);
  }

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
function computeWeekBaseline(
  activities: SavedActivity[],
  isoYear: number,
  isoWeek: number,
): PrevState | null {
  const matching = activities.filter((a) => {
    const d = new Date(a.startedAt);
    if (getISOWeekYear(d) !== isoYear) return false;
    if (getISOWeekNumber(d) !== isoWeek) return false;
    // Only count run activities (or untyped older activities)
    const t = a.sportType;
    return t === undefined || t === 'run';
  });
  if (matching.length === 0) return null;
  const totalKm = matching.reduce((sum, a) => sum + (a.stats?.distanceKm ?? 0), 0);
  const longestKm = matching.reduce((max, a) => Math.max(max, a.stats?.distanceKm ?? 0), 0);
  return {
    totalKm: Math.max(roundToHalf(totalKm), 0.5),
    longestKm: Math.max(roundToHalf(longestKm), 0.5),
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

// ─── Challenge config per type ─────────────────────────────────────────────────

function challengeConfig(type: ChallengeType): { label: string; iconName: React.ComponentProps<typeof Ionicons>['name']; color: string } {
  switch (type) {
    case 'volume':
      return { label: 'Volumen-Woche', iconName: 'trending-up-outline', color: COLOR_VOLUME };
    case 'long-run':
      return { label: 'Langer-Lauf-Woche', iconName: 'footsteps-outline', color: COLOR_LONG_RUN };
    case 'stabilization':
      return { label: 'Stabilisierungs-Woche', iconName: 'checkmark-circle-outline', color: COLOR_STABILIZATION };
    case 'deload':
      return { label: 'Deload-Woche', iconName: 'moon-outline', color: COLOR_DELOAD };
  }
}

// ─── Week row component ────────────────────────────────────────────────────────

interface WeekRowProps {
  weekNum: number;
  challenge: WeekChallenge;
  groupPosition: 'top' | 'middle' | 'bottom' | 'single';
  showSeparator: boolean;
  isDebug: boolean;
  isPast?: boolean;
}

function WeekRow({ weekNum, challenge, groupPosition, showSeparator, isDebug, isPast }: Readonly<WeekRowProps>) {
  const { theme } = useTheme();
  const { label, iconName, color } = challengeConfig(challenge.type);
  const iconColor = isPast ? COLOR_PAST : color;
  const titleText = isDebug
    ? `KW ${weekNum} · ${label}\n${challenge.debugInfo}`
    : `KW ${weekNum} · ${label}`;
  return (
    <SettingsList
      title={titleText}
      value={`Gesamtstrecke ${challenge.totalKm} km · Langer Lauf ${challenge.longestKm} km`}
      stackedValue
      valueColor={theme.screen.placeholder}
      iconBgColor={iconColor}
      leftIcon={<Ionicons name={iconName} size={20} color="#ffffff" />}
      groupPosition={groupPosition}
      showSeparator={showSeparator}
    />
  );
}

function listGroupPosition(idx: number, total: number): 'top' | 'middle' | 'bottom' | 'single' {
  if (total === 1) return 'single';
  if (idx === 0) return 'top';
  if (idx === total - 1) return 'bottom';
  return 'middle';
}

// ─── Main screen ───────────────────────────────────────────────────────────────

export default function ChallengesScreen() {
  const { theme } = useTheme();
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

  // Determine baseline from previous ISO week's actual run data (if available)
  const baseline = useMemo<PrevState>(() => {
    // Previous ISO week (handle year rollback)
    let prevWeek = currentWeek - 1;
    let prevYear = currentYear;
    if (prevWeek < 1) {
      prevYear = currentYear - 1;
      prevWeek = getISOWeeksInYear(prevYear);
    }
    const real = computeWeekBaseline(activities, prevYear, prevWeek);
    if (real) return real;
    // No data for last week – try the week before that as well (one more look-back)
    let prevWeek2 = prevWeek - 1;
    let prevYear2 = prevYear;
    if (prevWeek2 < 1) {
      prevYear2 = prevYear - 1;
      prevWeek2 = getISOWeeksInYear(prevYear2);
    }
    const real2 = computeWeekBaseline(activities, prevYear2, prevWeek2);
    if (real2) return real2;
    return FALLBACK_BASELINE;
  }, [activities, currentWeek, currentYear]);

  // Build challenge for every ISO week of the year (week indices 1 … totalWeeks)
  const weekChallenges = useMemo<WeekChallenge[]>(() => {
    const result: WeekChallenge[] = [];
    let state = baseline;
    for (let w = 1; w <= totalWeeks; w++) {
      const { challenge, next } = computeWeekChallenge(state, w);
      result.push(challenge);
      state = next;
    }
    return result;
  }, [totalWeeks, baseline]);

  // Split into past / current / future (week indices are 1-based, array is 0-based)
  const pastWeekNums = Array.from({ length: currentWeek - 1 }, (_, i) => i + 1);
  const futureWeekNums = Array.from({ length: totalWeeks - currentWeek }, (_, i) => currentWeek + 1 + i);
  const currentChallenge = weekChallenges[currentWeek - 1];
  const currentConfig = challengeConfig(currentChallenge.type);

  return (
    <View style={[styles.container, { backgroundColor: theme.screen.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>

        {/* Toggle button for past weeks */}
        <SettingsList
          title={showPastWeeks ? 'Vorherige Kalenderwochen ausblenden' : 'Vorherige Kalenderwochen laden (bis KW 1)'}
          leftIcon={
            <Ionicons
              name={showPastWeeks ? 'chevron-up' : 'chevron-down'}
              size={20}
              color="#ffffff"
            />
          }
          iconBgColor="#6b7280"
          onPress={() => setShowPastWeeks((prev) => !prev)}
          groupPosition="single"
          showSeparator={false}
        />

        {/* Past calendar weeks (KW 1 … current-1) */}
        {showPastWeeks && pastWeekNums.length > 0 && (
          <>
            <SettingsListGroupTitle title="Vergangene Kalenderwochen" />
            {pastWeekNums.map((weekNum, idx) => (
              <WeekRow
                key={`past-${weekNum}`}
                weekNum={weekNum}
                challenge={weekChallenges[weekNum - 1]}
                groupPosition={listGroupPosition(idx, pastWeekNums.length)}
                showSeparator={idx < pastWeekNums.length - 1}
                isDebug={isDebug}
                isPast
              />
            ))}
          </>
        )}

        {/* Current calendar week */}
        <SettingsListGroupTitle title={`Aktuelle Kalenderwoche (KW ${currentWeek})`} />
        <SettingsList
          title={
            isDebug
              ? `KW ${currentWeek} · ${currentConfig.label}\n${currentChallenge.debugInfo}`
              : `KW ${currentWeek} · ${currentConfig.label}`
          }
          value={`Gesamtstrecke ${currentChallenge.totalKm} km · Langer Lauf ${currentChallenge.longestKm} km`}
          stackedValue
          valueColor={theme.screen.placeholder}
          iconBgColor={currentConfig.color}
          leftIcon={<Ionicons name={currentConfig.iconName} size={20} color="#ffffff" />}
          groupPosition="single"
          showSeparator={false}
        />

        {/* Remaining calendar weeks (KW current+1 … end of year) */}
        {futureWeekNums.length > 0 && (
          <>
            <SettingsListGroupTitle title="Kommende Kalenderwochen" />
            {futureWeekNums.map((weekNum, idx) => (
              <WeekRow
                key={`future-${weekNum}`}
                weekNum={weekNum}
                challenge={weekChallenges[weekNum - 1]}
                groupPosition={listGroupPosition(idx, futureWeekNums.length)}
                showSeparator={idx < futureWeekNums.length - 1}
                isDebug={isDebug}
              />
            ))}
          </>
        )}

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
  },
});
