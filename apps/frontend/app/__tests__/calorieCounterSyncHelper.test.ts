import { CalorieCounterData, CalorieCounterEntry, CalorieCounterState } from '../helper/CalorieCounterHelper';
import { CalorieCounterSyncHelper } from '../helper/CalorieCounterSyncHelper';
import calorieCounterReducer from '../redux/reducer/calorieCounterReducer';
import { SET_CALORIE_COUNTER_OFFLINE, SET_CALORIE_COUNTER_SYNCED } from '../redux/Types/types';

const entry = (id: string, portions = 1): CalorieCounterEntry => ({ id, date: '2026-12-21', name: id, portions, nutrients: { calories_kcal: 500, salt_g: 1.2 } });
const CONSENT = { consentDate: '2026-12-20T10:00:00.000Z' };
const state = (entries: CalorieCounterEntry[], known: CalorieCounterEntry[] | null, dailyEnergyKcal: number | null = null, knownEnergy: number | null = null): CalorieCounterState => ({
	isEnabled: true,
	entries,
	dailyEnergyKcal,
	online: known && { ...CONSENT, entries: known, dailyEnergyKcal: knownEnergy },
});
const server = (entries: CalorieCounterEntry[], dailyEnergyKcal: number | null = null): CalorieCounterData => ({ entries, dailyEnergyKcal });

/** A whole sync, `during` is what the user has changed when it ends. */
const sync = (start: CalorieCounterState, remote: CalorieCounterData, during: CalorieCounterState = start) => {
	const after = CalorieCounterSyncHelper.applyPlan(remote, CalorieCounterSyncHelper.plan(start, remote));
	return { after, next: calorieCounterReducer(during, { type: SET_CALORIE_COUNTER_SYNCED, payload: { start, online: { ...CONSENT, ...after } } }) };
};
const ids = (entries: CalorieCounterEntry[]) => entries.map(({ id }) => id).sort();

describe('CalorieCounterSyncHelper', () => {
	it('joins the device and the server on the first sync', () => {
		const { after, next } = sync({ ...state([entry('a')], null), isEnabled: false }, server([entry('b')], 2500));
		expect(ids(after.entries)).toEqual(['a', 'b']);
		expect(ids(next.entries)).toEqual(['a', 'b']);
		expect(next).toMatchObject({ isEnabled: true, dailyEnergyKcal: 2500 });
		expect(CalorieCounterSyncHelper.hasChanges(next)).toBe(false);
	});

	it('sends what was added, changed and deleted on this device', () => {
		const plan = CalorieCounterSyncHelper.plan(state([entry('a', 2), entry('new')], [entry('a'), entry('gone')], 2200), server([entry('a'), entry('gone')]));
		expect(plan).toEqual({ creates: [entry('new')], updates: [entry('a', 2)], deletedIds: ['gone'], dailyEnergyKcal: 2200 });
	});

	it('takes over what another device added, changed and deleted', () => {
		const { after, next } = sync(state([entry('a'), entry('gone')], [entry('a'), entry('gone')]), server([entry('a', 2), entry('new')], 1900));
		expect(next.entries).toEqual([entry('a', 2), entry('new')]);
		expect(next.dailyEnergyKcal).toBe(1900);
		expect(after).toEqual(server([entry('a', 2), entry('new')], 1900));
	});

	it('keeps what the user changes while the sync is running', () => {
		const start = state([entry('a'), entry('b')], []);
		const { next } = sync(start, server([]), { ...start, entries: [entry('a', 2), entry('late')], dailyEnergyKcal: 2100 });
		expect(next.entries).toEqual([entry('a', 2), entry('late')]);
		expect(next.dailyEnergyKcal).toBe(2100);
		// The next sync sends it
		expect(CalorieCounterSyncHelper.plan(next, next.online!)).toEqual({ creates: [entry('late')], updates: [entry('a', 2)], deletedIds: ['b'], dailyEnergyKcal: 2100 });
	});

	it('changes nothing without being stored online and keeps the entries when it is turned off', () => {
		expect(CalorieCounterSyncHelper.hasChanges(state([entry('a')], null))).toBe(false);
		expect(calorieCounterReducer(state([entry('a')], [entry('a')]), { type: SET_CALORIE_COUNTER_OFFLINE })).toEqual(state([entry('a')], null));
	});

	it('gets the same entry back from the server', () => {
		const food: CalorieCounterEntry = {
			...entry('a', 1.5),
			food_id: 'food-1',
			foodoffer_id: 'offer-1',
			canteen_id: 'canteen-1',
			canteen_name: 'Mensa',
			nutrient_sources: { calories_kcal: { id: 'attribute-1', name: 'Energie' }, salt_g: { name: 'Salz' } },
		};
		const data = CalorieCounterSyncHelper.toServerData(food);
		expect(data).toEqual({
			entry_id: 'a',
			name: 'a',
			portions: 1.5,
			food: { id: 'food-1', name: 'a' },
			foodoffer: { id: 'offer-1' },
			canteen: { id: 'canteen-1', name: 'Mensa' },
			values: [
				{ id: 'attribute-1', key: 'calories_kcal', name: 'Energie', value: 500 },
				{ id: null, key: 'salt_g', name: 'Salz', value: 1.2 },
			],
		});
		expect(CalorieCounterSyncHelper.fromServerEntry({ date: food.date, data })).toEqual(food);
		expect(CalorieCounterSyncHelper.fromServerEntry({ date: null, data })).toBeNull();
		expect(CalorieCounterSyncHelper.fromServerEntry({ date: food.date, data: { name: 'a' } })).toBeNull();
	});
});
