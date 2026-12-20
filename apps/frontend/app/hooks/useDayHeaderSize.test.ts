jest.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 400, height: 800 }) }));

import { DayHeaderSizeHelper } from './useDayHeaderSize';

describe('DayHeaderSizeHelper.getSize', () => {
	it('uses the compact look on phones narrower than 430 pt', () => {
		const compact = { fontSize: 14, iconSize: 15, paddingHorizontal: 6, compact: true };
		expect(DayHeaderSizeHelper.getSize(320)).toEqual(compact);
		expect(DayHeaderSizeHelper.getSize(375)).toEqual(compact);
		expect(DayHeaderSizeHelper.getSize(429)).toEqual(compact);
	});

	it('keeps the full size on large phones, tablets and desktop', () => {
		const full = { fontSize: 18, iconSize: 18, paddingHorizontal: 10, compact: false };
		expect(DayHeaderSizeHelper.getSize(430)).toEqual(full);
		expect(DayHeaderSizeHelper.getSize(1200)).toEqual(full);
	});
});
