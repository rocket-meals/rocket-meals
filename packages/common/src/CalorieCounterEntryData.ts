/**
 * The content of `calorie_counter_entries.data`: a copy of what the entry was made of. The food offers
 * and foods of a canteen come and go, the copy still says years later what somebody ate.
 *
 * Written by the app, read by the app and by the evaluation in the backend.
 */
export const CALORIE_COUNTER_NUTRIENTS = ['calories_kcal', 'fat_g', 'saturated_fat_g', 'carbohydrate_g', 'sugar_g', 'protein_g', 'salt_g'] as const;
/** Equals `foods_attributes.external_identifier` on the server. */
export type CalorieCounterNutrient = (typeof CALORIE_COUNTER_NUTRIENTS)[number];

export type CalorieCounterEntryValue = {
	/** Id of the `foods_attributes` row, null for something the user typed in */
	id: string | null;
	key: CalorieCounterNutrient;
	/** In the language of the user, null when it is not known any more */
	name: string | null;
	/** For one portion */
	value: number;
};

export type CalorieCounterEntryData = {
	/** The id the entry has in the app, the same on all devices and in the exported file */
	entry_id: string;
	name: string;
	portions: number;
	/** Null for an own entry */
	food: { id: string; name: string } | null;
	foodoffer: { id: string } | null;
	canteen: { id: string; name: string | null } | null;
	values: CalorieCounterEntryValue[];
};
