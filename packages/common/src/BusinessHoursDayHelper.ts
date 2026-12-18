import { Businesshours } from './databaseTypes/types';

export type BusinessHoursRowLike = Partial<
  Pick<Businesshours, 'id' | 'group' | 'status' | 'time_start' | 'time_end' | 'date_valid_from' | 'date_valid_till' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday'>
>;

/** A time range of one day, as "HH:mm". */
export type BusinessHoursTimeRange = { start: string; end: string };

/**
 * - `open`: these ranges hold in every group of hours of the building, whatever group applies.
 * - `closed`: no group has hours on that day.
 * - `varies`: the groups disagree too much for one time (e.g. open in one, closed in another).
 */
export type BusinessHoursOfDay = { state: 'open'; ranges: BusinessHoursTimeRange[] } | { state: 'closed' } | { state: 'varies' };

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

const NO_GROUP = '';

/**
 * Finds the time a building is open on one day, for the time next to the day in the food offers
 * list, without knowing which group of hours applies.
 *
 * Studierendenwerke keep several groups of hours, e.g. "Vorlesungszeit: Essensausgabe" and
 * "Vorlesungsfreie Zeit: Essensausgabe", but nobody keeps track of when the lecture period is.
 * So the day shows only the time that is in every group: the latest start and the earliest end
 * (e.g. 11:30-14:30 and 11:30-14:00 → 11:30-14:00). That time is right in every period. The
 * business hours modal still shows all groups, like the websites of the Studierendenwerke.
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

  /** The times that are in both lists of ranges. */
  static intersectRanges(a: BusinessHoursTimeRange[], b: BusinessHoursTimeRange[]): BusinessHoursTimeRange[] {
    const intersections = a.flatMap(rangeA =>
      b
        .map(rangeB => ({ start: rangeA.start > rangeB.start ? rangeA.start : rangeB.start, end: rangeA.end < rangeB.end ? rangeA.end : rangeB.end }))
        .filter(range => range.start < range.end)
    );
    return BusinessHoursDayHelper.mergeRanges(intersections);
  }

  private static getGroupKey(row: BusinessHoursRowLike): string {
    const group = row.group;
    if (!group) {
      return NO_GROUP;
    }
    return typeof group === 'string' ? group : group.id;
  }

  /**
   * The time of a building on one day that holds in every group of its hours.
   *
   * @param rows the business hours rows of the building
   * @returns `null` when the building has no hours at all
   */
  static getHoursOfDay(params: { date: string; rows: BusinessHoursRowLike[] }): BusinessHoursOfDay | null {
    const { date } = params;
    const rows = params.rows.filter(row => BusinessHoursDayHelper.isPublished(row));
    if (rows.length === 0) {
      return null;
    }
    const weekday = BusinessHoursDayHelper.getWeekdayKey(date);

    const rowsByGroup = rows.reduce<Map<string, BusinessHoursRowLike[]>>((acc, row) => {
      const key = BusinessHoursDayHelper.getGroupKey(row);
      acc.set(key, [...(acc.get(key) ?? []), row]);
      return acc;
    }, new Map());

    const rangesPerGroup = [...rowsByGroup.values()].map(groupRows =>
      BusinessHoursDayHelper.mergeRanges(
        BusinessHoursDayHelper.getRowsValidOnDate(groupRows, date)
          .filter(row => !!row[weekday] && !!row.time_start && !!row.time_end)
          .map(row => ({ start: BusinessHoursDayHelper.formatTime(row.time_start!), end: BusinessHoursDayHelper.formatTime(row.time_end!) }))
      )
    );

    const openGroups = rangesPerGroup.filter(ranges => ranges.length > 0);
    if (openGroups.length === 0) {
      return { state: 'closed' };
    }
    if (openGroups.length < rangesPerGroup.length) {
      return { state: 'varies' };
    }
    const common = openGroups.slice(1).reduce((acc, ranges) => BusinessHoursDayHelper.intersectRanges(acc, ranges), openGroups[0]!);
    return common.length > 0 ? { state: 'open', ranges: common } : { state: 'varies' };
  }
}
