import { Platform } from 'react-native';

/**
 * Remembers a screen to come back to after the login, e.g. the AI connect consent
 * (`/public/ai-connect?request=<id>`): without it the login always opens the start screen
 * and the pending request is lost. Kept in memory and, on the web, in the session storage
 * of the tab, so a reload during the login does not lose it. Read once (`consume`).
 */
export class LoginReturnHelper {
	private static readonly STORAGE_KEY = 'login_return_path';
	private static pendingPath: string | null = null;

	// Only paths inside the app: no other origin ("//host", "https://...") can sneak in.
	static isAllowedPath(path: string | null | undefined): path is string {
		return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\');
	}

	static remember(path: string): void {
		if (!LoginReturnHelper.isAllowedPath(path)) {
			return;
		}
		LoginReturnHelper.pendingPath = path;
		LoginReturnHelper.withSessionStorage(storage => storage.setItem(LoginReturnHelper.STORAGE_KEY, path));
	}

	static consume(): string | null {
		const stored = LoginReturnHelper.pendingPath ?? LoginReturnHelper.withSessionStorage(storage => storage.getItem(LoginReturnHelper.STORAGE_KEY)) ?? null;
		LoginReturnHelper.pendingPath = null;
		LoginReturnHelper.withSessionStorage(storage => storage.removeItem(LoginReturnHelper.STORAGE_KEY));
		return LoginReturnHelper.isAllowedPath(stored) ? stored : null;
	}

	private static withSessionStorage<T>(fn: (storage: Storage) => T): T | undefined {
		if (Platform.OS !== 'web' || typeof window === 'undefined') {
			return undefined;
		}
		try {
			return fn(window.sessionStorage);
		} catch {
			// Storage blocked (private mode, sandbox): the in memory value still works.
			return undefined;
		}
	}
}
