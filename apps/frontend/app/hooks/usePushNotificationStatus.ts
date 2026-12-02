import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { NotificationPermissionsStatus } from 'expo-notifications';
import { DatabaseTypes } from 'repo-depkit-common';
import { getCurrentDevice, getDeviceIdentifier, getDeviceInformationWithoutPushToken } from '@/helper/DeviceHelper';
import { NotificationHelper, NotificationObjType } from '@/helper/NotificationHelper';
import { getPushNotificationStatus, PushNotificationStatus } from '@/helper/PushNotificationOptInHelper';
import usePushNotificationOptInPrompt from '@/hooks/usePushNotificationOptInPrompt';
import useToast from '@/hooks/useToast';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import { TranslationKeys } from '@/locales/keys';
import { configureStore } from '@/redux/store';

function hasPushTokenForThisDevice(profile: DatabaseTypes.Profiles | undefined): boolean {
	const currentDevice = getCurrentDevice(getDeviceIdentifier(getDeviceInformationWithoutPushToken()), profile?.devices ?? []);
	return NotificationHelper.hasPushToken(currentDevice?.pushTokenObj as NotificationObjType | undefined);
}

const STATUS_LABEL_KEYS: Record<PushNotificationStatus, TranslationKeys> = {
	active: TranslationKeys.push_notification_status_active,
	not_registered: TranslationKeys.push_notification_status_not_registered,
	off: TranslationKeys.push_notification_status_off,
	unsupported: TranslationKeys.push_notification_status_unsupported,
};

/** Green for active, red when allowed but not registered, otherwise the normal text color. */
const STATUS_COLORS: Partial<Record<PushNotificationStatus, string>> = {
	active: '#34C759',
	not_registered: '#FF3B30',
};

/** The text and color of a status, e.g. "Aktiv" in green. Also used by the playbook. */
export function getPushNotificationStatusDisplay(status: PushNotificationStatus, translate: (key: TranslationKeys) => string): { label: string; color: string | undefined } {
	return { label: translate(STATUS_LABEL_KEYS[status]), color: STATUS_COLORS[status] };
}

/**
 * Whether push messages can reach this device, for a row in the settings: the system permission
 * (read live) and whether the profile's entry of this device holds a push token (without a token
 * the backend cannot send anything, e.g. on Android without Firebase).
 * `onPress` asks for the permission (or sends to the system settings) and registers the token again.
 */
export default function usePushNotificationStatus() {
	const { translate } = useLanguage();
	const toast = useToast();
	const { ensurePushNotificationPermission } = usePushNotificationOptInPrompt();
	const profile = useAppSelector(state => state.authReducer.profile) as DatabaseTypes.Profiles | undefined;
	const [permission, setPermission] = useState<NotificationPermissionsStatus | undefined>(undefined);

	const refreshPermission = useCallback(async () => {
		setPermission(await NotificationHelper.getDeviceNotificationPermission());
	}, []);

	useEffect(() => {
		void refreshPermission();
		// The user may change the permission in the system settings and come back.
		const subscription = AppState.addEventListener('change', state => {
			if (state === 'active') {
				void refreshPermission();
			}
		});
		return () => subscription.remove();
	}, [refreshPermission]);

	const hasPushToken = useMemo(() => hasPushTokenForThisDevice(profile), [profile]);

	// TEMPORARY for a screenshot in the web preview, reverted right after: ?pushStatusDemo=active|not_registered|off
	const demoStatus = Platform.OS === 'web' && typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('pushStatusDemo') as PushNotificationStatus | null) : null;
	const status = demoStatus ?? getPushNotificationStatus({ platform: Platform.OS, permission, hasPushToken });

	const onPress = useCallback(async () => {
		// Registers the push token again when the permission is granted, otherwise asks or opens the system settings.
		const granted = await ensurePushNotificationPermission();
		await refreshPermission();
		if (!granted || Platform.OS === 'web') {
			return;
		}
		const registered = hasPushTokenForThisDevice(configureStore.getState().authReducer.profile as DatabaseTypes.Profiles | undefined);
		toast(translate(registered ? TranslationKeys.push_notification_status_active_hint : TranslationKeys.push_notification_status_not_registered_hint), registered ? 'success' : 'error');
	}, [ensurePushNotificationPermission, refreshPermission, toast, translate]);

	return {
		status,
		...getPushNotificationStatusDisplay(status, translate),
		onPress,
	};
}
