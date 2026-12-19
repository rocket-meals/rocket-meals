import { DatabaseTypes } from 'repo-depkit-common';

export interface FoodSearchDateGroup {
	/** YYYY-MM-DD */
	date: string;
	offers: DatabaseTypes.Foodoffers[];
}

/**
 * Pure helpers of the food search (search field behind the magnifier in the food offers).
 */
export class FoodSearchHelper {
	/** Shorter texts would match nearly every food. */
	static readonly MIN_SEARCH_LENGTH = 2;

	static normalizeSearchText(searchText: string | null | undefined): string {
		return (searchText ?? '').trim();
	}

	static isSearchable(searchText: string | null | undefined): boolean {
		return FoodSearchHelper.normalizeSearchText(searchText).length >= FoodSearchHelper.MIN_SEARCH_LENGTH;
	}

	/** The date part of an offer date, whether it comes as `2026-01-05` or with a time. */
	static getDateKey(date: string | null | undefined): string {
		return (date ?? '').slice(0, 10);
	}

	/**
	 * Groups offers by their date and keeps the order in which the dates first appear, so offers
	 * sorted by date (either way) give groups sorted the same way.
	 */
	static groupByDate(offers: DatabaseTypes.Foodoffers[]): FoodSearchDateGroup[] {
		const groups = new Map<string, DatabaseTypes.Foodoffers[]>();
		for (const offer of offers) {
			const key = FoodSearchHelper.getDateKey(offer.date);
			const group = groups.get(key);
			if (group) {
				group.push(offer);
			} else {
				groups.set(key, [offer]);
			}
		}
		return Array.from(groups, ([date, groupOffers]) => ({ date, offers: groupOffers }));
	}

	/**
	 * A food shown without a concrete offer (food search by name) still uses the food card, which
	 * renders an offer. The offer carries the food and its markings, and no id, so its details
	 * open the food itself.
	 */
	static toFoodPreviewOffer(food: DatabaseTypes.Foods): DatabaseTypes.Foodoffers {
		const markings = Array.isArray(food.markings) ? food.markings : [];
		return {
			food,
			markings: markings
				.filter((marking): marking is DatabaseTypes.FoodsMarkings => typeof marking === 'object' && marking !== null)
				.map(marking => ({ markings_id: marking.markings_id })),
			translations: [],
		} as unknown as DatabaseTypes.Foodoffers;
	}
}
