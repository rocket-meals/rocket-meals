import { BusinessHoursDayHelper, BusinessHoursGroupLike, BusinessHoursRowLike, BusinessHoursValidIn, LecturePeriodLike } from '../BusinessHoursDayHelper';

// Winter semester 2026/27 of a university: 12.10.2026 to 29.01.2027
const LECTURE_PERIODS: LecturePeriodLike[] = [
  { date_start: '2026-04-13', date_end: '2026-07-17', status: 'published' },
  { date_start: '2026-10-12', date_end: '2027-01-29', status: 'published' },
];

const weekdays = { monday: true, tuesday: true, wednesday: true, thursday: true, friday: true };

// Groups like the ones of the Hannover backend
const GROUPS: BusinessHoursGroupLike[] = [
  { id: 'free-opening', sort: 1, valid_in: BusinessHoursValidIn.lectureFreePeriod },
  { id: 'free-food', sort: 2, valid_in: BusinessHoursValidIn.lectureFreePeriod, show_on_foodoffers_day: true },
  { id: 'lecture-opening', sort: 4, valid_in: BusinessHoursValidIn.lecturePeriod },
  { id: 'lecture-food', sort: 5, valid_in: BusinessHoursValidIn.lecturePeriod, show_on_foodoffers_day: true },
];

const ROWS: BusinessHoursRowLike[] = [
  { group: 'free-opening', time_start: '09:00:00', time_end: '15:00:00', ...weekdays },
  { group: 'free-food', time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
  { group: 'lecture-opening', time_start: '08:00:00', time_end: '16:00:00', ...weekdays },
  { group: 'lecture-food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
  { group: 'lecture-food', time_start: '11:45:00', time_end: '13:45:00', saturday: true },
];

describe('BusinessHoursDayHelper.getWeekdayKey', () => {
  it('uses the calendar day, independent of the time zone', () => {
    expect(BusinessHoursDayHelper.getWeekdayKey('2026-12-18')).toBe('friday');
    expect(BusinessHoursDayHelper.getWeekdayKey('2026-12-20T23:30:00.000Z')).toBe('sunday');
  });
});

describe('BusinessHoursDayHelper.getPeriodOfDate', () => {
  it('knows lecture period and lecture free period between entered periods', () => {
    expect(BusinessHoursDayHelper.getPeriodOfDate('2026-12-18', LECTURE_PERIODS)).toBe(BusinessHoursValidIn.lecturePeriod);
    expect(BusinessHoursDayHelper.getPeriodOfDate('2026-10-12', LECTURE_PERIODS)).toBe(BusinessHoursValidIn.lecturePeriod);
    expect(BusinessHoursDayHelper.getPeriodOfDate('2027-01-29', LECTURE_PERIODS)).toBe(BusinessHoursValidIn.lecturePeriod);
    expect(BusinessHoursDayHelper.getPeriodOfDate('2026-08-20', LECTURE_PERIODS)).toBe(BusinessHoursValidIn.lectureFreePeriod);
  });

  it('follows the typical semester dates without periods or outside of the entered ones', () => {
    expect(BusinessHoursDayHelper.getPeriodOfDate('2026-12-18', [])).toBe(BusinessHoursValidIn.lecturePeriod);
    expect(BusinessHoursDayHelper.getPeriodOfDate('2026-12-18', undefined)).toBe(BusinessHoursValidIn.lecturePeriod);
    expect(BusinessHoursDayHelper.getPeriodOfDate('2027-03-01', LECTURE_PERIODS)).toBe(BusinessHoursValidIn.lectureFreePeriod);
    expect(BusinessHoursDayHelper.getPeriodOfDate('2026-01-05', LECTURE_PERIODS)).toBe(BusinessHoursValidIn.lecturePeriod);
  });

  it('knows the typical semester dates', () => {
    expect(BusinessHoursDayHelper.getDefaultPeriodOfDate('2027-02-07')).toBe(BusinessHoursValidIn.lecturePeriod);
    expect(BusinessHoursDayHelper.getDefaultPeriodOfDate('2027-02-08')).toBe(BusinessHoursValidIn.lectureFreePeriod);
    expect(BusinessHoursDayHelper.getDefaultPeriodOfDate('2027-04-10')).toBe(BusinessHoursValidIn.lecturePeriod);
    expect(BusinessHoursDayHelper.getDefaultPeriodOfDate('2027-07-21')).toBe(BusinessHoursValidIn.lectureFreePeriod);
    expect(BusinessHoursDayHelper.getDefaultPeriodOfDate('2027-10-14')).toBe(BusinessHoursValidIn.lectureFreePeriod);
    expect(BusinessHoursDayHelper.getDefaultPeriodOfDate('2027-10-15')).toBe(BusinessHoursValidIn.lecturePeriod);
  });

  it('ignores unpublished and incomplete periods', () => {
    const lectureFreeDay = '2026-09-01';
    expect(BusinessHoursDayHelper.getPeriodOfDate(lectureFreeDay, [{ date_start: '2026-08-01', date_end: '2026-09-30', status: 'draft' }])).toBe(BusinessHoursValidIn.lectureFreePeriod);
    expect(BusinessHoursDayHelper.getPeriodOfDate(lectureFreeDay, [{ date_start: '2026-08-01', date_end: null }])).toBe(BusinessHoursValidIn.lectureFreePeriod);
  });
});

describe('BusinessHoursDayHelper.getRowsValidOnDate', () => {
  it('prefers rows whose date range contains the day', () => {
    const rows: BusinessHoursRowLike[] = [
      { id: 'default', time_start: '11:00:00', time_end: '14:00:00' },
      { id: 'christmas', date_valid_from: '2026-12-21', date_valid_till: '2027-01-03', time_start: '12:00:00', time_end: '13:00:00' },
    ];
    expect(BusinessHoursDayHelper.getRowsValidOnDate(rows, '2026-12-22').map(row => row.id)).toEqual(['christmas']);
    expect(BusinessHoursDayHelper.getRowsValidOnDate(rows, '2026-12-18').map(row => row.id)).toEqual(['default']);
  });
});

describe('BusinessHoursDayHelper.mergeRanges', () => {
  it('joins overlapping ranges and keeps separate ones', () => {
    expect(
      BusinessHoursDayHelper.mergeRanges([
        { start: '14:00', end: '16:00' },
        { start: '08:00', end: '10:00' },
        { start: '09:30', end: '11:00' },
      ])
    ).toEqual([
      { start: '08:00', end: '11:00' },
      { start: '14:00', end: '16:00' },
    ]);
  });
});

describe('BusinessHoursDayHelper.getHoursOfDay', () => {
  it('shows the marked group of the lecture period', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: ROWS, groups: GROUPS, lecturePeriods: LECTURE_PERIODS })).toEqual({
      state: 'open',
      groupId: 'lecture-food',
      ranges: [{ start: '11:30', end: '14:30' }],
    });
  });

  it('shows the marked group of the lecture free period', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-08-20', rows: ROWS, groups: GROUPS, lecturePeriods: LECTURE_PERIODS })).toEqual({
      state: 'open',
      groupId: 'free-food',
      ranges: [{ start: '11:30', end: '14:00' }],
    });
  });

  it('is closed when the marked group has no hours on that weekday', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-08-22', rows: ROWS, groups: GROUPS, lecturePeriods: LECTURE_PERIODS })).toEqual({ state: 'closed', groupId: 'free-food' });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-19', rows: ROWS, groups: GROUPS, lecturePeriods: LECTURE_PERIODS })).toEqual({
      state: 'open',
      groupId: 'lecture-food',
      ranges: [{ start: '11:45', end: '13:45' }],
    });
  });

  it('uses the typical semester dates without entered periods', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: ROWS, groups: GROUPS, lecturePeriods: [] })?.groupId).toBe('lecture-food');
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2027-03-01', rows: ROWS, groups: GROUPS, lecturePeriods: [] })?.groupId).toBe('free-food');
  });

  it('takes the first group with hours on that day when no group is marked', () => {
    const groups = GROUPS.map(group => ({ ...group, show_on_foodoffers_day: false }));
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: ROWS, groups, lecturePeriods: LECTURE_PERIODS })).toEqual({
      state: 'open',
      groupId: 'lecture-opening',
      ranges: [{ start: '08:00', end: '16:00' }],
    });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-20', rows: ROWS, groups, lecturePeriods: LECTURE_PERIODS })).toEqual({ state: 'closed', groupId: null });
  });

  it('uses rows without a group, like the backends with a single list of hours', () => {
    const rows: BusinessHoursRowLike[] = [
      { group: null, time_start: '11:30:00', time_end: '14:15:00', ...weekdays },
      { group: null, time_start: '12:00:00', time_end: '13:00:00', saturday: true },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-19', rows, groups: [] })).toEqual({ state: 'open', groupId: null, ranges: [{ start: '12:00', end: '13:00' }] });
  });

  it('returns null for a building without hours', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: [], groups: GROUPS })).toBeNull();
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: [{ ...ROWS[0], status: 'archived' }], groups: GROUPS })).toBeNull();
  });
});
