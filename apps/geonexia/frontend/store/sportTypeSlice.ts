import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { translateText } from '../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../locales/keys';

// ─── Sport type definitions ────────────────────────────────────────────────────

export type SportType = 'run' | 'walk' | 'bicycle' | 'motorcycle' | 'swim';

export type SportTypeDefinition = {
	type: SportType;
	/** Display name in the app language. */
	label: string;
	/** Which @expo/vector-icons library provides the icon */
	iconLibrary: 'MaterialIcons' | 'MaterialCommunityIcons';
	/** Icon name within the chosen library */
	iconName: string;
	/** Accent colour used for this sport type */
	color: string;
	/**
	 * Maximum realistic speed in km/h for this sport.
	 * GPS points that imply a higher speed relative to the previous accepted point
	 * are discarded as noise / GPS glitches.
	 */
	maxSpeedKmh: number;
};

export const SPORT_TYPES: SportTypeDefinition[] = [
	{ type: 'run', label: translateText(GeonexiaTranslationKeys.stats_sport_run), iconLibrary: 'MaterialIcons', iconName: 'directions-run', color: '#2563eb', maxSpeedKmh: 40 },
	{ type: 'walk', label: translateText(GeonexiaTranslationKeys.stats_sport_walk), iconLibrary: 'MaterialIcons', iconName: 'directions-walk', color: '#2563eb', maxSpeedKmh: 15 },
	{ type: 'bicycle', label: translateText(GeonexiaTranslationKeys.stats_sport_bicycle), iconLibrary: 'MaterialIcons', iconName: 'directions-bike', color: '#2563eb', maxSpeedKmh: 90 },
	{ type: 'motorcycle', label: translateText(GeonexiaTranslationKeys.stats_sport_motorcycle), iconLibrary: 'MaterialCommunityIcons', iconName: 'motorbike', color: '#2563eb', maxSpeedKmh: 250 },
	{ type: 'swim', label: translateText(GeonexiaTranslationKeys.stats_sport_swim), iconLibrary: 'MaterialIcons', iconName: 'pool', color: '#2563eb', maxSpeedKmh: 10 },
];

// ─── State type ───────────────────────────────────────────────────────────────

export type SportTypeSliceState = {
	selectedType: SportType;
};

const initialState: SportTypeSliceState = {
	selectedType: 'run',
};

// ─── Slice ────────────────────────────────────────────────────────────────────

const sportTypeSlice = createSlice({
	name: 'sportType',
	initialState,
	reducers: {
		/**
		 * Set the active sport type. Persisted to disk by the store subscriber.
		 */
		setSportType(state, action: PayloadAction<SportType>) {
			state.selectedType = action.payload;
		},

		/**
		 * Load the persisted sport type from disk. Called once at app startup.
		 */
		loadSportType(state, action: PayloadAction<SportType>) {
			state.selectedType = action.payload;
		},
	},
});

export const { setSportType, loadSportType } = sportTypeSlice.actions;
export default sportTypeSlice.reducer;
