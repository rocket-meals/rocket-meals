import { BusinessHoursDayHelper, BusinessHoursRowLike } from '../BusinessHoursDayHelper';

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

describe('BusinessHoursDayHelper.mergeRanges and intersectRanges', () => {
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

  it('keeps only the times in both lists', () => {
    expect(BusinessHoursDayHelper.intersectRanges([{ start: '11:30', end: '14:30' }], [{ start: '11:30', end: '14:00' }])).toEqual([{ start: '11:30', end: '14:00' }]);
    expect(
      BusinessHoursDayHelper.intersectRanges(
        [
          { start: '08:00', end: '10:00' },
          { start: '12:00', end: '15:00' },
        ],
        [{ start: '09:00', end: '13:00' }]
      )
    ).toEqual([
      { start: '09:00', end: '10:00' },
      { start: '12:00', end: '13:00' },
    ]);
    expect(BusinessHoursDayHelper.intersectRanges([{ start: '08:00', end: '10:00' }], [{ start: '10:00', end: '12:00' }])).toEqual([]);
  });
});

describe('BusinessHoursDayHelper.getHoursOfDay', () => {
  it('shows the time that holds in every group, whatever period it is', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: ROWS })).toEqual({ state: 'open', ranges: [{ start: '11:30', end: '14:00' }] });
  });

  it('varies when one group is open and another is closed on that day', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-19', rows: ROWS })).toEqual({ state: 'varies' });
  });

  it('varies when the groups have no common time', () => {
    const rows: BusinessHoursRowLike[] = [
      { group: 'breakfast', time_start: '08:00:00', time_end: '10:00:00', ...weekdays },
      { group: 'lunch', time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows })).toEqual({ state: 'varies' });
  });

  it('is closed when no group has hours on that day', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-20', rows: ROWS })).toEqual({ state: 'closed' });
  });

  it('shows the hours of a single list of hours, like the backends without groups', () => {
    const rows: BusinessHoursRowLike[] = [
      { group: null, time_start: '11:30:00', time_end: '14:15:00', ...weekdays },
      { group: null, time_start: '12:00:00', time_end: '13:00:00', saturday: true },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-19', rows })).toEqual({ state: 'open', ranges: [{ start: '12:00', end: '13:00' }] });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows })).toEqual({ state: 'open', ranges: [{ start: '11:30', end: '14:15' }] });
  });

  it('uses dated rows of a group on their days', () => {
    const rows: BusinessHoursRowLike[] = [
      { group: 'food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
      { group: 'food', time_start: '12:00:00', time_end: '13:30:00', date_valid_from: '2026-12-21', date_valid_till: '2026-12-23', ...weekdays },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-22', rows })).toEqual({ state: 'open', ranges: [{ start: '12:00', end: '13:30' }] });
  });

  it('returns null for a building without hours', () => {
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: [] })).toBeNull();
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: '2026-12-18', rows: [{ ...ROWS[0], status: 'archived' }] })).toBeNull();
  });
});
