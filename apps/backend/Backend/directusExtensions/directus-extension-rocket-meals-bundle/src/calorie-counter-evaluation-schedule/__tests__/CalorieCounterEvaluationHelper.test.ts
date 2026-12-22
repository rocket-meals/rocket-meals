import { describe, expect, it } from '@jest/globals';
import type { CalorieCounterEntryData, DatabaseTypes } from 'repo-depkit-common';
import { CalorieCounterEvaluationHelper } from '../CalorieCounterEvaluationHelper';

const WEEK = { start: '2026-12-14', end: '2026-12-20' };
const PEOPLE = Array.from({ length: 10 }, (_, index) => `profile-${index}`);

const entry = (profile: string, kcal = 700, data: Partial<CalorieCounterEntryData> = {}, row: Partial<DatabaseTypes.CalorieCounterEntries> = {}): Partial<DatabaseTypes.CalorieCounterEntries> => ({
  profile,
  date: '2026-12-15',
  canteen: 'canteen-1',
  data: { entry_id: 'entry', name: 'Tortellini', portions: 1, food: { id: 'food-1', name: 'Tortellini' }, foodoffer: null, canteen: null, values: [{ id: 'attribute-1', key: 'calories_kcal', name: 'Energie', value: kcal }], ...data },
  ...row,
});

describe('CalorieCounterEvaluationHelper', () => {
  it('takes the last week that is over', () => {
    expect(CalorieCounterEvaluationHelper.getLastCompletedWeek(new Date(2026, 11, 21, 4))).toEqual(WEEK);
    expect(CalorieCounterEvaluationHelper.getLastCompletedWeek(new Date(2026, 11, 27, 4))).toEqual(WEEK);
  });

  it('gives a row for all and one per canteen', () => {
    const rows = CalorieCounterEvaluationHelper.evaluate(
      WEEK,
      PEOPLE.flatMap(person => [entry(person), entry(person, 300, { food: null, name: ' Müsli', portions: 2 }, { canteen: null })])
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
    const entries = PEOPLE.slice(0, 9).flatMap(person => [entry(person), entry(person), entry(person)]);
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, entries)).toEqual([]);
  });

  it('leaves out what only a few people ate', () => {
    const entries = [...PEOPLE.map(person => entry(person)), entry('profile-0', 400, { food: null, name: 'Omas Kuchen' })];
    expect(JSON.stringify(CalorieCounterEvaluationHelper.evaluate(WEEK, entries)[0]?.foods)).not.toContain('kuchen');
  });

  it('skips other weeks and broken copies', () => {
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, PEOPLE.map(person => entry(person, 700, {}, { date: '2026-12-21' })))).toEqual([]);
    expect(CalorieCounterEvaluationHelper.evaluate(WEEK, PEOPLE.map(person => entry(person, 700, {}, { data: null })))).toEqual([]);
  });
});
