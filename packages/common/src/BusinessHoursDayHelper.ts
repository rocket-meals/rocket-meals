import { Businesshours } from './databaseTypes/types';

export type BusinessHoursRowLike = Partial<
  Pick<Businesshours, 'id' | 'group' | 'status' | 'time_start' | 'time_end' | 'date_valid_from' | 'date_valid_till' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday'>
>;

/** A time range of one day, as "HH:mm". */
export type BusinessHoursTimeRange = { start: string; end: string };

/**
 * What shows next to the day in the food offers list:
 * - `none`: closed that day or no hours at all, nothing shows
 * - `time`: exactly one group of hours applies that day, its current or next time range
 * - `several_groups`: several groups apply (e.g. opening hours and food serving), only a button
 *   that opens the business hours
 */
export type BusinessHoursOfDay = { kind: 'none' } | { kind: 'time'; range: BusinessHoursTimeRange } | { kind: 'several_groups' };

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

const NO_GROUP = '';

const pad = (value: number): string => String(value).padStart(2, '0');

/** Finds what shows next to a day in the food offers list, from the business hours rows of a building. */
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

  /** "2026-12-18" of the local date of `now`. */
  static toLocalDateOnly(now: Date): string {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  /** "14:05" of the local time of `now`. */
  static toLocalTime(now: Date): string {
    return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  /** "11:30:00" → "11:30". */
  static formatTime(time: string): string {
    return time.slice(0, 5);
  }

  private static isPublished(row: BusinessHoursRowLike): boolean {
    return !row.status || row.status === 'published';
  }

  private static getGroupKey(row: BusinessHoursRowLike): string {
    const group = row.group;
    if (!group) {
      return NO_GROUP;
    }
    return typeof group === 'string' ? group : group.id;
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

  /** The time range that is open now or opens next today. After the last one: the last one. On other days: the first one. */
  static pickRange(ranges: BusinessHoursTimeRange[], date: string, now: Date): BusinessHoursTimeRange | null {
    if (ranges.length === 0) {
      return null;
    }
    if (BusinessHoursDayHelper.toDateOnly(date) !== BusinessHoursDayHelper.toLocalDateOnly(now)) {
      return ranges[0]!;
    }
    const time = BusinessHoursDayHelper.toLocalTime(now);
    return ranges.find(range => range.end > time) ?? ranges.at(-1)!;
  }

  /**
   * What shows next to the day: the groups of hours (rows without a group count as one group)
   * that are open that day decide. One group: its current or next time. Several: a button.
   *
   * @param rows the business hours rows of the building
   * @param now the current time of the device, for the next time today
   */
  static getHoursOfDay(params: { date: string; rows: BusinessHoursRowLike[]; now: Date }): BusinessHoursOfDay {
    const { date, now } = params;
    const weekday = BusinessHoursDayHelper.getWeekdayKey(date);
    const rowsByGroup = params.rows
      .filter(row => BusinessHoursDayHelper.isPublished(row))
      .reduce<Map<string, BusinessHoursRowLike[]>>((acc, row) => {
        const key = BusinessHoursDayHelper.getGroupKey(row);
        acc.set(key, [...(acc.get(key) ?? []), row]);
        return acc;
      }, new Map());

    const rangesPerOpenGroup = [...rowsByGroup.values()]
      .map(groupRows =>
        BusinessHoursDayHelper.mergeRanges(
          BusinessHoursDayHelper.getRowsValidOnDate(groupRows, date)
            .filter(row => !!row[weekday] && !!row.time_start && !!row.time_end)
            .map(row => ({ start: BusinessHoursDayHelper.formatTime(row.time_start!), end: BusinessHoursDayHelper.formatTime(row.time_end!) }))
        )
      )
      .filter(ranges => ranges.length > 0);

    if (rangesPerOpenGroup.length === 0) {
      return { kind: 'none' };
    }
    if (rangesPerOpenGroup.length > 1) {
      return { kind: 'several_groups' };
    }
    const range = BusinessHoursDayHelper.pickRange(rangesPerOpenGroup[0]!, date, now);
    return range ? { kind: 'time', range } : { kind: 'none' };
  }
}
