import type { DatabaseTypes } from 'repo-depkit-common';
import { CALORIE_COUNTER_NUTRIENTS, CalorieCounterData, CalorieCounterEntry, CalorieCounterNutrients, CalorieCounterOnline, CalorieCounterState } from '@/helper/CalorieCounterHelper';

export type CalorieCounterServerEntry = Partial<DatabaseTypes.CalorieCounterEntries>;

/** What to send to the server. */
export type CalorieCounterSyncPlan = {
	creates: CalorieCounterEntry[];
	updates: CalorieCounterEntry[];
	deletedIds: string[];
	dailyEnergyKcal: number | null;
};

export type CalorieCounterSyncResult = {
	/** The device when the sync started, to keep what the user changed since */
	start: CalorieCounterData;
	online: CalorieCounterOnline;
};

/**
 * Keeps the calorie counter on the device and on the server the same, pure so it can be tested.
 *
 * `state.online` is what the server had after the last sync. What differs from it was changed on this
 * device and is sent, everything else comes from the server. So nothing has to be recorded when the
 * user changes something, also without network, and a change on this device wins.
 */
export class CalorieCounterSyncHelper {
	private static readonly MAX_TEXT_LENGTH = 255;

	static hasChanges(state: CalorieCounterState): boolean {
		if (!state.online) {
			return false;
		}
		const plan = CalorieCounterSyncHelper.plan(state, state.online);
		return plan.creates.length + plan.updates.length + plan.deletedIds.length > 0 || plan.dailyEnergyKcal !== state.online.dailyEnergyKcal;
	}

	static plan(state: CalorieCounterState, server: CalorieCounterData): CalorieCounterSyncPlan {
		const known = CalorieCounterSyncHelper._byId(state.online?.entries ?? []);
		const local = CalorieCounterSyncHelper._byId(state.entries);
		const remote = CalorieCounterSyncHelper._byId(server.entries);
		const changed = state.entries.filter(entry => !CalorieCounterSyncHelper._isSame(entry, known.get(entry.id)) && !CalorieCounterSyncHelper._isSame(entry, remote.get(entry.id)));
		// A first sync on a device never removes the energy per day the profile has
		const isEnergyChanged = state.online ? state.dailyEnergyKcal !== state.online.dailyEnergyKcal : server.dailyEnergyKcal === null;
		return {
			creates: changed.filter(entry => !remote.has(entry.id)),
			updates: changed.filter(entry => remote.has(entry.id)),
			deletedIds: [...known.keys()].filter(id => !local.has(id) && remote.has(id)),
			dailyEnergyKcal: isEnergyChanged ? state.dailyEnergyKcal : server.dailyEnergyKcal,
		};
	}

	/** What the server has once the plan is carried out. */
	static applyPlan(server: CalorieCounterData, plan: CalorieCounterSyncPlan): CalorieCounterData {
		const updates = CalorieCounterSyncHelper._byId(plan.updates);
		const kept = server.entries.filter(entry => !plan.deletedIds.includes(entry.id));
		return { entries: [...kept.map(entry => updates.get(entry.id) ?? entry), ...plan.creates], dailyEnergyKcal: plan.dailyEnergyKcal };
	}

	/** Takes over what the server has, without losing what the user changed while the sync was running. */
	static applyResult(state: CalorieCounterState, { start, online }: CalorieCounterSyncResult): CalorieCounterState {
		const known = CalorieCounterSyncHelper._byId(start.entries);
		const local = CalorieCounterSyncHelper._byId(state.entries);
		const remote = CalorieCounterSyncHelper._byId(online.entries);
		const kept = state.entries.flatMap(entry => {
			const isChanged = !CalorieCounterSyncHelper._isSame(entry, known.get(entry.id));
			return isChanged ? [entry] : (remote.get(entry.id) ?? []);
		});
		const added = online.entries.filter(entry => !local.has(entry.id) && !known.has(entry.id));
		return {
			// Stored online means the user turned it on before, maybe on another device
			isEnabled: state.online ? state.isEnabled : true,
			entries: [...kept, ...added],
			dailyEnergyKcal: state.dailyEnergyKcal === start.dailyEnergyKcal ? online.dailyEnergyKcal : state.dailyEnergyKcal,
			online,
		};
	}

	static toServerEntry(entry: CalorieCounterEntry, profileId: string): CalorieCounterServerEntry {
		const nutrients = Object.fromEntries(CALORIE_COUNTER_NUTRIENTS.map(nutrient => [nutrient, entry.nutrients[nutrient] ?? null]));
		return {
			entry_id: entry.id,
			profile: profileId,
			// The entry belongs to the consent of the profile, the database deletes it together with it
			settings: profileId,
			date: entry.date,
			name: entry.name.slice(0, CalorieCounterSyncHelper.MAX_TEXT_LENGTH),
			portions: entry.portions,
			food: entry.food_id ?? null,
			canteen: entry.canteen_id ?? null,
			...nutrients,
		};
	}

	/** Null for a row without the values every entry needs. */
	static fromServerEntry(row: CalorieCounterServerEntry): CalorieCounterEntry | null {
		const { entry_id: id, date, name, portions, food, canteen } = row;
		if (!id || !date || !name || !portions) {
			return null;
		}
		const nutrients: CalorieCounterNutrients = {};
		for (const nutrient of CALORIE_COUNTER_NUTRIENTS) {
			const value = row[nutrient];
			if (typeof value === 'number') {
				nutrients[nutrient] = value;
			}
		}
		return { id, date: date.slice(0, 10), name, portions, nutrients, ...(food ? { food_id: food } : {}), ...(canteen ? { canteen_id: canteen } : {}) };
	}

	private static _byId(entries: readonly CalorieCounterEntry[]): Map<string, CalorieCounterEntry> {
		return new Map(entries.map(entry => [entry.id, entry]));
	}

	private static _isSame(a: CalorieCounterEntry, b: CalorieCounterEntry | undefined): boolean {
		return b !== undefined && (a === b || CalorieCounterSyncHelper._toComparable(a) === CalorieCounterSyncHelper._toComparable(b));
	}

	private static _toComparable({ date, name, portions, food_id, canteen_id, nutrients }: CalorieCounterEntry): string {
		return JSON.stringify([date, name, portions, food_id ?? null, canteen_id ?? null, ...CALORIE_COUNTER_NUTRIENTS.map(nutrient => nutrients[nutrient] ?? null)]);
	}
}
