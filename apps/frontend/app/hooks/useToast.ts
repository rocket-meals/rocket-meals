import { useCallback } from 'react';
import { useToast as useCommonUiToast, type ToastType } from 'repo-depkit-common-ui';
import { configureStore } from '@/redux/store';
import { isMaintenanceRunning } from '@/helper/maintenanceWindowHelper';

/** How long a toast stays visible. Long enough to read a counter like "Gesammelt 3/10". */
const TOAST_DURATION_MS = 3500;

function toToastType(type: string): ToastType {
	if (type === 'success' || type === 'error') {
		return type;
	}
	return 'info';
}

/**
 * Shows a short message at the top of the screen. Uses the ToastProvider of repo-depkit-common-ui
 * (mounted around the modal layer in `app/_layout.tsx`), so the toast is also visible above an open
 * bottom sheet modal, e.g. when a collectible is collected inside the food details.
 */
const useToast = () => {
	const { show } = useCommonUiToast();

	const showToast = useCallback(
		(message: string, type = 'success') => {
			// During a maintenance most requests fail on purpose, the banner already explains why.
			const appSettings = configureStore.getState().settings.appSettings;
			if (type === 'error' && isMaintenanceRunning(appSettings?.maintenance_start, appSettings?.maintenance_end, new Date())) {
				return;
			}
			show(message, { type: toToastType(type), durationMs: TOAST_DURATION_MS });
		},
		[show],
	);

	return showToast;
};

export default useToast;
