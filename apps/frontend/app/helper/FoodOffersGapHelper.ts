import { addDays, differenceInCalendarDays, format, parse } from 'date-fns';
import type { FoodOffersDay } from '@/helper/FoodOffersCacheHelper';

const DATE_FORMAT = 'yyyy-MM-dd';

/** From this many days without offers in a row, the list skips them. Shorter runs (weekends, holidays) stay visible. */
export const MIN_SKIPPED_DAYS_WITHOUT_OFFERS = 5;

const parseDay = (date: string): Date => parse(date, DATE_FORMAT, new Date());

export const getFollowingDate = (date: string): string => format(addDays(parseDay(date), 1), DATE_FORMAT);

/** True when the entry stands for a skipped run of days without offers instead of a single day. */
export const isSkippedRun = (entry: FoodOffersDay): boolean => entry.nextOffersDate !== undefined;

/** Date the list continues with after this entry, `null` when no more offers are known. */
export const getDateAfterEntry = (entry: FoodOffersDay): string | null => (entry.nextOffersDate === undefined ? getFollowingDate(entry.date) : entry.nextOffersDate);

/** True when both lists show the same days and skip the same ones (offers are compared by their hash elsewhere). */
export const hasSameDays = (a: FoodOffersDay[], b: FoodOffersDay[]): boolean => a.length === b.length && a.every((entry, index) => entry.date === b[index]?.date && entry.nextOffersDate === b[index]?.nextOffersDate);

export interface FoodOffersEntryLoaders {
	loadDay: (date: string) => Promise<FoodOffersDay>;
	/** First date after the given one with offers, `null` when there is none. */
	findNextOffersDate: (afterDate: string) => Promise<string | null>;
}

/**
 * Loads the list entry that begins at `date`: the day itself, or a skipped run when at least
 * MIN_SKIPPED_DAYS_WITHOUT_OFFERS days in a row have no offers (or no upcoming offers exist at all).
 */
export async function loadFoodOffersEntry(date: string, { loadDay, findNextOffersDate }: FoodOffersEntryLoaders): Promise<FoodOffersDay> {
	const day = await loadDay(date);
	if (day.offers.length > 0) return day;
	try {
		const nextOffersDate = await findNextOffersDate(date);
		const isLongRun = nextOffersDate === null || differenceInCalendarDays(parseDay(nextOffersDate), parseDay(date)) >= MIN_SKIPPED_DAYS_WITHOUT_OFFERS;
		return isLongRun ? { ...day, nextOffersDate } : day;
	} catch (e) {
		// Without the next date the day simply shows as a day without offers, as before
		console.error('Error finding the next date with food offers', e);
		return day;
	}
}

/**
 * Loads list entries one after another, beginning at `startDate`, until there are `minEntries` of
 * them and the list reaches `untilDate`, or until no more offers are known.
 */
export async function loadFoodOffersEntries(startDate: string, minEntries: number, untilDate: string, loaders: FoodOffersEntryLoaders): Promise<FoodOffersDay[]> {
	const entries: FoodOffersDay[] = [];
	const state: { nextDate: string | null } = { nextDate: startDate };
	while (state.nextDate !== null && (entries.length < minEntries || state.nextDate <= untilDate)) {
		const entry = await loadFoodOffersEntry(state.nextDate, loaders); // NOSONAR S9382 - sequential on purpose: keeps the load light and stops at the first network error
		entries.push(entry);
		state.nextDate = getDateAfterEntry(entry);
	}
	return entries;
}
