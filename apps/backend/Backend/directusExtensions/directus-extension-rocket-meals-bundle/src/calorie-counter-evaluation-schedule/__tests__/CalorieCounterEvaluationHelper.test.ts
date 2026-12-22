import { describe, expect, it } from '@jest/globals';
import type { DatabaseTypes } from 'repo-depkit-common';
import { CalorieCounterEvaluationHelper } from '../CalorieCounterEvaluationHelper';

const WEEK = { start: '2026-12-14', end: '2026-12-20' };
const PEOPLE = Array.from({ length: 10 }, (_, index) => `profile-${index}`);

const consent = (profile: string): Partial<DatabaseTypes.CalorieCounterSettings> => ({ profile, date_online_storage_consent: '2026-12-01T12:00:00.000Z', date_evaluation_consent: '2026-12-01T12:00:00.000Z' });
const entry = (profile: string, values: Partial<DatabaseTypes.CalorieCounterEntries> = {}): Partial<DatabaseTypes.CalorieCounterEntries> => ({ profile, date: '2026-12-15', name: 'Tortellini', portions: 1, calories_kcal: 700, food: 'food-1', canteen: 'canteen-1', ...values });

describe('CalorieCounterEvaluationHelper', () => {
  it('takes the last week that is over', () => {
    expect(CalorieCounterEvaluationHelper.getLastCompletedWeek(new Date(2026, 11, 21, 4))).toEqual(WEEK);
    expect(CalorieCounterEvaluationHelper.getLastCompletedWeek(new Date(2026, 11, 27, 4))).toEqual(WEEK);
  });

  it('gives a row for all and one per canteen', () => {
    const rows = CalorieCounterEvaluationHelper.evaluate(
      WEEK,
      PEOPLE.flatMap(person => [entry(person), entry(person, { food: null, canteen: null, name: ' Müsli', calories_kcal: 300, portions: 2 })]),
      PEOPLE.map(person => consent(person))
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ week_start: '2026-12-14', canteen: null, persons: 10, entries: 20, average_calories_kcal: 1300, average_fat_g: null });
    expect(rows[0]?.foods).toEqual([
      { name: 'müsli', persons: 10, entries: 10, portions: 20 },
      { food: 'food-1', name: 'Tortellini', persons: 10, entries: 10, portions: 10 },
    ]);
    expect(rows[1]).toMatchObject({ canteen: 'canteen-1', persons: 10, entries: 10, average_calories_kcal: 700 });
  });

  it('gives nothing for fewer than 10 people, however many entries they have', () => {
    const nine = PEOPLE.slice(0, 9);
    const entries = nine.flatMap(person => [entry(person), entry(person), entry(person)]);
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, entries, nine.map(person => consent(person)))).toEqual([]);
  });

  it('leaves out what only a few people ate', () => {
    const entries = [...PEOPLE.map(person => entry(person)), entry('profile-0', { food: null, name: 'Omas Kuchen' })];
    const foods = CalorieCounterEvaluationHelper.evaluate(WEEK, entries, PEOPLE.map(person => consent(person)))[0]?.foods;
    expect(JSON.stringify(foods)).not.toContain('kuchen');
  });

  it('skips people without both consents and other weeks', () => {
    const entries = PEOPLE.map(person => entry(person));
    const others = PEOPLE.slice(1).map(person => consent(person));
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, entries, others)).toEqual([]);
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, entries, [...others, { ...consent('profile-0'), date_evaluation_consent: null }])).toEqual([]);
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, entries, [...others, { ...consent('profile-0'), date_online_storage_consent: null }])).toEqual([]);
    const everyone = PEOPLE.map(person => consent(person));
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, entries, everyone)).not.toEqual([]);
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, PEOPLE.map(person => entry(person, { date: '2026-12-21' })), everyone)).toEqual([]);
  });
});
