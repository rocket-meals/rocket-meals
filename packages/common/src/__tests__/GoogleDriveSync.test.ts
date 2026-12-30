import { GoogleDriveAppDataStore } from '../sync/GoogleDriveAppDataStore';
import { GOOGLE_DRIVE_APP_DATA_SCOPE, GoogleOAuthHelper } from '../sync/GoogleOAuthHelper';
import type { SyncFetch } from '../sync/GoogleOAuthHelper';
import { SyncError } from '../sync/SyncError';

const CLIENT_ID = '123-abc.apps.googleusercontent.com';

type Call = { url: string; init: { method?: string; headers?: Record<string, string>; body?: string } };

function fakeFetch(answers: { status: number; body: unknown }[]) {
	const calls: Call[] = [];
	const fetcher: SyncFetch = async (url, init = {}) => {
		calls.push({ url, init });
		const answer = answers.shift();
		if (!answer) throw new Error('no connection');
		return { ok: answer.status < 300, status: answer.status, text: async () => (typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)) };
	};
	return { calls, fetcher };
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
	return promise.then(
		() => 'no error',
		(error: unknown) => SyncError.codeOf(error)
	);
}

describe('GoogleOAuthHelper', () => {
	it('builds the sign in address with PKCE, only for the app folder', () => {
		const url = new URL(GoogleOAuthHelper.getAuthorizationUrl({ clientId: CLIENT_ID, verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', state: 's' }));
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: CLIENT_ID,
			redirect_uri: 'com.googleusercontent.apps.123-abc:/oauth2redirect',
			response_type: 'code',
			scope: GOOGLE_DRIVE_APP_DATA_SCOPE,
			code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
			code_challenge_method: 'S256',
			state: 's',
		});
	});

	it('only accepts the answer to its own request', () => {
		const redirect = 'com.googleusercontent.apps.123-abc:/oauth2redirect';
		expect(GoogleOAuthHelper.parseRedirect(`${redirect}?state=s&code=4%2F0A&scope=x#`, 's')).toBe('4/0A');
		expect(() => GoogleOAuthHelper.parseRedirect(`${redirect}?state=other&code=1`, 's')).toThrow('state');
		expect(() => GoogleOAuthHelper.parseRedirect(`${redirect}?state=s&error=access_denied`, 's')).toThrow('denied');
		expect(() => GoogleOAuthHelper.parseRedirect(redirect, 's')).toThrow(SyncError);
	});

	it('exchanges the code without a secret and reads the tokens', async () => {
		const { calls, fetcher } = fakeFetch([{ status: 200, body: { access_token: 'a', expires_in: 3600, refresh_token: 'r', scope: GOOGLE_DRIVE_APP_DATA_SCOPE } }]);
		expect(await GoogleOAuthHelper.exchangeCode(fetcher, { clientId: CLIENT_ID, code: 'c', verifier: 'v', now: 0 })).toEqual({ access: { value: 'a', until: 3540000 }, refreshToken: 'r' });
		expect(calls[0]?.init.body).not.toContain('secret');
	});

	it('notices when the right was not granted or has ended', async () => {
		const exchange = fakeFetch([{ status: 200, body: { access_token: 'a', expires_in: 3600, scope: 'openid' } }]);
		expect(await codeOf(GoogleOAuthHelper.exchangeCode(exchange.fetcher, { clientId: CLIENT_ID, code: 'c', verifier: 'v' }))).toBe('denied');
		const input = { clientId: CLIENT_ID, refreshToken: 'secret-token' };
		expect(await codeOf(GoogleOAuthHelper.refresh(fakeFetch([{ status: 400, body: { error: 'invalid_grant' } }]).fetcher, input))).toBe('login');
		expect(await codeOf(GoogleOAuthHelper.refresh(fakeFetch([{ status: 503, body: 'busy' }]).fetcher, input))).toBe('offline');
		expect(await codeOf(GoogleOAuthHelper.refresh(fakeFetch([]).fetcher, input))).toBe('offline');
		await expect(GoogleOAuthHelper.refresh(fakeFetch([{ status: 400, body: 'secret-token' }]).fetcher, input)).rejects.not.toThrow('secret-token');
	});
});

describe('GoogleDriveAppDataStore', () => {
	function store(answers: { status: number; body: unknown }[]) {
		const fake = fakeFetch(answers);
		const invalidated: string[] = [];
		const waits: number[] = [];
		const tokens = { getAccessToken: async () => `t${invalidated.length}`, invalidate: (token: string) => void invalidated.push(token) };
		return { ...fake, invalidated, waits, store: new GoogleDriveAppDataStore({ tokens, fetcher: fake.fetcher, wait: async ms => void waits.push(ms) }) };
	}

	it('reads all pages of the app folder', async () => {
		const fake = store([
			{ status: 200, body: { files: [{ id: '1' }], nextPageToken: 'n/2' } },
			{ status: 200, body: { files: [{ id: '2' }] } },
		]);
		expect((await fake.store.list()).map(file => file.id)).toEqual(['1', '2']);
		expect(fake.calls[0]?.url).toContain('spaces=appDataFolder');
		expect(fake.calls[1]?.url).toContain('pageToken=n%2F2');
	});

	it('does not take a strange answer for an empty folder', async () => {
		expect(await codeOf(store([{ status: 200, body: {} }]).store.list())).toBe('google');
	});

	it('uploads name and content in one request', async () => {
		const fake = store([{ status: 200, body: { id: '1' } }]);
		await fake.store.create('a.json', '{"x":"ä--baumgartner"}');
		const body = fake.calls[0]?.init.body ?? '';
		expect(body).toContain('{"name":"a.json","parents":["appDataFolder"],"mimeType":"application/json"}');
		expect(body.split('\r\n').at(-2)).toBe('{"x":"ä--baumgartner"}');
	});

	it('gets a new token once, then asks for a new sign in', async () => {
		const fake = store([{ status: 401, body: '' }, { status: 200, body: 'text' }]);
		expect(await fake.store.read('1')).toBe('text');
		expect(fake.calls.map(call => call.init.headers?.Authorization)).toEqual(['Bearer t0', 'Bearer t1']);
		expect(await codeOf(store([{ status: 401, body: '' }, { status: 401, body: '' }]).store.read('1'))).toBe('login');
	});

	it('waits when Google is busy and names the other errors', async () => {
		const fake = store([{ status: 429, body: '' }, { status: 403, body: 'userRateLimitExceeded' }, { status: 200, body: 'text' }]);
		expect(await fake.store.read('1')).toBe('text');
		expect(fake.waits).toEqual([1000, 3000]);
		expect(await codeOf(store([{ status: 403, body: 'storageQuotaExceeded' }]).store.read('1'))).toBe('quota');
		expect(await codeOf(store([{ status: 403, body: 'insufficientPermissions' }]).store.read('1'))).toBe('denied');
		expect(await codeOf(store([{ status: 404, body: '' }]).store.read('1'))).toBe('google');
		expect(await codeOf(store([]).store.read('1'))).toBe('offline');
	});
});
