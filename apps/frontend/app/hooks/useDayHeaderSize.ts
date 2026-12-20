import { useWindowDimensions } from 'react-native';

export interface DayHeaderSize {
	fontSize: number;
	iconSize: number;
	paddingHorizontal: number;
	/** Narrow phone: short weekday ("Mo") and less padding, so day, hours and visits fit in one line */
	compact: boolean;
}

/**
 * Text and icon size of the boxes above each day in the food offers (day with hours on the left,
 * canteen visits on the right). Both boxes use the same size so they stay equally high. Phones
 * narrower than 430 pt get the compact look (design C): 14 pt, less padding and a short weekday,
 * so the day with its hours and the visits fit in one line down to 320 pt.
 */
export class DayHeaderSizeHelper {
	static readonly COMPACT_MAX_WIDTH = 430;

	static getSize(windowWidth: number): DayHeaderSize {
		if (windowWidth < DayHeaderSizeHelper.COMPACT_MAX_WIDTH) {
			return { fontSize: 14, iconSize: 15, paddingHorizontal: 6, compact: true };
		}
		return { fontSize: 18, iconSize: 18, paddingHorizontal: 10, compact: false };
	}
}

export function useDayHeaderSize(): DayHeaderSize {
	const { width } = useWindowDimensions();
	return DayHeaderSizeHelper.getSize(width);
}
