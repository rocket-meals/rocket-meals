import { Sha256Helper } from './Sha256Helper';
import { SyncError } from './SyncError';

/** Access to the hidden folder of the app only, not to any other file in the Drive. */
export const GOOGLE_DRIVE_APP_DATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';
const CLIENT_ID_PATTERN = /^[\w-]+\.apps\.googleusercontent\.com$/;
/** Renew a bit early, so a token does not run out in the middle of a request. */
const EXPIRY_MARGIN_SECONDS = 60;

export type SyncFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
	ok: boolean;
	status: number;
	text(): Promise<string>;
}>;

export interface GoogleAccessToken {
	value: string;
	/** Time (ms) until which it may be used. */
	until: number;
}

export interface GoogleTokens {
	access: GoogleAccessToken;
	/** Only part of the answer to the first sign in. */
	refreshToken: string | null;
}

/** OAuth code flow with PKCE for an installed app. Such clients have no secret. */
export class GoogleOAuthHelper {
	static isClientId(clientId: string): boolean {
		return CLIENT_ID_PATTERN.test(clientId);
	}

	/** Google's fixed redirect of an iOS client: the client id backwards as URL scheme. */
	static getRedirectUri(clientId: string): string {
		if (!GoogleOAuthHelper.isClientId(clientId)) throw new SyncError('google', 'client id');
		return `com.googleusercontent.apps.${clientId.slice(0, -CLIENT_ID_SUFFIX.length)}:/oauth2redirect`;
	}

	static getAuthorizationUrl({ clientId, verifier, state }: { clientId: string; verifier: string; state: string }): string {
		return `${AUTH_URL}?${GoogleOAuthHelper.encode({
			client_id: clientId,
			redirect_uri: GoogleOAuthHelper.getRedirectUri(clientId),
			response_type: 'code',
			scope: GOOGLE_DRIVE_APP_DATA_SCOPE,
			code_challenge: Sha256Helper.base64Url(verifier),
			code_challenge_method: 'S256',
			state,
		})}`;
	}

	/** Takes the code out of the redirect. Throws when it does not belong to our request. */
	static parseRedirect(url: string, expectedState: string): string {
		const query = (url.split('?')[1] ?? '').split('#')[0] ?? '';
		const parameters = new Map(
			query
				.split('&')
				.filter(part => part !== '')
				.map((part): [string, string] => {
					const [name = '', ...value] = part.split('=');
					return [name, decodeURIComponent(value.join('='))];
				})
		);
		if (parameters.get('state') !== expectedState) throw new SyncError('google', 'state');
		const error = parameters.get('error');
		if (error) throw new SyncError(error === 'access_denied' ? 'denied' : 'google', error);
		const code = parameters.get('code');
		if (!code) throw new SyncError('google', 'code');
		return code;
	}

	static async exchangeCode(fetcher: SyncFetch, { clientId, code, verifier, now = Date.now() }: { clientId: string; code: string; verifier: string; now?: number }): Promise<GoogleTokens> {
		const answer = await GoogleOAuthHelper.requestToken(fetcher, {
			client_id: clientId,
			code,
			code_verifier: verifier,
			grant_type: 'authorization_code',
			redirect_uri: GoogleOAuthHelper.getRedirectUri(clientId),
		});
		// The user can untick the right in Google's window.
		const scopes = typeof answer.scope === 'string' ? answer.scope.split(' ') : [];
		if (!scopes.includes(GOOGLE_DRIVE_APP_DATA_SCOPE)) throw new SyncError('denied');
		return { access: GoogleOAuthHelper.readAccessToken(answer, now), refreshToken: typeof answer.refresh_token === 'string' ? answer.refresh_token : null };
	}

	static async refresh(fetcher: SyncFetch, { clientId, refreshToken, now = Date.now() }: { clientId: string; refreshToken: string; now?: number }): Promise<GoogleAccessToken> {
		const answer = await GoogleOAuthHelper.requestToken(fetcher, { client_id: clientId, refresh_token: refreshToken, grant_type: 'refresh_token' });
		return GoogleOAuthHelper.readAccessToken(answer, now);
	}

	private static encode(parameters: Record<string, string>): string {
		return Object.entries(parameters)
			.map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
			.join('&');
	}

	private static async requestToken(fetcher: SyncFetch, parameters: Record<string, string>): Promise<Record<string, unknown>> {
		const response = await fetcher(TOKEN_URL, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: GoogleOAuthHelper.encode(parameters),
		}).catch(() => {
			throw new SyncError('offline');
		});
		const answer = GoogleOAuthHelper.parseJson(await response.text());
		if (response.ok) return answer;
		// invalid_grant: access was withdrawn or ran out, only a new sign in helps.
		if (answer.error === 'invalid_grant') throw new SyncError('login');
		throw new SyncError(response.status >= 500 ? 'offline' : 'google', `token ${response.status}`);
	}

	private static parseJson(text: string): Record<string, unknown> {
		try {
			const data: unknown = JSON.parse(text);
			return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
		} catch {
			return {};
		}
	}

	private static readAccessToken(answer: Record<string, unknown>, now: number): GoogleAccessToken {
		if (typeof answer.access_token !== 'string' || typeof answer.expires_in !== 'number') throw new SyncError('google', 'token answer');
		return { value: answer.access_token, until: now + (answer.expires_in - EXPIRY_MARGIN_SECONDS) * 1000 };
	}
}
