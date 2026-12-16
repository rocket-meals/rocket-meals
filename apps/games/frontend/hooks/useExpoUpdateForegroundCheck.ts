import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { areExpoUpdatesAvailable } from 'repo-depkit-common-ui';


const IS_SMARTPHONE = Platform.OS === 'ios' || Platform.OS === 'android';

/**
 * Re-checks for an OTA update whenever the app returns to the foreground, and
 * applies it immediately (fetch + reload) if one is available - no prompt, so
 * updates actually reach users instead of sitting unapplied until they happen
 * to force-quit and relaunch. Safe to reload silently: the running case is
 * persisted (see games/lineup/LineupStorage.ts), so a reload restores it.
 */
export function useExpoUpdateForegroundCheck() {
	const appState = useRef<AppStateStatus>((AppState.currentState ?? 'active') as AppStateStatus);

	useEffect(() => {
		if (!IS_SMARTPHONE || !areExpoUpdatesAvailable()) return;

		const subscription = AppState.addEventListener('change', (nextState) => {
			if (appState.current.match(/inactive|background/) && nextState === 'active') {
				void checkAndApplyUpdate();
			}
			appState.current = nextState;
		});

		return () => subscription.remove();
	}, []);
}

async function checkAndApplyUpdate() {
	try {
		const update = await Updates.checkForUpdateAsync();
		if (!update.isAvailable) return;
		await Updates.fetchUpdateAsync();
		await Updates.reloadAsync();
	} catch (e) {
		console.warn('[useExpoUpdateForegroundCheck] Error while checking/applying update:', e);
	}
}
