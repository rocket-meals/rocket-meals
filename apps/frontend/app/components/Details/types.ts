import type { CalorieCounterFood } from '@/components/CalorieCounterFoodRows';

export interface DetailsProps {
	groupedAttributes: any;
	loading: boolean;
	/** The food the nutrients belong to, so it can be added to the calorie counter */
	food?: CalorieCounterFood;
}
