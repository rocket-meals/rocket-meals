/**
 * CalorieCounterEvaluationHelper.ts – what the canteen gets to see of the calorie counter.
 *
 * Every entry belongs to somebody who agreed to store it online, the database takes none without. The
 * canteen may also look at the single entries, but these are gone once somebody withdraws. The
 * evaluation stays, so it must not point to anyone: a number that stands for fewer than 10 people is
 * left out.
 */

import { CALORIE_COUNTER_NUTRIENTS, type CalorieCounterEntryData, type CalorieCounterNutrient, type DatabaseTypes } from 'repo-depkit-common';

export const CALORIE_COUNTER_EVALUATION_WORKFLOW_ID = 'calorie-counter-evaluation';

/** Not part of `CollectionNames`: adding them there would make every hook wait for these tables. */
export const CALORIE_COUNTER_ENTRIES_COLLECTION = 'calorie_counter_entries';
export const CALORIE_COUNTER_EVALUATIONS_COLLECTION = 'calorie_counter_evaluations';

type Entry = Partial<DatabaseTypes.CalorieCounterEntries>;

export type EvaluatedFood = {
  /** Id of the food, missing for something people typed in themselves. */
  food?: string;
  name: string;
  persons: number;
  entries: number;
  portions: number;
};

export type EvaluatedWeek = { start: string; end: string };

type EntryOfPerson = { day: string; person: string; canteen: string | undefined; data: CalorieCounterEntryData };

export class CalorieCounterEvaluationHelper {
  public static readonly MIN_PERSONS = 10;

  /** The last week that is over, Monday to Sunday, as local days. */
  static getLastCompletedWeek(now: Date): EvaluatedWeek {
    const daysSinceMonday = (now.getDay() + 6) % 7;
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday - 7);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { start: CalorieCounterEvaluationHelper._toDay(start), end: CalorieCounterEvaluationHelper._toDay(end) };
  }

  /** One row for all entries (without canteen) and one per canteen. Rows with too few people are missing. */
  static evaluate(week: EvaluatedWeek, entries: readonly Entry[]): Partial<DatabaseTypes.CalorieCounterEvaluations>[] {
    const inWeek: EntryOfPerson[] = [];
    for (const entry of entries) {
      const person = CalorieCounterEvaluationHelper._getId(entry.profile);
      const day = entry.date?.slice(0, 10);
      const data = CalorieCounterEvaluationHelper._getData(entry);
      if (person && data && day && day >= week.start && day <= week.end) {
        inWeek.push({ day, person, data, canteen: CalorieCounterEvaluationHelper._getId(entry.canteen) });
      }
    }

    const canteens = [...new Set(inWeek.map(({ canteen }) => canteen).filter((canteen): canteen is string => Boolean(canteen)))].sort((a, b) => a.localeCompare(b));
    const rows = [
      CalorieCounterEvaluationHelper._evaluateGroup(week, null, inWeek),
      ...canteens.map(canteen =>
        CalorieCounterEvaluationHelper._evaluateGroup(
          week,
          canteen,
          inWeek.filter(entry => entry.canteen === canteen)
        )
      ),
    ];
    return rows.filter((row): row is Partial<DatabaseTypes.CalorieCounterEvaluations> => row !== null);
  }

  private static _evaluateGroup(week: EvaluatedWeek, canteen: string | null, group: readonly EntryOfPerson[]): Partial<DatabaseTypes.CalorieCounterEvaluations> | null {
    const persons = new Set(group.map(({ person }) => person)).size;
    if (persons < CalorieCounterEvaluationHelper.MIN_PERSONS) {
      return null;
    }
    const averages = Object.fromEntries(CALORIE_COUNTER_NUTRIENTS.map(nutrient => [`average_${nutrient}`, CalorieCounterEvaluationHelper._getAveragePerPersonAndDay(nutrient, group)]));
    return { week_start: week.start, canteen, persons, entries: group.length, ...averages, foods: CalorieCounterEvaluationHelper._evaluateFoods(group) };
  }

  /** Only days on which every entry has the value count, a missing value would lower the average. */
  private static _getAveragePerPersonAndDay(nutrient: CalorieCounterNutrient, group: readonly EntryOfPerson[]): number | null {
    const days = new Map<string, { person: string; sum: number; isComplete: boolean }>();
    for (const { day: date, data, person } of group) {
      const key = `${person} ${date}`;
      const day = days.get(key) ?? { person, sum: 0, isComplete: true };
      const value = data.values.find(({ key: valueKey }) => valueKey === nutrient)?.value;
      if (typeof value === 'number') {
        day.sum += value * data.portions;
      } else {
        day.isComplete = false;
      }
      days.set(key, day);
    }
    const complete = [...days.values()].filter(day => day.isComplete);
    if (new Set(complete.map(day => day.person)).size < CalorieCounterEvaluationHelper.MIN_PERSONS) {
      return null;
    }
    return CalorieCounterEvaluationHelper._round(complete.reduce((sum, day) => sum + day.sum, 0) / complete.length);
  }

  /** Foods by their id, own entries by their name. Names only a few people typed never appear. */
  private static _evaluateFoods(group: readonly EntryOfPerson[]): EvaluatedFood[] {
    const foods = new Map<string, { food?: string; name: string; persons: Set<string>; entries: number; portions: number }>();
    for (const { data, person } of group) {
      const name = data.name.trim();
      const key = data.food ? `food ${data.food.id}` : `name ${name.toLowerCase()}`;
      const food = foods.get(key) ?? { ...(data.food ? { food: data.food.id } : {}), name: data.food ? name : name.toLowerCase(), persons: new Set<string>(), entries: 0, portions: 0 };
      food.persons.add(person);
      food.entries += 1;
      food.portions += data.portions;
      foods.set(key, food);
    }
    return [...foods.values()]
      .filter(food => food.persons.size >= CalorieCounterEvaluationHelper.MIN_PERSONS)
      .map(food => ({ ...food, persons: food.persons.size, portions: CalorieCounterEvaluationHelper._round(food.portions) }))
      .sort((a, b) => b.portions - a.portions || a.name.localeCompare(b.name));
  }

  /** Null when the copy in the entry is not what the app writes. */
  private static _getData(entry: Entry): CalorieCounterEntryData | null {
    const data = entry.data as Partial<CalorieCounterEntryData> | null | undefined;
    const isValid = typeof data === 'object' && typeof data?.name === 'string' && typeof data.portions === 'number' && Array.isArray(data.values);
    return isValid ? (data as CalorieCounterEntryData) : null;
  }

  private static _getId(relation: string | { id: string } | null | undefined): string | undefined {
    return typeof relation === 'object' ? relation?.id : relation;
  }

  private static _round(value: number): number {
    return Math.round(value * 10) / 10;
  }

  private static _toDay(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
}
