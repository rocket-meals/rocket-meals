import React, { useCallback } from 'react';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import { FoodSearchHeader, FoodSearchResults, FoodSearchStore } from '@/components/FoodSearchSheet';
import useSelectedCanteen from '@/hooks/useSelectedCanteen';

/** Opens the food search (magnifier in the food offers header). */
const useFoodSearchModal = () => {
	const { show } = useMyScrollViewModal();
	const selectedCanteen = useSelectedCanteen();
	const canteenId = selectedCanteen?.id ? String(selectedCanteen.id) : undefined;

	const openFoodSearchModal = useCallback(() => {
		const store = new FoodSearchStore();
		show({
			disableHorizontalPadding: true,
			stickyHeaderComponent: <FoodSearchHeader store={store} />,
			children: <FoodSearchResults store={store} canteenId={canteenId} />,
		});
	}, [show, canteenId]);

	return { openFoodSearchModal };
};

export default useFoodSearchModal;
