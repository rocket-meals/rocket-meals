import { useCallback, useMemo } from 'react';
import { shallowEqual, useDispatch } from 'react-redux';
import { DatabaseTypes } from 'repo-depkit-common';
import { useAppSelector } from '@/redux/hooks';
import { FoodFeedbackHelper } from '@/redux/actions/FoodFeedbacks/FoodFeedbacks';
import { DELETE_FOOD_FEEDBACK_LOCAL, UPDATE_FOOD_FEEDBACK_LOCAL } from '@/redux/Types/types';
import usePlatformHelper from '@/helper/platformHelper';
import useAccountRequiredModal from '@/hooks/useAccountRequiredModal';
import useFoodNotificationModal from '@/hooks/useFoodNotificationModal';
import usePushNotificationOptInPrompt from '@/hooks/usePushNotificationOptInPrompt';

interface UseFoodNotificationToggleOptions {
	foodId: string | undefined;
	canteenId: string | undefined;
	/** The own feedback of the food, as the caller already has it. */
	previousFeedback: DatabaseTypes.FoodsFeedbacks | undefined | null;
}

/**
 * Switches the "notify me when this food is served" reminder of one food on or off, as the
 * food details and the quick action of the food search do.
 *
 * Asks for an account first, confirms where the app cannot ask for a system permission
 * (web/desktop), and only switches it on when the push permission is there.
 */
const useFoodNotificationToggle = ({ foodId, canteenId, previousFeedback }: UseFoodNotificationToggleOptions) => {
	const dispatch = useDispatch();
	const { isSmartPhone } = usePlatformHelper();
	const user = useAppSelector((state) => state.authReducer.user, shallowEqual);
	const profileId = useAppSelector((state) => state.authReducer.profile?.id);
	const { openAccountRequiredModal } = useAccountRequiredModal();
	const { openNotificationConfirmModal } = useFoodNotificationModal();
	const { ensurePushNotificationPermission } = usePushNotificationOptInPrompt();
	const foodFeedbackHelper = useMemo(() => new FoodFeedbackHelper(), []);

	const isNotifyActive = !!previousFeedback?.notify;

	const saveNotification = useCallback(async () => {
		if (!foodId) return;
		try {
			const payload = {
				...previousFeedback,
				canteen: canteenId,
				notify: !previousFeedback?.notify,
			} as DatabaseTypes.FoodsFeedbacks;
			const updateFeedbackResult = (await foodFeedbackHelper.updateFoodFeedback(foodId, profileId as string, payload)) as DatabaseTypes.FoodsFeedbacks;
			if (updateFeedbackResult?.id) {
				dispatch({ type: UPDATE_FOOD_FEEDBACK_LOCAL, payload: updateFeedbackResult });
			} else {
				dispatch({ type: DELETE_FOOD_FEEDBACK_LOCAL, payload: previousFeedback?.id });
			}
		} catch (e) {
			console.error('Error creating feedback:', e);
		}
	}, [foodId, previousFeedback, canteenId, foodFeedbackHelper, profileId, dispatch]);

	const toggleNotification = useCallback(async () => {
		if (!user?.id) {
			openAccountRequiredModal();
			return;
		}
		if (!isSmartPhone()) {
			openNotificationConfirmModal(saveNotification);
			return;
		}
		// Switching a reminder off must always work, even when the system permission is gone.
		if (previousFeedback?.notify) {
			await saveNotification();
			return;
		}
		// Explains first and only then shows the system dialog (shown only once on iOS). Without the
		// permission the reminder would never arrive, so it is not switched on then.
		if (await ensurePushNotificationPermission()) {
			await saveNotification();
		}
	}, [user?.id, isSmartPhone, previousFeedback?.notify, saveNotification, ensurePushNotificationPermission, openNotificationConfirmModal, openAccountRequiredModal]);

	return { isNotifyActive, toggleNotification };
};

export default useFoodNotificationToggle;
