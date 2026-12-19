import { useWindowDimensions } from 'react-native';

export interface DayHeaderSize {
	fontSize: number;
	iconSize: number;
}

/**
 * Text and icon size of the boxes above each day in the food offers (day with hours on the left,
 * canteen visits on the right). Both boxes use the same size so they stay equally high. Narrow
 * phones get smaller text so the day name does not get cut off.
 */
export class DayHeaderSizeHelper {
	static readonly SMALL_SCREEN_MAX_WIDTH = 380;
	static readonly MEDIUM_SCREEN_MAX_WIDTH = 430;

	static getSize(windowWidth: number): DayHeaderSize {
		if (windowWidth < DayHeaderSizeHelper.SMALL_SCREEN_MAX_WIDTH) {
			return { fontSize: 14, iconSize: 16 };
		}
		if (windowWidth < DayHeaderSizeHelper.MEDIUM_SCREEN_MAX_WIDTH) {
			return { fontSize: 16, iconSize: 17 };
		}
		return { fontSize: 18, iconSize: 18 };
	}
}

export function useDayHeaderSize(): DayHeaderSize {
	const { width } = useWindowDimensions();
	return DayHeaderSizeHelper.getSize(width);
}
