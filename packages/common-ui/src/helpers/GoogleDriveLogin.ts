import { GoogleOAuthHelper, SyncError } from 'repo-depkit-common';
import type { GoogleAccessToken, SyncAccessTokenProvider, SyncFetch } from 'repo-depkit-common';

// Sign in to Google in the system's own login window (ASWebAuthenticationSession on iOS).
// common-ui does not import the native modules itself: an app that wants the sync passes
// expo-web-browser and expo-secure-store in, all other apps never bundle them.

/** The part of expo-web-browser that is needed. */
export interface GoogleDriveLoginBrowser {
	openAuthSessionAsync(url: string, redirectUrl: string): Promise<{ type: string; url?: string }>;
}

/** The part of expo-secure-store that is needed, already bound to its options. */
export interface GoogleDriveLoginSecureStore {
	getItem(key: string): Promise<string | null>;
	setItem(key: string, value: string): Promise<void>;
	deleteItem(key: string): Promise<void>;
}

export interface GoogleDriveLoginOptions {
	clientId: string;
	browser: GoogleDriveLoginBrowser;
	secureStore: GoogleDriveLoginSecureStore;
	/** Random UUID of a cryptographically safe generator (expo's `uuid.v4`). */
	createUuid: () => string;
	fetcher: SyncFetch;
}

const REFRESH_TOKEN_KEY = 'google-drive-sync-refresh-token';

/**
 * Keeps the access to the app folder. The long-lived refresh token only ever lives in the
 * keychain, the short-lived access token only in memory. Neither is written to a log.
 */
export class GoogleDriveLogin implements SyncAccessTokenProvider {
	private access: GoogleAccessToken | null = null;
	private refreshing: Promise<string> | null = null;

	constructor(private readonly options: GoogleDriveLoginOptions) {}

	/** Opens Google's login window. Throws SyncError('closed') when the user closes it. */
	async signIn(): Promise<void> {
		const { clientId, browser, secureStore, createUuid, fetcher } = this.options;
		const verifier = `${createUuid()}.${createUuid()}`;
		const state = createUuid();
		const result = await browser.openAuthSessionAsync(GoogleOAuthHelper.getAuthorizationUrl({ clientId, verifier, state }), GoogleOAuthHelper.getRedirectUri(clientId));
		if (result.type !== 'success' || !result.url) throw new SyncError('closed');
		const tokens = await GoogleOAuthHelper.exchangeCode(fetcher, { clientId, code: GoogleOAuthHelper.parseRedirect(result.url, state), verifier });
		if (!tokens.refreshToken) throw new SyncError('google', 'refresh token');
		await secureStore.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
		this.access = tokens.access;
	}

	/**
	 * Forgets the access on this device. It is not revoked at Google on purpose: that would
	 * also sign out the user's other devices and our other apps.
	 */
	async signOut(): Promise<void> {
		this.access = null;
		await this.options.secureStore.deleteItem(REFRESH_TOKEN_KEY);
	}

	async getAccessToken(): Promise<string> {
		if (this.access && this.access.until > Date.now()) return this.access.value;
		this.refreshing ??= this.refresh().finally(() => {
			this.refreshing = null;
		});
		return this.refreshing;
	}

	invalidate(token: string): void {
		if (this.access?.value === token) this.access = null;
	}

	private async refresh(): Promise<string> {
		const { clientId, secureStore, fetcher } = this.options;
		const refreshToken = await secureStore.getItem(REFRESH_TOKEN_KEY);
		if (!refreshToken) throw new SyncError('login');
		this.access = await GoogleOAuthHelper.refresh(fetcher, { clientId, refreshToken });
		return this.access.value;
	}
}
