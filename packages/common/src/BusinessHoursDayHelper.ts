import { Businesshours } from './databaseTypes/types';

export type BusinessHoursRowLike = Partial<
  Pick<Businesshours, 'id' | 'group' | 'status' | 'time_start' | 'time_end' | 'date_valid_from' | 'date_valid_till' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday'>
>;

/** A time range of one day, as "HH:mm". */
export type BusinessHoursTimeRange = { start: string; end: string };

/** A group of business hours with all its names (alias and every translation). */
export type BusinessHoursGroupLike = { id: string; sort?: number | null; names: string[] };

/** For which part of the year a group of hours is meant, read from its names. */
export const BusinessHoursGroupPeriod = {
  semester: 'semester',
  semesterBreak: 'semester_break',
} as const;
export type BusinessHoursGroupPeriod = (typeof BusinessHoursGroupPeriod)[keyof typeof BusinessHoursGroupPeriod];

/** `groupId` is `null` for rows without a group. */
export type BusinessHoursOfDay = { state: 'open'; groupId: string | null; ranges: BusinessHoursTimeRange[] } | { state: 'closed'; groupId: string | null };

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

const NO_GROUP = '';

const SEMESTER_BREAK_WORDS = ['semesterferien', 'vorlesungsfrei', 'semester break', 'lecture-free', 'lecture free'];
const SEMESTER_WORDS = ['vorlesungszeit', 'semester', 'lecture period'];
const FOOD_SERVING_WORDS = ['essen', 'food', 'meal'];

/**
 * Finds the hours of a building on one day, for the time next to the day in the food offers list.
 *
 * Studierendenwerke keep several groups of hours, e.g. "Vorlesungszeit: Essensausgabe" and
 * "Vorlesungsfreie Zeit: Essensausgabe". Nobody keeps track of when the lecture period is, so the
 * user says it: the setting "Semesterferien" of the app. The group names tell which group belongs
 * to which part of the year; groups without such a word always apply.
 */
export class BusinessHoursDayHelper {
  /** "2026-12-18" or "2026-12-18T10:00:00Z" → "2026-12-18". */
  static toDateOnly(date: string): string {
    return date.slice(0, 10);
  }

  static getWeekdayKey(date: string): WeekdayKey {
    const [year, month, day] = BusinessHoursDayHelper.toDateOnly(date).split('-').map(part => Number.parseInt(part, 10));
    const weekday = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)).getUTCDay();
    return WEEKDAY_KEYS[weekday]!;
  }

  private static isPublished(row: BusinessHoursRowLike): boolean {
    return !row.status || row.status === 'published';
  }

  /**
   * Rows of one group that apply on the day: rows whose date range contains the day win over rows
   * without a date range. Rows with a date range that does not contain the day never apply.
   */
  static getRowsValidOnDate<T extends BusinessHoursRowLike>(rows: T[], date: string): T[] {
    const day = BusinessHoursDayHelper.toDateOnly(date);
    const isDated = (row: T) => !!row.date_valid_from || !!row.date_valid_till;
    const coversDay = (row: T) => (!row.date_valid_from || BusinessHoursDayHelper.toDateOnly(row.date_valid_from) <= day) && (!row.date_valid_till || day <= BusinessHoursDayHelper.toDateOnly(row.date_valid_till));
    const datedRows = rows.filter(row => isDated(row) && coversDay(row));
    if (datedRows.length > 0) {
      return datedRows;
    }
    return rows.filter(row => !isDated(row));
  }

  /** "11:30:00" → "11:30". */
  static formatTime(time: string): string {
    return time.slice(0, 5);
  }

  /** Sorts the ranges and joins overlapping or touching ones. */
  static mergeRanges(ranges: BusinessHoursTimeRange[]): BusinessHoursTimeRange[] {
    const sorted = [...ranges].sort((a, b) => a.start.localeCompare(b.start));
    return sorted.reduce<BusinessHoursTimeRange[]>((merged, range) => {
      const last = merged.at(-1);
      if (last && range.start <= last.end) {
        if (range.end > last.end) {
          merged[merged.length - 1] = { start: last.start, end: range.end };
        }
        return merged;
      }
      merged.push({ ...range });
      return merged;
    }, []);
  }

  private static getGroupKey(row: BusinessHoursRowLike): string {
    const group = row.group;
    if (!group) {
      return NO_GROUP;
    }
    return typeof group === 'string' ? group : group.id;
  }

  private static namesContain(names: string[], words: string[]): boolean {
    return names.some(name => {
      const lowerName = name.toLowerCase();
      return words.some(word => lowerName.includes(word));
    });
  }

  /** `null`: the names say nothing about the semester, the group applies all year. */
  static getGroupPeriod(names: string[]): BusinessHoursGroupPeriod | null {
    if (BusinessHoursDayHelper.namesContain(names, SEMESTER_BREAK_WORDS)) {
      return BusinessHoursGroupPeriod.semesterBreak;
    }
    if (BusinessHoursDayHelper.namesContain(names, SEMESTER_WORDS)) {
      return BusinessHoursGroupPeriod.semester;
    }
    return null;
  }

  /** Whether a group applies now, depending on the setting "Semesterferien". */
  static isGroupActive(names: string[], semesterBreakActive: boolean): boolean {
    const period = BusinessHoursDayHelper.getGroupPeriod(names);
    if (period === null) {
      return true;
    }
    return period === (semesterBreakActive ? BusinessHoursGroupPeriod.semesterBreak : BusinessHoursGroupPeriod.semester);
  }

  /**
   * The hours of a building on one day: of the groups that apply (see isGroupActive) the food
   * serving group (name with "Essen") first, then by sort, rows without a group last.
   *
   * @param rows the business hours rows of the building
   * @returns `null` when the building has no hours at all
   */
  static getHoursOfDay(params: { date: string; rows: BusinessHoursRowLike[]; groups: BusinessHoursGroupLike[]; semesterBreakActive: boolean }): BusinessHoursOfDay | null {
    const { date, groups, semesterBreakActive } = params;
    const rows = params.rows.filter(row => BusinessHoursDayHelper.isPublished(row));
    if (rows.length === 0) {
      return null;
    }
    const weekday = BusinessHoursDayHelper.getWeekdayKey(date);
    const groupsById = new Map(groups.map(group => [group.id, group]));

    const rowsByGroup = rows.reduce<Map<string, BusinessHoursRowLike[]>>((acc, row) => {
      const groupKey = BusinessHoursDayHelper.getGroupKey(row);
      const key = groupsById.has(groupKey) ? groupKey : NO_GROUP;
      acc.set(key, [...(acc.get(key) ?? []), row]);
      return acc;
    }, new Map());

    const activeGroups = groups
      .filter(group => rowsByGroup.has(group.id) && BusinessHoursDayHelper.isGroupActive(group.names, semesterBreakActive))
      .sort((a, b) => {
        const foodA = BusinessHoursDayHelper.namesContain(a.names, FOOD_SERVING_WORDS) ? 0 : 1;
        const foodB = BusinessHoursDayHelper.namesContain(b.names, FOOD_SERVING_WORDS) ? 0 : 1;
        return foodA - foodB || (a.sort ?? Number.MAX_SAFE_INTEGER) - (b.sort ?? Number.MAX_SAFE_INTEGER);
      });
    const candidateKeys = [...activeGroups.map(group => group.id), ...(rowsByGroup.has(NO_GROUP) ? [NO_GROUP] : [])];
    if (candidateKeys.length === 0) {
      return null;
    }

    const getRanges = (key: string) =>
      BusinessHoursDayHelper.mergeRanges(
        BusinessHoursDayHelper.getRowsValidOnDate(rowsByGroup.get(key) ?? [], date)
          .filter(row => !!row[weekday] && !!row.time_start && !!row.time_end)
          .map(row => ({ start: BusinessHoursDayHelper.formatTime(row.time_start!), end: BusinessHoursDayHelper.formatTime(row.time_end!) }))
      );
    const toGroupId = (key: string) => (key === NO_GROUP ? null : key);

    const firstKey = candidateKeys[0]!;
    const ranges = getRanges(firstKey);
    return ranges.length > 0 ? { state: 'open', groupId: toGroupId(firstKey), ranges } : { state: 'closed', groupId: toGroupId(firstKey) };
  }
}
