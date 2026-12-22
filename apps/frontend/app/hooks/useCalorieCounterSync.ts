import { useEffect } from 'react';
import { AppState } from 'react-native';
import { CalorieCounterOnlineHelper } from '@/helper/CalorieCounterOnlineHelper';
import { CalorieCounterSyncHelper } from '@/helper/CalorieCounterSyncHelper';
import { UserHelper } from '@/helper/UserHelper';
import { useAppSelector } from '@/redux/hooks';

/** Several entries in a row are sent together. */
const CHANGE_DELAY_MS = 1500;

/** The profile to store the calorie counter for, undefined when that is not possible or not offered by the server. */
export function useCalorieCounterProfileId(): string | undefined {
	const { loggedIn, user, profile } = useAppSelector(state => state.authReducer);
	const isStoredOnline = useAppSelector(state => Boolean(state.calorieCounter.online));
	const isOffered = useAppSelector(state => Boolean(state.settings.appSettings?.calorie_counter_online_enabled));
	const profileId: string | undefined = profile?.id ?? undefined;
	// Only a profile that belongs to the logged in account (not the kiosk demo profile)
	const isOwnProfile = Boolean(loggedIn && UserHelper.isRegisteredUser(user) && profileId && user?.profile === profileId);
	// Somebody who agreed must be able to withdraw, also when it is not offered any more
	return isOwnProfile && (isOffered || isStoredOnline) ? profileId : undefined;
}

/**
 * Keeps the calorie counter in line with the server for users who agreed to store it online: on app
 * start, when the app comes to the foreground and shortly after every change. A failed sync loses
 * nothing, the changes are found again next time.
 */
export function useCalorieCounterSync() {
	const profileId = useCalorieCounterProfileId();
	const calorieCounter = useAppSelector(state => state.calorieCounter);

	useEffect(() => {
		if (!profileId) {
			return;
		}
		syncCalorieCounter(profileId);
		const subscription = AppState.addEventListener('change', nextState => {
			if (nextState === 'active') {
				syncCalorieCounter(profileId);
			}
		});
		return () => subscription.remove();
	}, [profileId]);

	useEffect(() => {
		if (!profileId || !CalorieCounterSyncHelper.hasChanges(calorieCounter)) {
			return;
		}
		const timeout = setTimeout(() => syncCalorieCounter(profileId), CHANGE_DELAY_MS);
		return () => clearTimeout(timeout);
	}, [profileId, calorieCounter]);
}

function syncCalorieCounter(profileId: string) {
	CalorieCounterOnlineHelper.sync(profileId).catch(error => console.error('useCalorieCounterSync: could not sync the calorie counter', error));
}
