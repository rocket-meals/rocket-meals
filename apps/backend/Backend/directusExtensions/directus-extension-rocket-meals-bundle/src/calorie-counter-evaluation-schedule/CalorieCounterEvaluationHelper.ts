/**
 * CalorieCounterEvaluationHelper.ts – what the canteen gets to see of the calorie counter.
 *
 * The entries can be health data, only those of people who agreed to the evaluation count. The canteen
 * may also look at their single entries, but these are gone once somebody withdraws. The evaluation
 * stays, so it must not point to anyone: a number that stands for fewer than 10 people is left out.
 */

import type { DatabaseTypes } from 'repo-depkit-common';

export const CALORIE_COUNTER_EVALUATION_WORKFLOW_ID = 'calorie-counter-evaluation';

/** Not part of `CollectionNames`: adding them there would make every hook wait for these tables. */
export const CALORIE_COUNTER_ENTRIES_COLLECTION = 'calorie_counter_entries';
export const CALORIE_COUNTER_SETTINGS_COLLECTION = 'calorie_counter_settings';
export const CALORIE_COUNTER_EVALUATIONS_COLLECTION = 'calorie_counter_evaluations';

const NUTRIENTS = ['calories_kcal', 'fat_g', 'saturated_fat_g', 'carbohydrate_g', 'sugar_g', 'protein_g', 'salt_g'] as const;
type Nutrient = (typeof NUTRIENTS)[number];

type Entry = Partial<DatabaseTypes.CalorieCounterEntries>;
type Settings = Partial<DatabaseTypes.CalorieCounterSettings>;

export type EvaluatedFood = {
  /** Id of the food, missing for something people typed in themselves. */
  food?: string;
  name: string;
  persons: number;
  entries: number;
  portions: number;
};

export type EvaluatedWeek = { start: string; end: string };

type EntryOfPerson = { entry: Entry; person: string };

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
  static evaluate(week: EvaluatedWeek, entries: readonly Entry[], settings: readonly Settings[]): Partial<DatabaseTypes.CalorieCounterEvaluations>[] {
    const consenting = CalorieCounterEvaluationHelper._getConsentingPersons(settings);
    const allowed: EntryOfPerson[] = [];
    for (const entry of entries) {
      const person = CalorieCounterEvaluationHelper._getId(entry.profile);
      const day = entry.date?.slice(0, 10);
      if (person && consenting.has(person) && day && day >= week.start && day <= week.end) {
        allowed.push({ entry, person });
      }
    }

    const canteens = [...new Set(allowed.map(({ entry }) => entry.canteen).filter((canteen): canteen is string => Boolean(canteen)))].sort((a, b) => a.localeCompare(b));
    const rows = [
      CalorieCounterEvaluationHelper._evaluateGroup(week, null, allowed),
      ...canteens.map(canteen =>
        CalorieCounterEvaluationHelper._evaluateGroup(
          week,
          canteen,
          allowed.filter(({ entry }) => entry.canteen === canteen)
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
    const averages = Object.fromEntries(NUTRIENTS.map(nutrient => [`average_${nutrient}`, CalorieCounterEvaluationHelper._getAveragePerPersonAndDay(nutrient, group)]));
    return { week_start: week.start, canteen, persons, entries: group.length, ...averages, foods: CalorieCounterEvaluationHelper._evaluateFoods(group) };
  }

  /** Only days on which every entry has the value count, a missing value would lower the average. */
  private static _getAveragePerPersonAndDay(nutrient: Nutrient, group: readonly EntryOfPerson[]): number | null {
    const days = new Map<string, { person: string; sum: number; isComplete: boolean }>();
    for (const { entry, person } of group) {
      const key = `${person} ${entry.date?.slice(0, 10)}`;
      const day = days.get(key) ?? { person, sum: 0, isComplete: true };
      const value = entry[nutrient];
      if (typeof value === 'number') {
        day.sum += value * (entry.portions ?? 1);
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
    for (const { entry, person } of group) {
      const name = entry.name?.trim() ?? '';
      const key = entry.food ? `food ${entry.food}` : `name ${name.toLowerCase()}`;
      const food = foods.get(key) ?? { ...(entry.food ? { food: entry.food } : {}), name: entry.food ? name : name.toLowerCase(), persons: new Set<string>(), entries: 0, portions: 0 };
      food.persons.add(person);
      food.entries += 1;
      food.portions += entry.portions ?? 1;
      foods.set(key, food);
    }
    return [...foods.values()]
      .filter(food => food.persons.size >= CalorieCounterEvaluationHelper.MIN_PERSONS)
      .map(food => ({ ...food, persons: food.persons.size, portions: CalorieCounterEvaluationHelper._round(food.portions) }))
      .sort((a, b) => b.portions - a.portions || a.name.localeCompare(b.name));
  }

  /** Both consents are needed. */
  private static _getConsentingPersons(settings: readonly Settings[]): Set<string> {
    const consenting = settings.filter(row => row.date_online_storage_consent && row.date_evaluation_consent);
    return new Set(consenting.map(row => CalorieCounterEvaluationHelper._getId(row.profile)).filter((person): person is string => Boolean(person)));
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
