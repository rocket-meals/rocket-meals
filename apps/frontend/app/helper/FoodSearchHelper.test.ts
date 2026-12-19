import { DatabaseTypes } from 'repo-depkit-common';
import { FoodSearchHelper } from './FoodSearchHelper';

const offer = (id: string, date: string) => ({ id, date }) as unknown as DatabaseTypes.Foodoffers;

describe('FoodSearchHelper', () => {
	it('needs at least two letters to search', () => {
		expect(FoodSearchHelper.isSearchable('c')).toBe(false);
		expect(FoodSearchHelper.isSearchable('  c  ')).toBe(false);
		expect(FoodSearchHelper.isSearchable('cu')).toBe(true);
		expect(FoodSearchHelper.isSearchable(undefined)).toBe(false);
	});

	it('groups offers by date in the order of the dates', () => {
		const groups = FoodSearchHelper.groupByDate([
			offer('a', '2026-01-07'),
			offer('b', '2026-01-07T00:00:00'),
			offer('c', '2026-01-05'),
		]);
		expect(groups.map(group => group.date)).toEqual(['2026-01-07', '2026-01-05']);
		expect(groups[0]?.offers.map(item => item.id)).toEqual(['a', 'b']);
	});

	it('turns a food into an offer without id that keeps its markings', () => {
		const food = { id: 'food-1', markings: [{ id: 1, markings_id: 'vegan' }, 7] } as unknown as DatabaseTypes.Foods;
		const preview = FoodSearchHelper.toFoodPreviewOffer(food);
		expect(preview.id).toBeUndefined();
		expect(preview.food).toBe(food);
		expect(preview.markings).toEqual([{ markings_id: 'vegan' }]);
	});
});
