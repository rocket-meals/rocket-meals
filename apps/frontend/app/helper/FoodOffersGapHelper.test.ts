import { getDateAfterEntry, hasSameDays, isSkippedRun, loadFoodOffersEntries } from './FoodOffersGapHelper';

const createLoaders = (datesWithOffers: string[]) => ({
	loadDay: jest.fn(async (date: string) => ({ date, offers: datesWithOffers.includes(date) ? [{ id: date } as any] : [] })),
	findNextOffersDate: jest.fn(async (afterDate: string) => datesWithOffers.find(date => date > afterDate) ?? null),
	findPreviousOffersDate: jest.fn(async (beforeDate: string) => [...datesWithOffers].reverse().find(date => date < beforeDate) ?? null),
});

describe('FoodOffersGapHelper', () => {
	it('skips five days without offers and continues with the next day with offers', async () => {
		const loaders = createLoaders(['2027-01-04', '2027-01-05']);
		const entries = await loadFoodOffersEntries('2026-12-30', 3, '2026-12-30', loaders);
		expect(entries.map(entry => entry.date)).toEqual(['2026-12-30', '2027-01-04', '2027-01-05']);
		expect(entries[0].nextOffersDate).toBe('2027-01-04');
		expect(loaders.loadDay).toHaveBeenCalledTimes(3);
	});

	it('keeps four days without offers visible', async () => {
		const entries = await loadFoodOffersEntries('2026-12-31', 5, '2026-12-31', createLoaders(['2027-01-04']));
		expect(entries.map(entry => entry.date)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04']);
		expect(entries.some(isSkippedRun)).toBe(false);
	});

	it('skips the last days of a long run that began before the list', async () => {
		const entries = await loadFoodOffersEntries('2027-01-02', 2, '2027-01-02', createLoaders(['2026-12-22', '2027-01-04']));
		expect(entries.map(entry => entry.date)).toEqual(['2027-01-02', '2027-01-04']);
		expect(entries[0].nextOffersDate).toBe('2027-01-04');
	});

	it.each([
		['four', '2026-12-30', false],
		['five', '2026-12-29', true],
	])('counts the whole run: %s days without offers around the first shown day', async (_name, previousDate, isSkipped) => {
		const [entry] = await loadFoodOffersEntries('2027-01-03', 1, '2027-01-03', createLoaders([previousDate, '2027-01-04']));
		expect(isSkippedRun(entry)).toBe(isSkipped);
	});

	it('keeps a weekend visible when no earlier offers are known', async () => {
		const [entry] = await loadFoodOffersEntries('2027-01-09', 1, '2027-01-09', createLoaders(['2027-01-11']));
		expect(isSkippedRun(entry)).toBe(false);
	});

	it('ends the list when no upcoming offers exist', async () => {
		const entries = await loadFoodOffersEntries('2026-12-23', 3, '2027-02-01', createLoaders(['2026-12-23']));
		expect(entries.map(entry => entry.date)).toEqual(['2026-12-23', '2026-12-24']);
		expect(entries[1].nextOffersDate).toBeNull();
		expect(getDateAfterEntry(entries[1])).toBeNull();
	});

	it('loads at least up to the given date', async () => {
		const dates = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'];
		const entries = await loadFoodOffersEntries('2027-01-04', 3, '2027-01-07', createLoaders(dates));
		expect(entries.map(entry => entry.date)).toEqual(dates.slice(0, 4));
	});

	it('shows the plain day when the next date cannot be determined', async () => {
		const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const loaders = { ...createLoaders([]), findNextOffersDate: jest.fn().mockRejectedValue(new Error('offline')) };
		const entries = await loadFoodOffersEntries('2026-12-24', 1, '2026-12-24', loaders);
		expect(entries).toEqual([{ date: '2026-12-24', offers: [] }]);
		consoleError.mockRestore();
	});

	it('detects a change of the skipped days', () => {
		const day = { date: '2026-12-24', offers: [] };
		expect(hasSameDays([day], [{ ...day }])).toBe(true);
		expect(hasSameDays([day], [{ ...day, nextOffersDate: '2027-01-04' }])).toBe(false);
	});
});
