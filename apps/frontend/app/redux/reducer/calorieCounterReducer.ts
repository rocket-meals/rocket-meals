import { ADD_CALORIE_COUNTER_ENTRY, CLEAR_CALORIE_COUNTER, IMPORT_CALORIE_COUNTER, REMOVE_CALORIE_COUNTER_ENTRY, SET_CALORIE_COUNTER_DAILY_ENERGY, UPDATE_CALORIE_COUNTER_ENTRY } from '@/redux/Types/types';
import { CalorieCounterEntry, CalorieCounterHelper, CalorieCounterState } from '@/helper/CalorieCounterHelper';

/**
 * What the user ate. This can be health data, so it is only stored on the device and never sent
 * to the server. Cleared on logout like all personal data (see helper/logoutHelper.ts).
 */
const initialState: CalorieCounterState = {
	entries: [],
	dailyEnergyKcal: null,
};

const calorieCounterReducer = (state: CalorieCounterState = initialState, action: any): CalorieCounterState => {
	switch (action.type) {
		case ADD_CALORIE_COUNTER_ENTRY:
			return { ...state, entries: [...state.entries, action.payload as CalorieCounterEntry] };
		case UPDATE_CALORIE_COUNTER_ENTRY:
			return { ...state, entries: state.entries.map(entry => (entry.id === action.payload.id ? { ...entry, ...action.payload } : entry)) };
		case REMOVE_CALORIE_COUNTER_ENTRY:
			return { ...state, entries: state.entries.filter(entry => entry.id !== action.payload) };
		case IMPORT_CALORIE_COUNTER:
			return CalorieCounterHelper.merge(state, action.payload as CalorieCounterState);
		case SET_CALORIE_COUNTER_DAILY_ENERGY:
			return { ...state, dailyEnergyKcal: action.payload };
		case CLEAR_CALORIE_COUNTER:
			return initialState;
		default:
			return state;
	}
};

export default calorieCounterReducer;
