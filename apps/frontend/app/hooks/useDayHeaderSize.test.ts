jest.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 400, height: 800 }) }));

import { DayHeaderSizeHelper } from './useDayHeaderSize';

describe('DayHeaderSizeHelper.getSize', () => {
	it('uses the smallest text on narrow phones', () => {
		expect(DayHeaderSizeHelper.getSize(320)).toEqual({ fontSize: 14, iconSize: 16 });
		expect(DayHeaderSizeHelper.getSize(375)).toEqual({ fontSize: 14, iconSize: 16 });
	});

	it('uses medium text on common phones', () => {
		expect(DayHeaderSizeHelper.getSize(390)).toEqual({ fontSize: 16, iconSize: 17 });
		expect(DayHeaderSizeHelper.getSize(429)).toEqual({ fontSize: 16, iconSize: 17 });
	});

	it('keeps the full size on large phones, tablets and desktop', () => {
		expect(DayHeaderSizeHelper.getSize(430)).toEqual({ fontSize: 18, iconSize: 18 });
		expect(DayHeaderSizeHelper.getSize(1200)).toEqual({ fontSize: 18, iconSize: 18 });
	});
});
