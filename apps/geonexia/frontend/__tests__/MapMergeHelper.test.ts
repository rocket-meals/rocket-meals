jest.mock('repo-depkit-common-ui', () => ({ getStorageItem: jest.fn(), setStorageItem: jest.fn() }));

import type { HexTileRecord } from '../helpers/HexTileStorage';
import { mergeRebuiltTiles } from '../helpers/MapMergeHelper';

const tile = (change: Partial<HexTileRecord>): HexTileRecord => ({ h3Index: 'x', lastVisitedAt: null, lastEnclosedAt: null, visitCount: 0, enclosedCount: 0, avenueCount: 0, level: 0, walkedOn: false, ...change });

describe('mergeRebuiltTiles', () => {
	it('adds new tiles and keeps those no activity explains any more', () => {
		const old = tile({ visitCount: 3 });
		const fresh = tile({ visitCount: 1 });
		expect(mergeRebuiltTiles({ old }, {}, { fresh })).toEqual({ old, fresh });
	});

	it('raises the counts and never lowers them', () => {
		const current = tile({ visitCount: 5, level: 10, lastVisitedAt: 50, activityReferences: [{ activityId: 'deleted' }, { activityId: 'a', walkedIndex: 1 }] });
		const after = tile({ visitCount: 2, enclosedCount: 1, level: 5, lastVisitedAt: 90, walkedOn: true, activityReferences: [{ activityId: 'a', walkedIndex: 2 }, { activityId: 'b' }] });
		expect(mergeRebuiltTiles({ x: current }, { x: tile({ visitCount: 1 }) }, { x: after }).x).toMatchObject({
			visitCount: 5,
			enclosedCount: 1,
			level: 10,
			lastVisitedAt: 90,
			walkedOn: true,
			activityReferences: [{ activityId: 'deleted' }, { activityId: 'a', walkedIndex: 2 }, { activityId: 'b' }],
		});
	});

	it('follows the rebuild unless the look was changed by hand', () => {
		const before = tile({ tileImage: 'grass', billboards: { center: 'tree', a: 'path' } });
		const after = tile({ tileImage: 'dirt', billboards: { a: 'path', b: 'path' } });
		expect(mergeRebuiltTiles({ x: before }, { x: before }, { x: after }).x).toMatchObject({ tileImage: 'dirt', billboards: { a: 'path', b: 'path' } });
		const painted = tile({ tileImage: 'lava', billboards: { center: 'castle', a: 'path' } });
		expect(mergeRebuiltTiles({ x: painted }, { x: before }, { x: after }).x).toMatchObject({ tileImage: 'lava', billboards: { center: 'castle', a: 'path', b: 'path' } });
	});
});
