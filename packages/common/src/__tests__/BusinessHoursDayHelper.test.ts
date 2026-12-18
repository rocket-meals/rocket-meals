import { BusinessHoursDayHelper, BusinessHoursGroupLike, BusinessHoursGroupPeriod, BusinessHoursRowLike } from '../BusinessHoursDayHelper';

const weekdays = { monday: true, tuesday: true, wednesday: true, thursday: true, friday: true };

// Groups like the ones of the Hannover backend: opening hours and food serving, each for the
// lecture period and the lecture free period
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

const GROUPS: BusinessHoursGroupLike[] = [
  { id: 'free-opening', sort: 1, names: ['Vorlesungsfreie Zeit: Öffnungszeiten', 'Lecture-free period: Opening hours'] },
  { id: 'free-food', sort: 2, names: ['Vorlesungsfreie Zeit: Essensausgabe'] },
  { id: 'lecture-opening', sort: 4, names: ['Vorlesungszeit: Öffnungszeiten'] },
  { id: 'lecture-food', sort: 5, names: ['Vorlesungszeit: Essensausgabe'] },
];

describe('BusinessHoursDayHelper.getGroupPeriod and isGroupActive', () => {
  it('reads the period from the names', () => {
    expect(BusinessHoursDayHelper.getGroupPeriod(['Vorlesungsfreie Zeit: Essensausgabe'])).toBe(BusinessHoursGroupPeriod.semesterBreak);
    expect(BusinessHoursDayHelper.getGroupPeriod(['Öffnungszeiten in den Semesterferien'])).toBe(BusinessHoursGroupPeriod.semesterBreak);
    expect(BusinessHoursDayHelper.getGroupPeriod(['Vorlesungszeit: Essensausgabe'])).toBe(BusinessHoursGroupPeriod.semester);
    expect(BusinessHoursDayHelper.getGroupPeriod(['Öffnungszeiten'])).toBeNull();
  });

  it('applies groups without a period always', () => {
    expect(BusinessHoursDayHelper.isGroupActive(['Öffnungszeiten'], true)).toBe(true);
    expect(BusinessHoursDayHelper.isGroupActive(['Vorlesungszeit: Essensausgabe'], false)).toBe(true);
    expect(BusinessHoursDayHelper.isGroupActive(['Vorlesungszeit: Essensausgabe'], true)).toBe(false);
    expect(BusinessHoursDayHelper.isGroupActive(['Vorlesungsfreie Zeit: Essensausgabe'], true)).toBe(true);
  });
});

describe('BusinessHoursDayHelper.getHoursOfDay', () => {
  it('shows the food serving time of the semester', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: ROWS, groups: GROUPS, semesterBreakActive: false })).toEqual({
      state: 'open',
      groupId: 'lecture-food',
      ranges: [{ start: '11:30', end: '14:30' }],
    });
  });

  it('shows the food serving time of the semester break', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: ROWS, groups: GROUPS, semesterBreakActive: true })).toEqual({
      state: 'open',
      groupId: 'free-food',
      ranges: [{ start: '11:30', end: '14:00' }],
    });
  });

  it('is closed when the group has no hours on that weekday', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-19', rows: ROWS, groups: GROUPS, semesterBreakActive: true })).toEqual({ state: 'closed', groupId: 'free-food' });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-19', rows: ROWS, groups: GROUPS, semesterBreakActive: false })).toEqual({
      state: 'open',
      groupId: 'lecture-food',
      ranges: [{ start: '11:45', end: '13:45' }],
    });
  });

  it('shows the hours of a single list of hours, like the backends without groups', () => {
    const rows: BusinessHoursRowLike[] = [
      { group: null, time_start: '11:30:00', time_end: '14:15:00', ...weekdays },
      { group: null, time_start: '12:00:00', time_end: '13:00:00', saturday: true },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-19', rows, groups: [], semesterBreakActive: false })).toEqual({ state: 'open', groupId: null, ranges: [{ start: '12:00', end: '13:00' }] });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-20', rows, groups: [], semesterBreakActive: true })).toEqual({ state: 'closed', groupId: null });
  });

  it('uses dated rows of a group on their days', () => {
    const rows: BusinessHoursRowLike[] = [
      { group: 'food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
      { group: 'food', time_start: '12:00:00', time_end: '13:30:00', date_valid_from: '2026-12-21', date_valid_till: '2026-12-23', ...weekdays },
    ];
    const groups: BusinessHoursGroupLike[] = [{ id: 'food', names: ['Essenausgabe'] }];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-22', rows, groups, semesterBreakActive: false })).toEqual({ state: 'open', groupId: 'food', ranges: [{ start: '12:00', end: '13:30' }] });
  });

  it('returns null for a building without hours', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: [], groups: GROUPS, semesterBreakActive: false })).toBeNull();
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: [{ ...ROWS[0], status: 'archived' }], groups: GROUPS, semesterBreakActive: true })).toBeNull();
  });
});
