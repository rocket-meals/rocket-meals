import type { CalorieCounterEntryData, DatabaseTypes } from 'repo-depkit-common';
import { CALORIE_COUNTER_NUTRIENTS, CalorieCounterData, CalorieCounterEntry, CalorieCounterHelper, CalorieCounterNutrients, CalorieCounterNutrientSources, CalorieCounterOnline, CalorieCounterState } from '@/helper/CalorieCounterHelper';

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

	/** The copy of the entry that is stored on the server. */
	static toServerData(entry: CalorieCounterEntry): CalorieCounterEntryData {
		return {
			entry_id: entry.id,
			name: entry.name,
			portions: entry.portions,
			food: entry.food_id ? { id: entry.food_id, name: entry.name } : null,
			foodoffer: entry.foodoffer_id ? { id: entry.foodoffer_id } : null,
			canteen: entry.canteen_id ? { id: entry.canteen_id, name: entry.canteen_name ?? null } : null,
			values: CALORIE_COUNTER_NUTRIENTS.flatMap(key => {
				const value = entry.nutrients[key];
				const source = entry.nutrient_sources?.[key];
				return value === undefined ? [] : [{ id: source?.id ?? null, key, name: source?.name ?? null, value }];
			}),
		};
	}

	/** Null for a row that the app did not write like this. */
	static fromServerEntry(row: CalorieCounterServerEntry): CalorieCounterEntry | null {
		const data = row.data as Partial<CalorieCounterEntryData> | null | undefined;
		if (!row.date || !data?.entry_id || !data.name || !data.portions || !Array.isArray(data.values)) {
			return null;
		}
		const nutrients: CalorieCounterNutrients = {};
		const sources: CalorieCounterNutrientSources = {};
		for (const { id, key, name, value } of data.values) {
			if (CalorieCounterHelper.isNutrient(key) && typeof value === 'number') {
				nutrients[key] = value;
				sources[key] = { ...(id ? { id } : {}), ...(name ? { name } : {}) };
			}
		}
		return {
			id: data.entry_id,
			date: row.date.slice(0, 10),
			name: data.name,
			portions: data.portions,
			nutrients,
			nutrient_sources: sources,
			...(data.food ? { food_id: data.food.id } : {}),
			...(data.foodoffer ? { foodoffer_id: data.foodoffer.id } : {}),
			...(data.canteen ? { canteen_id: data.canteen.id } : {}),
			...(data.canteen?.name ? { canteen_name: data.canteen.name } : {}),
		};
	}

	private static _byId(entries: readonly CalorieCounterEntry[]): Map<string, CalorieCounterEntry> {
		return new Map(entries.map(entry => [entry.id, entry]));
	}

	private static _isSame(a: CalorieCounterEntry, b: CalorieCounterEntry | undefined): boolean {
		return b !== undefined && (a === b || CalorieCounterSyncHelper._toComparable(a) === CalorieCounterSyncHelper._toComparable(b));
	}

	private static _toComparable(entry: CalorieCounterEntry): string {
		return JSON.stringify([entry.date, CalorieCounterSyncHelper.toServerData(entry)]);
	}
}
