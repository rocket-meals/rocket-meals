import { CALORIE_COUNTER_NUTRIENTS, CalorieCounterNutrient, DateHelper, NumberHelper, UuidHelper } from 'repo-depkit-common';

export { CALORIE_COUNTER_NUTRIENTS };
export type { CalorieCounterNutrient };
export type CalorieCounterNutrients = Partial<Record<CalorieCounterNutrient, number>>;

export type CalorieCounterNutrientSources = Partial<Record<CalorieCounterNutrient, { id?: string; name?: string }>>;

export type CalorieCounterEntry = {
	id: string;
	/** Local day, `YYYY-MM-DD` */
	date: string;
	name: string;
	portions: number;
	/** Values of one portion */
	nutrients: CalorieCounterNutrients;
	/** Set for a food of the canteen, missing for an own entry */
	food_id?: string;
	foodoffer_id?: string;
	/** The canteen that offered the food */
	canteen_id?: string;
	canteen_name?: string;
	/** Where the values come from: the name the user saw, and the id of the attribute for a food of the canteen */
	nutrient_sources?: CalorieCounterNutrientSources;
};

/** Stays on the device unless the user agrees to store it online, see `helper/CalorieCounterSyncHelper.ts`. */
export type CalorieCounterData = {
	entries: CalorieCounterEntry[];
	/** Own energy per day, null for the reference intake */
	dailyEnergyKcal: number | null;
};

/** Set while the user agrees to store the calorie counter online, with what the server has. */
export type CalorieCounterOnline = CalorieCounterData & {
	consentDate: string;
};

export type CalorieCounterState = CalorieCounterData & {
	/** Off until the user turns the calorie counter on and has seen the energy per day */
	isEnabled: boolean;
	online: CalorieCounterOnline | null;
};

/** What to tell about an own energy per day, see `CalorieCounterHelper.getDailyEnergyNotice`. */
export type DailyEnergyNotice = 'low' | 'very_low' | 'high';

export type CalorieCounterExport = {
	format: string;
	version: number;
	daily_energy_kcal: number | null;
	entries: CalorieCounterEntry[];
};

type AttributeValueLike = { number_value?: number | null; food_attribute?: { id?: string | null; external_identifier?: string | null } | string | null } | null | undefined;

export class CalorieCounterHelper {
	/** Reference intakes of an average adult: regulation (EU) No 1169/2011, annex XIII part B. */
	static readonly REFERENCE_INTAKES: Record<CalorieCounterNutrient, number> = {
		calories_kcal: 2000,
		fat_g: 70,
		saturated_fat_g: 20,
		carbohydrate_g: 260,
		sugar_g: 90,
		protein_g: 50,
		salt_g: 6,
	};

	static readonly MIN_DAILY_ENERGY_KCAL = 1000;
	static readonly MAX_DAILY_ENERGY_KCAL = 8000;
	/** Guiding values of the German Nutrition Society (DGE) for less active adults of 25 to 50 years. */
	static readonly GUIDING_ENERGY_KCAL = { women: 1800, men: 2300 };
	/** Diets of 800 to 1,200 kcal belong under medical supervision: German guideline on obesity (PMC4233761). */
	static readonly MEDICAL_SUPERVISION_BELOW_KCAL = 1200;
	/** Rather a typo than a requirement, own estimate. */
	static readonly UNUSUALLY_HIGH_ABOVE_KCAL = 4000;
	static readonly MAX_NUTRIENT_VALUE = 20000;
	static readonly MAX_PORTIONS = 20;
	static readonly PORTION_OPTIONS = [0.5, 1, 1.5, 2];

	static readonly EXPORT_FORMAT = 'rocket-meals-calorie-counter';
	static readonly EXPORT_VERSION = 1;

	static isNutrient(identifier: string | null | undefined): identifier is CalorieCounterNutrient {
		return CALORIE_COUNTER_NUTRIENTS.some(nutrient => nutrient === identifier);
	}

	static isValidDailyEnergy(value: unknown): value is number {
		return CalorieCounterHelper._isNumberBetween(value, CalorieCounterHelper.MIN_DAILY_ENERGY_KCAL, CalorieCounterHelper.MAX_DAILY_ENERGY_KCAL);
	}

	/** Null when there is nothing to say. The reference intake (null) never gets a notice. */
	static getDailyEnergyNotice(dailyEnergyKcal: number | null): DailyEnergyNotice | null {
		if (dailyEnergyKcal === null) {
			return null;
		}
		if (dailyEnergyKcal < CalorieCounterHelper.MEDICAL_SUPERVISION_BELOW_KCAL) {
			return 'very_low';
		}
		if (dailyEnergyKcal < CalorieCounterHelper.GUIDING_ENERGY_KCAL.women) {
			return 'low';
		}
		return dailyEnergyKcal > CalorieCounterHelper.UNUSUALLY_HIGH_ABOVE_KCAL ? 'high' : null;
	}

	/** The own energy per day only counts while the calorie counter is on, null for the reference intake. */
	static getActiveDailyEnergy(state: CalorieCounterState): number | null {
		return state.isEnabled ? state.dailyEnergyKcal : null;
	}

	/** The amount per day. With an own energy the other nutrients change in the same ratio. */
	static getDailyAmount(nutrient: CalorieCounterNutrient, dailyEnergyKcal: number | null | undefined): number {
		const factor = (dailyEnergyKcal ?? CalorieCounterHelper.REFERENCE_INTAKES.calories_kcal) / CalorieCounterHelper.REFERENCE_INTAKES.calories_kcal;
		return CalorieCounterHelper.REFERENCE_INTAKES[nutrient] * factor;
	}

	static getPercent(nutrient: CalorieCounterNutrient, value: number, dailyEnergyKcal: number | null | undefined): number {
		return Math.round((value / CalorieCounterHelper.getDailyAmount(nutrient, dailyEnergyKcal)) * 100);
	}

	/** The nutrients of a food or food offer from its attribute values, values the canteen did not give are missing. */
	static getNutrientsOfAttributes(attributes: readonly AttributeValueLike[] | null | undefined): CalorieCounterNutrients {
		const nutrients: CalorieCounterNutrients = {};
		for (const attribute of attributes ?? []) {
			const foodAttribute = attribute?.food_attribute;
			const identifier = typeof foodAttribute === 'object' ? foodAttribute?.external_identifier : undefined;
			const value = attribute?.number_value;
			if (CalorieCounterHelper.isNutrient(identifier) && typeof value === 'number' && Number.isFinite(value)) {
				nutrients[identifier] = value;
			}
		}
		return nutrients;
	}

	/** The ids of the attributes behind the nutrients, by nutrient. */
	static getAttributeIds(attributes: readonly AttributeValueLike[] | null | undefined): Partial<Record<CalorieCounterNutrient, string>> {
		const ids: Partial<Record<CalorieCounterNutrient, string>> = {};
		for (const attribute of attributes ?? []) {
			const foodAttribute = attribute?.food_attribute;
			if (typeof foodAttribute === 'object' && foodAttribute?.id && CalorieCounterHelper.isNutrient(foodAttribute.external_identifier)) {
				ids[foodAttribute.external_identifier] = foodAttribute.id;
			}
		}
		return ids;
	}

	/** The names the user sees for the nutrients of an entry, with the attribute ids if there are any. */
	static createNutrientSources(nutrients: CalorieCounterNutrients, getName: (nutrient: CalorieCounterNutrient) => string, attributeIds: Partial<Record<CalorieCounterNutrient, string>> = {}): CalorieCounterNutrientSources {
		const used = CALORIE_COUNTER_NUTRIENTS.filter(nutrient => nutrients[nutrient] !== undefined);
		return Object.fromEntries(used.map(nutrient => [nutrient, { ...(attributeIds[nutrient] ? { id: attributeIds[nutrient] } : {}), name: getName(nutrient) }]));
	}

	static getEntriesOfDay(entries: readonly CalorieCounterEntry[], date: string): CalorieCounterEntry[] {
		return entries.filter(entry => entry.date === date);
	}

	static getAmountOfEntry(entry: CalorieCounterEntry, nutrient: CalorieCounterNutrient): number {
		return (entry.nutrients[nutrient] ?? 0) * entry.portions;
	}

	static sum(entries: readonly CalorieCounterEntry[], nutrient: CalorieCounterNutrient): number {
		const total = entries.reduce((sum, entry) => sum + CalorieCounterHelper.getAmountOfEntry(entry, nutrient), 0);
		// Two decimals, so 0.1 + 0.2 does not show up as 0.30000000000000004
		return Math.round(total * 100) / 100;
	}

	/** "1.277 kcal", "35,6 g", "70 g" */
	static formatAmount(nutrient: CalorieCounterNutrient, value: number): string {
		if (nutrient === 'calories_kcal') {
			return NumberHelper.formatNumber(Math.round(value), 'kcal', false, ',', '.', 0);
		}
		const rounded = Math.round(value * 10) / 10;
		return NumberHelper.formatNumber(rounded, 'g', false, ',', '.', Number.isInteger(rounded) ? 0 : 1);
	}

	static getToday(now: Date = new Date()): string {
		return DateHelper.getDirectusDateOnlyString(now);
	}

	/** Noon, so that no time zone or clock change moves the day. */
	static parseDay(date: string): Date {
		return new Date(`${date}T12:00:00`);
	}

	static addDays(date: string, days: number): string {
		return DateHelper.getDirectusDateOnlyString(DateHelper.addDaysAndReturnNewDate(CalorieCounterHelper.parseDay(date), days));
	}

	/** The day a food offer counts for: its own day when it was in the past, today for all others. */
	static getDayForOffer(offerDate: string | null | undefined, now: Date = new Date()): string {
		const today = CalorieCounterHelper.getToday(now);
		const day = offerDate?.slice(0, 10);
		return day && CalorieCounterHelper._isValidDay(day) && day < today ? day : today;
	}

	static createEntry(entry: Omit<CalorieCounterEntry, 'id'>): CalorieCounterEntry {
		return { ...entry, id: UuidHelper.randomUUID() };
	}

	static exportToJson(state: CalorieCounterData): string {
		const content: CalorieCounterExport = {
			format: CalorieCounterHelper.EXPORT_FORMAT,
			version: CalorieCounterHelper.EXPORT_VERSION,
			daily_energy_kcal: state.dailyEnergyKcal,
			entries: state.entries,
		};
		return JSON.stringify(content, null, 2);
	}

	/** For spreadsheets: one line per entry with the amounts eaten, semicolons and decimal commas like a German Excel reads them. */
	static exportToCsv(state: CalorieCounterData): string {
		const sorted = [...state.entries].sort((a, b) => a.date.localeCompare(b.date));
		const rows = sorted.map(entry => [
			entry.date,
			CalorieCounterHelper._toCsvText(entry.name),
			CalorieCounterHelper._toCsvNumber(entry.portions),
			...CALORIE_COUNTER_NUTRIENTS.map(nutrient => (entry.nutrients[nutrient] === undefined ? '' : CalorieCounterHelper._toCsvNumber(CalorieCounterHelper.sum([entry], nutrient)))),
		]);
		const lines = [['date', 'name', 'portions', ...CALORIE_COUNTER_NUTRIENTS], ...rows].map(row => row.join(';'));
		// The byte order mark tells Excel that the file is UTF-8
		return `\uFEFF${lines.join('\r\n')}\r\n`;
	}

	/** Reads an exported file. Null when it is no export of the calorie counter or one of its entries is broken. */
	static parseExport(json: string): CalorieCounterData | null {
		const content = CalorieCounterHelper._parseJson(json);
		if (!content || content.format !== CalorieCounterHelper.EXPORT_FORMAT || content.version !== CalorieCounterHelper.EXPORT_VERSION || !Array.isArray(content.entries)) {
			return null;
		}
		const entries = content.entries.map(entry => CalorieCounterHelper._parseEntry(entry));
		if (entries.includes(null)) {
			return null;
		}
		return {
			entries: entries.filter((entry): entry is CalorieCounterEntry => entry !== null),
			dailyEnergyKcal: CalorieCounterHelper.isValidDailyEnergy(content.daily_energy_kcal) ? content.daily_energy_kcal : null,
		};
	}

	/** Adds the entries that are not there yet, so importing the same file twice changes nothing. Own settings win. */
	static merge(current: CalorieCounterState, imported: CalorieCounterData): CalorieCounterState {
		const knownIds = new Set(current.entries.map(entry => entry.id));
		const newEntries = imported.entries.filter(entry => {
			const isNew = !knownIds.has(entry.id);
			knownIds.add(entry.id);
			return isNew;
		});
		return {
			...current,
			entries: [...current.entries, ...newEntries],
			dailyEnergyKcal: current.dailyEnergyKcal ?? imported.dailyEnergyKcal,
		};
	}

	/** Reads a number a user typed, with comma or point. Null when it is none. */
	static parseNumberInput(text: string): number | null {
		const normalized = text.trim().split(',').join('.');
		if (!/^\d+(\.\d+)?$/.test(normalized)) {
			return null;
		}
		const value = Number.parseFloat(normalized);
		return value <= CalorieCounterHelper.MAX_NUTRIENT_VALUE ? value : null;
	}

	private static _isNumberBetween(value: unknown, min: number, max: number): value is number {
		return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
	}

	private static _isValidDay(date: unknown): date is string {
		if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
			return false;
		}
		const parsed = CalorieCounterHelper.parseDay(date);
		return !Number.isNaN(parsed.getTime()) && DateHelper.getDirectusDateOnlyString(parsed) === date;
	}

	private static _parseJson(json: string): Record<string, unknown> | null {
		try {
			const content: unknown = JSON.parse(json);
			return typeof content === 'object' && content !== null ? (content as Record<string, unknown>) : null;
		} catch {
			return null;
		}
	}

	private static _parseEntry(value: unknown): CalorieCounterEntry | null {
		if (typeof value !== 'object' || value === null) {
			return null;
		}
		const { id, date, name, portions, nutrients, nutrient_sources } = value as Record<string, unknown>;
		const hasValidTexts = typeof id === 'string' && id.length > 0 && typeof name === 'string' && name.length > 0;
		const hasValidPortions = CalorieCounterHelper._isNumberBetween(portions, 0, CalorieCounterHelper.MAX_PORTIONS) && portions > 0;
		if (!hasValidTexts || !hasValidPortions || !CalorieCounterHelper._isValidDay(date) || typeof nutrients !== 'object' || nutrients === null) {
			return null;
		}
		const parsedNutrients: CalorieCounterNutrients = {};
		for (const nutrient of CALORIE_COUNTER_NUTRIENTS) {
			const amount = (nutrients as Record<string, unknown>)[nutrient];
			if (amount === undefined || amount === null) {
				continue;
			}
			if (!CalorieCounterHelper._isNumberBetween(amount, 0, CalorieCounterHelper.MAX_NUTRIENT_VALUE)) {
				return null;
			}
			parsedNutrients[nutrient] = amount;
		}
		return { id, date, name, portions, nutrients: parsedNutrients, ...CalorieCounterHelper._parseOrigin(value as Record<string, unknown>), ...CalorieCounterHelper._parseNutrientSources(nutrient_sources) };
	}

	private static _parseOrigin(value: Record<string, unknown>): Pick<CalorieCounterEntry, 'food_id' | 'foodoffer_id' | 'canteen_id' | 'canteen_name'> {
		const keys = ['food_id', 'foodoffer_id', 'canteen_id', 'canteen_name'] as const;
		return Object.fromEntries(keys.filter(key => typeof value[key] === 'string').map(key => [key, value[key]]));
	}

	private static _parseNutrientSources(value: unknown): Pick<CalorieCounterEntry, 'nutrient_sources'> {
		if (typeof value !== 'object' || value === null) {
			return {};
		}
		const sources: CalorieCounterNutrientSources = {};
		for (const nutrient of CALORIE_COUNTER_NUTRIENTS) {
			const source = (value as Record<string, { id?: unknown; name?: unknown } | null | undefined>)[nutrient];
			if (source) {
				sources[nutrient] = { ...(typeof source.id === 'string' ? { id: source.id } : {}), ...(typeof source.name === 'string' ? { name: source.name } : {}) };
			}
		}
		return { nutrient_sources: sources };
	}

	private static _toCsvNumber(value: number): string {
		return String(value).split('.').join(',');
	}

	private static _toCsvText(text: string): string {
		// A leading = + - @ would be run as a formula by spreadsheets
		const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
		return `"${safeText.split('"').join('""')}"`;
	}
}
