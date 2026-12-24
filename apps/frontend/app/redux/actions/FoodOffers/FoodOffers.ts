import axios from '@/interceptor';
import { DatabaseTypes, DirectusItemStatus } from 'repo-depkit-common';

const TIMEOUT_MS = 15000;
const MAX_RETRIES = 3;

/** Error of a food offer request that keeps the HTTP status of the failed response. */
export class FoodOffersRequestError extends Error {
	readonly status?: number;

	constructor(message: string, status?: number) {
		super(message);
		this.name = 'FoodOffersRequestError';
		this.status = status;
	}
}

/**
 * True when the requested food offer does not exist (anymore). Directus answers 403
 * instead of 404 for an item that is missing, so it does not reveal which ids exist.
 * This happens when the food import replaced the offer by a new one with a new id.
 */
export const isFoodOfferNotFoundError = (error: unknown): boolean => {
	// Reads the field instead of `instanceof`: transpiled subclasses of Error do not always keep their prototype
	const status = (error as FoodOffersRequestError | null | undefined)?.status;
	return status === 403 || status === 404;
};

const fetchWithRetry = async (url: string, config: any) => {
	let lastError;
	for (let i = 0; i < MAX_RETRIES; i++) {
		try {
			return await axios.get(url, { ...config, timeout: TIMEOUT_MS });
		} catch (error: any) {
			lastError = error;
			const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
			const isNetworkError = !error.response;
			const isServerError = error.response?.status >= 500;

			if (i < MAX_RETRIES - 1 && (isTimeout || isNetworkError || isServerError)) {
				const delay = 1000 * Math.pow(2, i);
				await new Promise((resolve) => setTimeout(resolve, delay));
				continue;
			}
			break;
		}
	}
	throw lastError;
};

/**
 * Builds the Directus `deep` parameter that limits the foodoffer's own translations
 * to the selected language. Matched on the base language ('de' of 'de-DE'): the app stores
 * 'de-DE', but a customer may keep the rows as 'de-AT', and the rows must still be found.
 */
const buildFoodofferTranslationsDeepFilter = (languageCode?: string) => {
	if (!languageCode) return undefined;
	return {
		translations: {
			_filter: {
				languages_code: {
					_starts_with: languageCode.split('-')[0],
				},
			},
		},
	};
};

/**
 * Filters out foodoffers where the associated food has status 'archived'.
 * This ensures that even if archived-food foodoffers exist on the server,
 * they are not displayed in the frontend.
 */
const filterNonArchivedFoodOffers = (foodoffers: DatabaseTypes.Foodoffers[]): DatabaseTypes.Foodoffers[] => {
	return foodoffers.filter(
		(foodoffer) => (foodoffer.food as DatabaseTypes.Foods | null | undefined)?.status !== DirectusItemStatus.ARCHIVED
	);
};

/**
 * Applies the archived-food filter to a Directus list response object.
 * Returns the response unchanged if it does not contain a `data` array.
 */
const applyArchivedFoodFilter = (responseData: { data?: DatabaseTypes.Foodoffers[] } | null): typeof responseData => {
	if (responseData && Array.isArray(responseData.data)) {
		return { ...responseData, data: filterNonArchivedFoodOffers(responseData.data) };
	}
	return responseData;
};

export const fetchFoodOffers = async () => {
	try {
		const response = await fetchWithRetry('/items/foodoffers', {
			params: {
				fields: '*.*',
				limit: -1,
			},
		});
		return response.data;
	} catch (error) {
		console.error('fetchFoodOffers error:', error);
		throw new Error('Error fetching Food Offers');
	}
};

export const fetchFoodOffersByCanteen = async (canteenId: string, selected: string, languageCode?: string) => {
	try {
		// Date format should be YYYY-MM-DD
		const paramDateStart = new Date(selected).toISOString().split('T')[0];
		const paramDateEnd = new Date(selected).toISOString().split('T')[0];

		const response = await fetchWithRetry('/items/foodoffers', {
			params: {
				fields: '*, translations.*, markings.*,food.*,food.translations.*, attribute_values.*, attribute_values.food_attribute.*,attribute_values.food_attribute.group.*, attribute_values.food_attribute.translations.*, foods_attributes_values.*', // Fetch all fields, including related ones
				deep: buildFoodofferTranslationsDeepFilter(languageCode),
				limit: -1, // Remove limit to fetch all results
				filter: {
					_and: [
						{
							canteen: {
								_eq: canteenId, // Filter where "canteen" equals the provided ID
							},
						},
						{
							_or: [
								{
									_and: [
										{
											date: {
												_gte: paramDateStart,
											},
										},
										{
											date: {
												_lte: paramDateEnd,
											},
										},
									],
								},
								{
									date: {
										_null: true, // Include entries with null dates
									},
								},
							],
						},
					],
				},
			},
		});
		return applyArchivedFoodFilter(response.data);
	} catch (error) {
		console.error('fetchFoodOffersByCanteen error:', error);
		throw new Error('Error fetching Food Offers');
	}
};

const fetchClosestFoodOffersDateByCanteen = async (canteenId: string, dateFilter: { _gt: string } | { _lt: string }, sort: 'date' | '-date'): Promise<string | null> => {
	const response = await fetchWithRetry('/items/foodoffers', {
		params: {
			fields: 'date',
			limit: 1,
			sort,
			filter: {
				_and: [
					{ canteen: { _eq: canteenId } },
					{ date: dateFilter },
					// Offers of archived foods are not displayed, see filterNonArchivedFoodOffers
					{ _or: [{ food: { status: { _neq: DirectusItemStatus.ARCHIVED } } }, { food: { status: { _null: true } } }] },
				],
			},
		},
	});
	const date: string | null | undefined = response.data?.data?.[0]?.date;
	return date ? date.slice(0, 'yyyy-MM-dd'.length) : null;
};

/** First date (`yyyy-MM-dd`) after the given one on which the canteen has offers, `null` when there is none. */
export const fetchNextFoodOffersDateByCanteen = (canteenId: string, afterDate: string): Promise<string | null> => fetchClosestFoodOffersDateByCanteen(canteenId, { _gt: afterDate }, 'date');

/** Last date (`yyyy-MM-dd`) before the given one on which the canteen had offers, `null` when there is none. */
export const fetchPreviousFoodOffersDateByCanteen = (canteenId: string, beforeDate: string): Promise<string | null> => fetchClosestFoodOffersDateByCanteen(canteenId, { _lt: beforeDate }, '-date');

export const fetchFoodsByCanteen = async (canteenId: string, selected?: string, languageCode?: string) => {
	try {
		// Initialize date filter variables only if `selected` is provided
		const paramDateStart = selected ? new Date(selected).toISOString().split('T')[0] : null;
		const paramDateEnd = selected ? new Date(selected).toISOString().split('T')[0] : null;

		// Construct the base filter
		const baseFilter: any[] = [
			{
				canteen: {
					_eq: canteenId, // Filter where "canteen" equals the provided ID
				},
			},
		];

		// Conditionally add date-related filters only if `selected` is provided
		if (paramDateStart && paramDateEnd) {
			baseFilter.unshift({
				_or: [
					{
						_and: [
							{
								date: {
									_gte: paramDateStart,
								},
							},
							{
								date: {
									_lte: paramDateEnd,
								},
							},
						],
					},
					{
						date: {
							_null: true, // Include entries with null dates
						},
					},
				],
			});
		}

		const response = await fetchWithRetry('/items/foodoffers', {
			params: {
				fields: '*,translations.*,food.*,!food.feedbacks,food.translations.*,markings.*, attribute_values.*, attribute_values.food_attribute.*,attribute_values.food_attribute.group.*, attribute_values.food_attribute.translations.*, foods_attributes_values.*', // Exclude food.feedbacks field as per the API call
				deep: buildFoodofferTranslationsDeepFilter(languageCode),
				limit: -1, // Fetch all results
				filter: { _and: baseFilter },
			},
		});

		return applyArchivedFoodFilter(response.data);
	} catch (error) {
		throw new Error(`Error fetching Food Offers: ${(error as Error).message}`);
	}
};

export const fetchFoodOffersDetailsById = async (id: string, languageCode?: string) => {
	try {
		const response = await fetchWithRetry(`/items/foodoffers/${id}`, {
			params: {
				fields: '*, translations.*, markings.*,food.*,food.feedbacks.*,food.translations.*,food.food_category.*,food.food_category.translations.*,foodoffer_category.*,foodoffer_category.translations.*,attribute_values.*, attribute_values.food_attribute.*, attribute_values.food_attribute.translations.*, foods_attributes_values.*',
				limit: -1,
				deep: {
					...buildFoodofferTranslationsDeepFilter(languageCode),
					food: {
						feedbacks: {
							_filter: {
								comment: { _nnull: true },
							},
							_sort: '-date_updated',
						},
					},
				},
			},
		});
		return response.data;
	} catch (error) {
		throw new FoodOffersRequestError(`Error fetching Food Offers: ${(error as Error).message}`, (error as any)?.response?.status);
	}
};

export const fetchFoodofferComponentsById = async (id: string) => {
	try {
		const response = await fetchWithRetry(`/items/foodoffers/${id}`, {
			params: {
				fields: 'foodoffer_components.component_foodoffers_id.*,foodoffer_components.component_foodoffers_id.markings.*',
				limit: -1,
			},
		});
		return response.data;
	} catch (error) {
		throw new Error(`Error fetching Foodoffer Components: ${(error as Error).message}`);
	}
};

export const fetchNextFoodOfferByFoodAndCanteen = async (foodId: string, canteenId: string) => {
	try {
		const today = new Date().toISOString().split('T')[0];
		const response = await fetchWithRetry('/items/foodoffers', {
			params: {
				fields: 'id,date,food,canteen',
				limit: 1,
				sort: 'date',
				filter: {
					_and: [
						{ food: { _eq: foodId } },
						{ canteen: { _eq: canteenId } },
						{ date: { _nnull: true } },
						{ date: { _gte: today } },
					],
				},
			},
		});
		const items = response?.data?.data;
		return Array.isArray(items) && items.length > 0 ? items[0] : null;
	} catch (error) {
		throw new Error(`Error fetching next food offer: ${(error as Error).message}`);
	}
};

export const fetchLastFoodOfferByFoodAndCanteen = async (foodId: string, canteenId: string) => {
	try {
		const response = await fetchWithRetry('/items/foodoffers', {
			params: {
				fields: 'id,date,food,canteen',
				limit: 1,
				sort: '-date',
				filter: {
					_and: [
						{ food: { _eq: foodId } },
						{ canteen: { _eq: canteenId } },
						{ date: { _nnull: true } },
					],
				},
			},
		});
		const items = response?.data?.data;
		return Array.isArray(items) && items.length > 0 ? items[0] : null;
	} catch (error) {
		throw new Error(`Error fetching last food offer: ${(error as Error).message}`);
	}
};

export const fetchFoodDetailsById = async (id: string) => {
	try {
		const response = await fetchWithRetry(`/items/foods/${id}`, {
			params: {
				fields: '*, markings.*,feedbacks.*,food.*,translations.*',
				limit: -1,
				deep: {
					feedbacks: {
						_filter: {
							comment: { _nnull: true },
						},
						_sort: '-date_updated',
					},
				},
			},
		});
		return response.data;
	} catch (error) {
		throw new Error(`Error fetching Food Offers: ${(error as Error).message}`);
	}
};

// Fetch foods feedbacks, labels, and entries with specific filters, aggregation, and grouping
export const fetchFoodsFeedbacksLabelsEntries = async (foodId: string, labelId: string) => {
	try {
		const response = await fetchWithRetry('/items/foods_feedbacks_labels_entries', {
			params: {
				filter: {
					_and: [
						{
							like: { _nnull: true }, // Ensure "like" is not null
						},
						{
							food: { _eq: foodId }, // Filter where "food" equals the provided ID
						},
						{
							label: { _eq: labelId }, // Filter where "label" equals the provided ID
						},
					],
				},
				aggregate: {
					count: '*', // Count all matching entries
				},
				groupBy: 'like', // Group results by "like"
			},
		});

		return response.data;
	} catch (error) {
		throw new Error(`Error fetching Foods Feedbacks Labels Entries: ${(error as Error).message}`);
	}
};

export const fetchBuildings = async () => {
	try {
		const response = await fetchWithRetry('/items/buildings?fields=*&limit=-1', {});
		return response.data;
	} catch (error) {
		throw new Error(`Error Fetching Buildings: ${(error as Error).message}`);
	}
};

/** Fields a food card of the food search needs: name, image, markings and prices. */
const FOOD_SEARCH_OFFER_FIELDS = '*, translations.*, markings.*, food.*, food.translations.*';

/**
 * How the search text is matched against a name: `starts_with` finds it at the start of a word
 * ("Eis" finds "Eis mit Sahne" and "Schoko-Eis", not "Reis"), `contains` anywhere.
 */
export type FoodSearchMatchMode = 'starts_with' | 'contains';

/** Characters that start a new word in a food name. */
const FOOD_NAME_WORD_SEPARATORS = [' ', '-', '(', '/'];

type TextCondition = { _icontains: string } | { _istarts_with: string };

/**
 * Directus filter on one text field for the given match mode. `wrap` puts the condition at the
 * field (also through a relation), so the `_or` stays on the top level, where Directus surely
 * supports it, even for one-to-many relations like translations.
 */
export const buildTextMatchFilter = (wrap: (condition: TextCondition) => object, searchText: string, matchMode: FoodSearchMatchMode) => {
	if (matchMode === 'contains') {
		return wrap({ _icontains: searchText });
	}
	return {
		_or: [wrap({ _istarts_with: searchText }), ...FOOD_NAME_WORD_SEPARATORS.map(separator => wrap({ _icontains: `${separator}${searchText}` }))],
	};
};

/** Matches a food by its name in any language or by its alias. */
const buildFoodNameFilter = (searchText: string, matchMode: FoodSearchMatchMode) => ({
	_or: [
		buildTextMatchFilter(condition => ({ alias: condition }), searchText, matchMode),
		buildTextMatchFilter(condition => ({ translations: { name: condition } }), searchText, matchMode),
	],
});

export type FoodSearchDirection = 'past' | 'upcoming';

export interface SearchFoodOffersOptions {
	searchText: string;
	canteenIds: string[];
	/** `upcoming`: from `today` on, soonest first. `past`: before `today`, latest first. */
	direction: FoodSearchDirection;
	/** YYYY-MM-DD */
	today: string;
	limit: number;
	offset?: number;
	languageCode?: string;
	matchMode: FoodSearchMatchMode;
}

/**
 * Food offers whose food or own name contains the search text, in the given canteens. Loaded in
 * two directions from today, so the search can start at the next date and scroll both ways.
 */
export const searchFoodOffers = async ({ searchText, canteenIds, direction, today, limit, offset = 0, languageCode, matchMode }: SearchFoodOffersOptions): Promise<DatabaseTypes.Foodoffers[]> => {
	const isUpcoming = direction === 'upcoming';
	const response = await fetchWithRetry('/items/foodoffers', {
		params: {
			fields: FOOD_SEARCH_OFFER_FIELDS,
			deep: buildFoodofferTranslationsDeepFilter(languageCode),
			limit,
			offset,
			sort: isUpcoming ? 'date' : '-date',
			filter: {
				_and: [
					{ canteen: { _in: canteenIds } },
					{ date: { _nnull: true } },
					{ date: isUpcoming ? { _gte: today } : { _lt: today } },
					{
						_or: [
							{ food: buildFoodNameFilter(searchText, matchMode) },
							buildTextMatchFilter(condition => ({ translations: { name: condition } }), searchText, matchMode),
						],
					},
				],
			},
		},
	});
	return filterNonArchivedFoodOffers(response?.data?.data || []);
};

/** Foods whose name contains the search text, whether or not they are offered soon. */
export const searchFoods = async (searchText: string, limit: number, matchMode: FoodSearchMatchMode): Promise<DatabaseTypes.Foods[]> => {
	const response = await fetchWithRetry('/items/foods', {
		params: {
			fields: '*, translations.*, markings.*',
			limit,
			sort: 'alias',
			filter: {
				_and: [{ status: { _neq: DirectusItemStatus.ARCHIVED } }, buildFoodNameFilter(searchText, matchMode)],
			},
		},
	});
	return response?.data?.data || [];
};
