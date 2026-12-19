import { BusinessHoursDayHelper, BusinessHoursRowLike } from '../BusinessHoursDayHelper';

const weekdays = { monday: true, tuesday: true, wednesday: true, thursday: true, friday: true };
// Friday 18.12.2026, 10:00 local time
const NOW = new Date(2026, 11, 18, 10, 0);
const TODAY = '2026-12-18';
const SATURDAY = '2026-12-19';
const MONDAY = '2026-12-21';

describe('BusinessHoursDayHelper', () => {
  it('knows the weekday of a date', () => {
    expect(BusinessHoursDayHelper.getWeekdayKey(TODAY)).toBe('friday');
    expect(BusinessHoursDayHelper.getWeekdayKey('2026-12-20T23:00:00Z')).toBe('sunday');
  });

  it('shows the time with only one group (rows without a group count as one)', () => {
    const rows: BusinessHoursRowLike[] = [{ time_start: '11:30:00', time_end: '14:15:00', ...weekdays }];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: TODAY, rows, now: NOW })).toEqual({ kind: 'time', range: { start: '11:30', end: '14:15' } });
  });

  it('shows nothing when closed that day or without hours', () => {
    const rows: BusinessHoursRowLike[] = [{ group: 'food', time_start: '11:30:00', time_end: '14:00:00', ...weekdays }];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: SATURDAY, rows, now: NOW })).toEqual({ kind: 'none' });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: TODAY, rows: [], now: NOW })).toEqual({ kind: 'none' });
  });

  it('shows a button when several groups are open that day', () => {
    const rows: BusinessHoursRowLike[] = [
      { group: 'opening', time_start: '08:00:00', time_end: '15:00:00', ...weekdays },
      { group: 'food', time_start: '11:30:00', time_end: '14:30:00', ...weekdays },
      { group: 'food-break', time_start: '11:30:00', time_end: '14:00:00', saturday: true },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: TODAY, rows, now: NOW })).toEqual({ kind: 'several_groups' });
    // On Saturday only one group is open
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: SATURDAY, rows, now: NOW })).toEqual({ kind: 'time', range: { start: '11:30', end: '14:00' } });
  });

  it('shows the current or next time range today, the first one on other days', () => {
    const rows: BusinessHoursRowLike[] = [
      { time_start: '07:30:00', time_end: '09:30:00', ...weekdays },
      { time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
      { time_start: '17:00:00', time_end: '19:00:00', ...weekdays },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: TODAY, rows, now: NOW })).toEqual({ kind: 'time', range: { start: '11:30', end: '14:00' } });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: TODAY, rows, now: new Date(2026, 11, 18, 12, 0) })).toEqual({ kind: 'time', range: { start: '11:30', end: '14:00' } });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: TODAY, rows, now: new Date(2026, 11, 18, 20, 0) })).toEqual({ kind: 'time', range: { start: '17:00', end: '19:00' } });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: MONDAY, rows, now: NOW })).toEqual({ kind: 'time', range: { start: '07:30', end: '09:30' } });
  });

  it('joins overlapping rows of one group', () => {
    const rows: BusinessHoursRowLike[] = [
      { time_start: '11:00:00', time_end: '13:00:00', ...weekdays },
      { time_start: '12:30:00', time_end: '14:30:00', ...weekdays },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: MONDAY, rows, now: NOW })).toEqual({ kind: 'time', range: { start: '11:00', end: '14:30' } });
  });

  it('prefers rows dated to cover the day and ignores unpublished rows', () => {
    const rows: BusinessHoursRowLike[] = [
      { time_start: '11:30:00', time_end: '14:00:00', ...weekdays },
      { time_start: '12:00:00', time_end: '13:00:00', date_valid_from: '2026-12-21', date_valid_till: '2026-12-23', ...weekdays },
      { time_start: '08:00:00', time_end: '20:00:00', status: 'draft', ...weekdays },
    ];
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: MONDAY, rows, now: NOW })).toEqual({ kind: 'time', range: { start: '12:00', end: '13:00' } });
    expect(BusinessHoursDayHelper.getHoursOfDay({ date: TODAY, rows, now: NOW })).toEqual({ kind: 'time', range: { start: '11:30', end: '14:00' } });
  });
});
