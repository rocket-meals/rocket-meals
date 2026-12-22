import { ADD_CALORIE_COUNTER_ENTRY, CLEAR_CALORIE_COUNTER, IMPORT_CALORIE_COUNTER, REMOVE_CALORIE_COUNTER_ENTRY, SET_CALORIE_COUNTER_DAILY_ENERGY, SET_CALORIE_COUNTER_ENABLED, SET_CALORIE_COUNTER_OFFLINE, SET_CALORIE_COUNTER_SYNCED, UPDATE_CALORIE_COUNTER_ENTRY } from '@/redux/Types/types';
import { CalorieCounterData, CalorieCounterEntry, CalorieCounterHelper, CalorieCounterState } from '@/helper/CalorieCounterHelper';
import { CalorieCounterSyncHelper, CalorieCounterSyncResult } from '@/helper/CalorieCounterSyncHelper';

/**
 * What the user ate. This can be health data, so it only leaves the device when the user agrees to
 * store it online (see helper/CalorieCounterOnlineHelper.ts). Cleared on the device on logout like
 * all personal data (see helper/logoutHelper.ts), what is stored online stays there.
 */
const initialState: CalorieCounterState = {
	isEnabled: false,
	entries: [],
	dailyEnergyKcal: null,
	online: null,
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
			return CalorieCounterHelper.merge(state, action.payload as CalorieCounterData);
		case SET_CALORIE_COUNTER_DAILY_ENERGY:
			return { ...state, dailyEnergyKcal: action.payload };
		case SET_CALORIE_COUNTER_ENABLED:
			return { ...state, isEnabled: action.payload };
		case SET_CALORIE_COUNTER_SYNCED:
			return CalorieCounterSyncHelper.applyResult(state, action.payload as CalorieCounterSyncResult);
		case SET_CALORIE_COUNTER_OFFLINE:
			return { ...state, online: null };
		case CLEAR_CALORIE_COUNTER:
			return initialState;
		default:
			return state;
	}
};

export default calorieCounterReducer;
