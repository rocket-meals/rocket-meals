// Dismiss state for CookieNotice. Lives in localStorage (web only) so the notice
// shows once per browser and not again after a reload.
//
// NOTE: intentionally NOT cleared in helper/logoutHelper.ts. It holds no user
// data, only that this browser has seen the notice, so it may survive a logout.
const STORAGE_KEY = 'cookieNoticeDismissed';

const getLocalStorage = (): Storage | null => {
	try {
		return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
	} catch {
		return null;
	}
};

export const isCookieNoticeDismissed = (): boolean => {
	try {
		return getLocalStorage()?.getItem(STORAGE_KEY) === 'true';
	} catch {
		return false;
	}
};

export const dismissCookieNotice = (): void => {
	try {
		getLocalStorage()?.setItem(STORAGE_KEY, 'true');
	} catch {
		// localStorage unavailable (e.g. blocked): the notice stays dismissed for this render only
	}
};
