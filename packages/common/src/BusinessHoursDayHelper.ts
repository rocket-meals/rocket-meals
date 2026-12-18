import { Businesshours, BusinesshoursGroups } from './databaseTypes/types';

/**
 * Values of `businesshours_groups.valid_in`: when the hours of a group apply.
 * `lecture_period` and `lecture_free_period` follow the rows of `lecture_periods`.
 */
export const BusinessHoursValidIn = {
  always: 'always',
  lecturePeriod: 'lecture_period',
  lectureFreePeriod: 'lecture_free_period',
} as const;
export type BusinessHoursValidIn = (typeof BusinessHoursValidIn)[keyof typeof BusinessHoursValidIn];

/** A row of `lecture_periods`: first and last day of the lecture period (both inclusive, "YYYY-MM-DD"). */
export type LecturePeriodLike = {
  date_start?: string | null;
  date_end?: string | null;
  status?: string | null;
};

/** `businesshours_groups` with the fields that are not in the generated types yet. */
export type BusinessHoursGroupLike = Pick<BusinesshoursGroups, 'id'> &
  Partial<Pick<BusinesshoursGroups, 'sort' | 'status'>> & {
    valid_in?: string | null;
    show_on_foodoffers_day?: boolean | null;
  };

export type BusinessHoursRowLike = Partial<
  Pick<Businesshours, 'id' | 'group' | 'status' | 'time_start' | 'time_end' | 'date_valid_from' | 'date_valid_till' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday'>
>;

/** A time range of one day, as "HH:mm". */
export type BusinessHoursTimeRange = { start: string; end: string };

export type BusinessHoursOfDay =
  | { state: 'open'; groupId: string | null; ranges: BusinessHoursTimeRange[] }
  | { state: 'closed'; groupId: string | null };

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

const PUBLISHED = 'published';

/**
 * Finds the opening hours of a building for one day, for the time next to the day in the food
 * offers list. Groups of business hours can be limited to the lecture period or the lecture free
 * period. The periods follow typical German semester dates, entered `lecture_periods` win.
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

  private static isPublished(item: { status?: string | null }): boolean {
    return !item.status || item.status === PUBLISHED;
  }

  /**
   * Typical lecture periods of German universities, as "MM-DD" (both inclusive): winter semester
   * from mid October to the start of February, summer semester from mid April to late July. Used
   * when no `lecture_periods` are entered for the day, so nobody has to maintain them. At the edges
   * it can be off by about a week. Entered periods win.
   */
  static readonly DEFAULT_LECTURE_PERIODS: readonly { start: string; end: string }[] = [
    { start: '10-15', end: '12-31' },
    { start: '01-01', end: '02-07' },
    { start: '04-10', end: '07-20' },
  ];

  static getDefaultPeriodOfDate(date: string): Exclude<BusinessHoursValidIn, 'always'> {
    const monthAndDay = BusinessHoursDayHelper.toDateOnly(date).slice(5);
    const isInLecturePeriod = BusinessHoursDayHelper.DEFAULT_LECTURE_PERIODS.some(period => period.start <= monthAndDay && monthAndDay <= period.end);
    return isInLecturePeriod ? BusinessHoursValidIn.lecturePeriod : BusinessHoursValidIn.lectureFreePeriod;
  }

  /**
   * Whether the day is in a lecture period. Entered `lecture_periods` decide for the days between
   * the first start and the last end. Other days, or without entered periods, follow
   * DEFAULT_LECTURE_PERIODS.
   */
  static getPeriodOfDate(date: string, lecturePeriods: LecturePeriodLike[] | null | undefined): Exclude<BusinessHoursValidIn, 'always'> {
    const day = BusinessHoursDayHelper.toDateOnly(date);
    const periods = (lecturePeriods ?? []).filter(period => BusinessHoursDayHelper.isPublished(period) && !!period.date_start && !!period.date_end);
    if (periods.length === 0) {
      return BusinessHoursDayHelper.getDefaultPeriodOfDate(day);
    }
    const isInLecturePeriod = periods.some(period => BusinessHoursDayHelper.toDateOnly(period.date_start!) <= day && day <= BusinessHoursDayHelper.toDateOnly(period.date_end!));
    if (isInLecturePeriod) {
      return BusinessHoursValidIn.lecturePeriod;
    }
    const firstStart = periods.map(period => BusinessHoursDayHelper.toDateOnly(period.date_start!)).sort()[0]!;
    const lastEnd = periods.map(period => BusinessHoursDayHelper.toDateOnly(period.date_end!)).sort().at(-1)!;
    if (day < firstStart || day > lastEnd) {
      return BusinessHoursDayHelper.getDefaultPeriodOfDate(day);
    }
    return BusinessHoursValidIn.lectureFreePeriod;
  }

  /** Groups without `valid_in` or with "always" always count, the others only in their period. */
  static isGroupValidOnDate(group: BusinessHoursGroupLike, date: string, lecturePeriods: LecturePeriodLike[] | null | undefined): boolean {
    const validIn = group.valid_in ?? BusinessHoursValidIn.always;
    if (validIn === BusinessHoursValidIn.always) {
      return true;
    }
    return BusinessHoursDayHelper.getPeriodOfDate(date, lecturePeriods) === validIn;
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

  private static getRangesOfRows(rows: BusinessHoursRowLike[], weekday: WeekdayKey): BusinessHoursTimeRange[] {
    const ranges = rows
      .filter(row => !!row[weekday] && !!row.time_start && !!row.time_end)
      .map(row => ({ start: BusinessHoursDayHelper.formatTime(row.time_start!), end: BusinessHoursDayHelper.formatTime(row.time_end!) }));
    return BusinessHoursDayHelper.mergeRanges(ranges);
  }

  private static getGroupId(row: BusinessHoursRowLike): string | null {
    const group = row.group;
    if (!group) {
      return null;
    }
    return typeof group === 'string' ? group : group.id;
  }

  /**
   * The hours of a building on one day.
   *
   * Which group is shown: the first group (by sort) marked `show_on_foodoffers_day` that is valid
   * on the day. Without such a group the first valid group with hours on that weekday, rows without
   * a group last. A marked group without hours on that weekday means closed.
   *
   * @param rows the business hours rows of the building
   * @param groups all business hours groups
   * @returns `null` when the building has no hours at all
   */
  static getHoursOfDay(params: { date: string; rows: BusinessHoursRowLike[]; groups: BusinessHoursGroupLike[]; lecturePeriods?: LecturePeriodLike[] | null }): BusinessHoursOfDay | null {
    const { date, groups, lecturePeriods } = params;
    const rows = params.rows.filter(row => BusinessHoursDayHelper.isPublished(row));
    if (rows.length === 0) {
      return null;
    }
    const weekday = BusinessHoursDayHelper.getWeekdayKey(date);
    const groupsById = new Map(groups.map(group => [group.id, group]));

    const rowsByGroupId = rows.reduce<Map<string | null, BusinessHoursRowLike[]>>((acc, row) => {
      const groupId = BusinessHoursDayHelper.getGroupId(row);
      const key = groupId !== null && groupsById.has(groupId) ? groupId : null;
      acc.set(key, [...(acc.get(key) ?? []), row]);
      return acc;
    }, new Map());

    const sortedGroups = [...groups]
      .filter(group => BusinessHoursDayHelper.isPublished(group) && rowsByGroupId.has(group.id))
      .sort((a, b) => (a.sort ?? Number.MAX_SAFE_INTEGER) - (b.sort ?? Number.MAX_SAFE_INTEGER));
    const validGroups = sortedGroups.filter(group => BusinessHoursDayHelper.isGroupValidOnDate(group, date, lecturePeriods));

    const getRangesOfGroup = (groupId: string | null) => BusinessHoursDayHelper.getRangesOfRows(BusinessHoursDayHelper.getRowsValidOnDate(rowsByGroupId.get(groupId) ?? [], date), weekday);
    const toResult = (groupId: string | null, ranges: BusinessHoursTimeRange[]): BusinessHoursOfDay => (ranges.length > 0 ? { state: 'open', groupId, ranges } : { state: 'closed', groupId });

    const markedGroup = validGroups.find(group => group.show_on_foodoffers_day);
    if (markedGroup) {
      return toResult(markedGroup.id, getRangesOfGroup(markedGroup.id));
    }

    const candidateIds: (string | null)[] = [...validGroups.map(group => group.id), ...(rowsByGroupId.has(null) ? [null] : [])];
    const firstOpen = candidateIds.map(groupId => ({ groupId, ranges: getRangesOfGroup(groupId) })).find(candidate => candidate.ranges.length > 0);
    if (firstOpen) {
      return toResult(firstOpen.groupId, firstOpen.ranges);
    }
    return { state: 'closed', groupId: null };
  }
}
