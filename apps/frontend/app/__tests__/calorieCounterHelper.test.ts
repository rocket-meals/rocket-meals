import { CalorieCounterEntry, CalorieCounterHelper, CalorieCounterState } from '../helper/CalorieCounterHelper';
import calorieCounterReducer from '../redux/reducer/calorieCounterReducer';
import { ADD_CALORIE_COUNTER_ENTRY, CLEAR_CALORIE_COUNTER, IMPORT_CALORIE_COUNTER, REMOVE_CALORIE_COUNTER_ENTRY, SET_CALORIE_COUNTER_ENABLED, UPDATE_CALORIE_COUNTER_ENTRY } from '../redux/Types/types';

const NNBSP = '\u202F';
const tortellini: CalorieCounterEntry = { id: 'a', date: '2026-12-21', name: 'Tortellini "Rosso"; scharf', portions: 1.5, nutrients: { calories_kcal: 701, salt_g: 3.7 }, food_id: 'food-1', foodoffer_id: 'offer-1', canteen_name: 'Mensa', nutrient_sources: { calories_kcal: { id: 'attribute-1', name: 'Energie' } } };
const muesli: CalorieCounterEntry = { id: 'b', date: '2026-12-20', name: '=Müsli', portions: 1, nutrients: { calories_kcal: 350 } };
const state: CalorieCounterState = { isEnabled: true, entries: [tortellini, muesli], dailyEnergyKcal: 2500, online: null };

describe('CalorieCounterHelper', () => {
	it('gives the share of the reference intake', () => {
		expect(CalorieCounterHelper.getPercent('calories_kcal', 701, null)).toBe(35);
		expect(CalorieCounterHelper.getPercent('salt_g', 3.7, null)).toBe(62);
	});

	it('scales all nutrients with the own energy per day', () => {
		expect(CalorieCounterHelper.getDailyAmount('fat_g', 3000)).toBe(105);
		expect(CalorieCounterHelper.getPercent('calories_kcal', 1000, 2500)).toBe(40);
	});

	it.each([
		[null, null],
		[1000, 'very_low'],
		[1199, 'very_low'],
		[1200, 'low'],
		[1799, 'low'],
		[1800, null],
		[4000, null],
		[4001, 'high'],
	])('gives the notice for an own energy of %s kcal', (energy, notice) => {
		expect(CalorieCounterHelper.getDailyEnergyNotice(energy)).toBe(notice);
	});

	it('uses the own energy only while the counter is on', () => {
		expect(CalorieCounterHelper.getActiveDailyEnergy(state)).toBe(2500);
		expect(CalorieCounterHelper.getActiveDailyEnergy({ ...state, isEnabled: false })).toBeNull();
	});

	it('reads the nutrients of the attribute values and skips missing and other ones', () => {
		const attributes = [
			{ number_value: 226, food_attribute: { external_identifier: 'calories_kcal' } },
			{ number_value: null, food_attribute: { external_identifier: 'fat_g' } },
			{ number_value: 0, food_attribute: { external_identifier: 'sugar_g' } },
			{ number_value: 476, food_attribute: { external_identifier: 'co2_g' } },
			{ number_value: 1, food_attribute: 'only-an-id' },
			null,
		];
		expect(CalorieCounterHelper.getNutrientsOfAttributes(attributes)).toEqual({ calories_kcal: 226, sugar_g: 0 });
	});

	it('sums the portions without float noise and formats them', () => {
		const entries = [{ ...muesli, nutrients: { fat_g: 0.1 } }, { ...muesli, nutrients: { fat_g: 0.2 } }];
		expect(CalorieCounterHelper.sum(entries, 'fat_g')).toBe(0.3);
		expect(CalorieCounterHelper.sum([tortellini], 'calories_kcal')).toBe(1051.5);
		expect(CalorieCounterHelper.formatAmount('calories_kcal', 1277)).toBe(`1.277${NNBSP}kcal`);
		expect(CalorieCounterHelper.formatAmount('fat_g', 35.6)).toBe(`35,6${NNBSP}g`);
		expect(CalorieCounterHelper.formatAmount('fat_g', 70)).toBe(`70${NNBSP}g`);
		expect(CalorieCounterHelper.formatAmount('fat_g', 0)).toBe(`0${NNBSP}g`);
	});

	it('counts an offer for its own day in the past, for today otherwise', () => {
		const now = new Date(2026, 11, 21, 0, 30);
		expect(CalorieCounterHelper.getDayForOffer('2026-12-18', now)).toBe('2026-12-18');
		expect(CalorieCounterHelper.getDayForOffer('2026-12-22', now)).toBe('2026-12-21');
		expect(CalorieCounterHelper.getDayForOffer(null, now)).toBe('2026-12-21');
	});

	it('moves the day over month and clock changes', () => {
		expect(CalorieCounterHelper.addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(CalorieCounterHelper.addDays('2026-03-29', 1)).toBe('2026-03-30');
		expect(CalorieCounterHelper.addDays('2026-10-25', -1)).toBe('2026-10-24');
	});

	it('imports what it exported', () => {
		expect(CalorieCounterHelper.parseExport(CalorieCounterHelper.exportToJson(state))).toEqual({ entries: state.entries, dailyEnergyKcal: state.dailyEnergyKcal });
	});

	it.each([
		['no json', 'abc'],
		['another file', '{"entries":[]}'],
		['a newer version', JSON.stringify({ format: CalorieCounterHelper.EXPORT_FORMAT, version: 2, entries: [] })],
		['an impossible day', CalorieCounterHelper.exportToJson({ ...state, entries: [{ ...muesli, date: '2026-02-31' }] })],
		['a negative amount', CalorieCounterHelper.exportToJson({ ...state, entries: [{ ...muesli, nutrients: { calories_kcal: -5 } }] })],
		['no portions', CalorieCounterHelper.exportToJson({ ...state, entries: [{ ...muesli, portions: 0 }] })],
	])('rejects %s', (_name, json) => {
		expect(CalorieCounterHelper.parseExport(json)).toBeNull();
	});

	it('writes a csv sorted by day, with escaped texts', () => {
		const lines = CalorieCounterHelper.exportToCsv(state).split('\r\n');
		expect(lines[0]).toBe('\uFEFFdate;name;portions;calories_kcal;fat_g;saturated_fat_g;carbohydrate_g;sugar_g;protein_g;salt_g');
		expect(lines[1]).toBe(`2026-12-20;"'=Müsli";1;350;;;;;;`);
		expect(lines[2]).toBe('2026-12-21;"Tortellini ""Rosso""; scharf";1,5;1051,5;;;;;;5,55');
	});

	it('reads typed numbers with comma and point', () => {
		expect(CalorieCounterHelper.parseNumberInput(' 12,5 ')).toBe(12.5);
		expect(CalorieCounterHelper.parseNumberInput('12.5')).toBe(12.5);
		for (const text of ['', '-1', '1,2,3', 'abc', '99999']) {
			expect(CalorieCounterHelper.parseNumberInput(text)).toBeNull();
		}
	});
});

describe('calorieCounterReducer', () => {
	const run = (current: CalorieCounterState | undefined, type: string, payload?: unknown) => calorieCounterReducer(current, { type, payload });

	it('adds, changes, removes and clears entries', () => {
		const added = run(undefined, ADD_CALORIE_COUNTER_ENTRY, muesli);
		expect(added.entries).toEqual([muesli]);
		expect(run(added, UPDATE_CALORIE_COUNTER_ENTRY, { id: 'b', portions: 2 }).entries[0]).toEqual({ ...muesli, portions: 2 });
		expect(run(added, REMOVE_CALORIE_COUNTER_ENTRY, 'b').entries).toEqual([]);
		expect(run(state, CLEAR_CALORIE_COUNTER)).toEqual({ isEnabled: false, entries: [], dailyEnergyKcal: null, online: null });
	});

	it('starts turned off and keeps the entries when turned off again', () => {
		const initial = run(undefined, 'unknown');
		expect(initial.isEnabled).toBe(false);
		expect(run(initial, SET_CALORIE_COUNTER_ENABLED, true).isEnabled).toBe(true);
		expect(run(state, SET_CALORIE_COUNTER_ENABLED, false)).toEqual({ ...state, isEnabled: false });
	});

	it('imports each entry once and keeps the own energy per day', () => {
		const once = run({ isEnabled: true, entries: [muesli], dailyEnergyKcal: 1800, online: null }, IMPORT_CALORIE_COUNTER, state);
		expect(once.entries.map(entry => entry.id)).toEqual(['b', 'a']);
		expect(once.dailyEnergyKcal).toBe(1800);
		expect(run(once, IMPORT_CALORIE_COUNTER, state)).toEqual(once);
	});
});
