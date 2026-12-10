import { MemoryKeyValueStore } from '../../RedisHelper';
import { AI_CONNECT_DEFAULT_REDIRECT_HOSTS, AiConnectOAuthHelper } from '../AiConnectOAuthHelper';
import { AiConnectionCreate, AiConnectionRecord, AiConnectionRepository, AiConnectOAuthService } from '../AiConnectOAuthService';
import { Sha256Helper } from '../Sha256Helper';

const PUBLIC_URL = 'https://test.rocket-meals.de/rocket-meals/api';
const CONSENT_URL = PUBLIC_URL + '/ai-connect/consent-page';
const REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const USER = { userId: 'user-1', profileId: 'profile-1' };

class InMemoryConnections implements AiConnectionRepository {
  readonly rows = new Map<string, AiConnectionRecord & AiConnectionCreate>();
  private readonly counter = { value: 0 };

  async create(data: AiConnectionCreate): Promise<string> {
    this.counter.value += 1;
    const id = 'conn-' + this.counter.value;
    this.rows.set(id, { ...data, id, access_token_hash: null, access_token_expires: null, refresh_token_hash: null, refresh_token_expires: null, date_last_used: null });
    return id;
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Partial<AiConnectionRecord>) {
    const row = this.rows.get(id);
    if (row) {
      this.rows.set(id, { ...row, ...data });
    }
  }
  async delete(id: string) {
    this.rows.delete(id);
  }
}

function createService() {
  const clock = { now: new Date('2026-12-09T10:00:00Z') };
  const random = { counter: 0 };
  const connections = new InMemoryConnections();
  const service = new AiConnectOAuthService({
    store: new MemoryKeyValueStore(() => clock.now.getTime()),
    connections,
    randomString: async length => {
      random.counter += 1;
      return ('r' + random.counter).padEnd(length, 'x');
    },
    now: () => clock.now,
    publicUrl: PUBLIC_URL,
    allowedRedirectHosts: AI_CONNECT_DEFAULT_REDIRECT_HOSTS,
  });
  return { service, connections, clock };
}

function register(service: AiConnectOAuthService): string {
  const result = service.register({ client_name: 'Claude', redirect_uris: [REDIRECT_URI] });
  expect(result.status).toBe(201);
  return result.body['client_id'] as string;
}

function authorizeQuery(clientId: string, overrides: Record<string, unknown> = {}) {
  return {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: Sha256Helper.base64Url(VERIFIER),
    code_challenge_method: 'S256',
    state: 'state-1',
    ...overrides,
  };
}

async function consent(service: AiConnectOAuthService, requestId: string): Promise<string | null> {
  const consentToken = await service.issueConsentToken(requestId, USER.userId);
  return service.consent(requestId, USER, consentToken);
}

async function connect(service: AiConnectOAuthService) {
  const clientId = register(service);
  const authorize = await service.authorize(authorizeQuery(clientId));
  if (authorize.kind !== 'redirect') {
    throw new Error('expected redirect');
  }
  const requestId = new URL(authorize.url).searchParams.get('request')!;
  const redirect = await consent(service, requestId);
  const code = new URL(redirect!).searchParams.get('code')!;
  const token = await service.token({ grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: clientId, redirect_uri: REDIRECT_URI });
  return { clientId, requestId, redirect: redirect!, token };
}

describe('AiConnectOAuthHelper', () => {
  it('allows https redirects only to the allowed hosts and http only to loopback', () => {
    const hosts = AI_CONNECT_DEFAULT_REDIRECT_HOSTS;
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('https://claude.ai/api/mcp/auth_callback', hosts)).toBe(true);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('https://chatgpt.com/connector_platform_oauth_redirect', hosts)).toBe(true);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('https://evil.example/cb', hosts)).toBe(false);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('https://claude.ai.evil.example/cb', hosts)).toBe(false);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('http://claude.ai/cb', hosts)).toBe(false);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('http://localhost:3118/callback', hosts)).toBe(true);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('http://127.0.0.1:5000/cb', hosts)).toBe(true);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('https://claude.ai/cb#fragment', hosts)).toBe(false);
    expect(AiConnectOAuthHelper.isRedirectUriAllowed('not a url', hosts)).toBe(false);
  });

  it('reads the redirect hosts from the env, else the defaults', () => {
    expect(AiConnectOAuthHelper.parseRedirectHosts(' Example.com , *.foo.de ')).toEqual(['example.com', '*.foo.de']);
    expect(AiConnectOAuthHelper.parseRedirectHosts(undefined)).toEqual([...AI_CONNECT_DEFAULT_REDIRECT_HOSTS]);
    expect(AiConnectOAuthHelper.isHostAllowed('a.foo.de', ['*.foo.de'])).toBe(true);
    expect(AiConnectOAuthHelper.isHostAllowed('foo.de', ['*.foo.de'])).toBe(false);
  });

  it('round-trips client ids and rejects foreign ones', () => {
    const clientId = AiConnectOAuthHelper.encodeClientId({ clientName: 'Claude', redirectUris: [REDIRECT_URI] });
    expect(AiConnectOAuthHelper.decodeClientId(clientId)).toEqual({ clientName: 'Claude', redirectUris: [REDIRECT_URI] });
    expect(AiConnectOAuthHelper.decodeClientId('rmc_%%%')).toBeNull();
    expect(AiConnectOAuthHelper.decodeClientId('other')).toBeNull();
  });

  it('parses tokens with prefix, id and secret', () => {
    expect(AiConnectOAuthHelper.parseToken('rmai_abc.def', 'rmai_')).toEqual({ connectionId: 'abc', secret: 'def' });
    expect(AiConnectOAuthHelper.parseToken('rmai_abc.', 'rmai_')).toBeNull();
    expect(AiConnectOAuthHelper.parseToken('rmai_.def', 'rmai_')).toBeNull();
    expect(AiConnectOAuthHelper.parseToken('xyz', 'rmai_')).toBeNull();
  });

  it('reads bearer tokens and compares in constant time', () => {
    expect(AiConnectOAuthHelper.readBearerToken('Bearer abc')).toBe('abc');
    expect(AiConnectOAuthHelper.readBearerToken('bearer  abc ')).toBe('abc');
    expect(AiConnectOAuthHelper.readBearerToken('Basic abc')).toBeNull();
    expect(AiConnectOAuthHelper.constantTimeEquals('abc', 'abc')).toBe(true);
    expect(AiConnectOAuthHelper.constantTimeEquals('abc', 'abd')).toBe(false);
    expect(AiConnectOAuthHelper.constantTimeEquals('abc', 'ab')).toBe(false);
  });

  it('publishes metadata below the issuer', () => {
    const metadata = AiConnectOAuthHelper.buildAuthorizationServerMetadata(PUBLIC_URL + '/ai-connect');
    expect(metadata.issuer).toBe(PUBLIC_URL + '/ai-connect');
    expect(metadata.token_endpoint).toBe(PUBLIC_URL + '/ai-connect/token');
    expect(metadata.code_challenge_methods_supported).toEqual(['S256']);
    expect(AiConnectOAuthHelper.buildProtectedResourceMetadata(PUBLIC_URL + '/ai-connect', PUBLIC_URL + '/mcp', 'Rocket Meals')).toEqual(expect.objectContaining({ resource: PUBLIC_URL + '/mcp', authorization_servers: [PUBLIC_URL + '/ai-connect'] }));
    expect(AiConnectOAuthHelper.buildWwwAuthenticateHeader(PUBLIC_URL + '/ai-connect')).toContain('resource_metadata="' + PUBLIC_URL + '/ai-connect/.well-known/oauth-protected-resource"');
  });
});

describe('AiConnectOAuthService', () => {
  it('rejects registrations with redirect uris on foreign hosts', () => {
    const { service } = createService();
    const result = service.register({ client_name: 'Evil', redirect_uris: ['https://evil.example/cb'] });
    expect(result.status).toBe(400);
    expect(result.body['error']).toBe('invalid_redirect_uri');
  });

  it('runs the whole flow: register, authorize, consent, token, mcp auth', async () => {
    const { service, connections } = createService();
    const clientId = register(service);
    const authorize = await service.authorize(authorizeQuery(clientId));
    expect(authorize.kind).toBe('redirect');
    const consentUrl = new URL((authorize as { url: string }).url);
    expect(consentUrl.origin + consentUrl.pathname).toBe(CONSENT_URL);
    const requestId = consentUrl.searchParams.get('request')!;

    expect(await service.getRequestInfo(requestId)).toEqual({ clientName: 'Claude', redirectHost: 'claude.ai', redirectOrigin: 'https://claude.ai', redirectUri: REDIRECT_URI, tenant: null });

    const redirect = new URL((await consent(service, requestId))!);
    expect(redirect.origin + redirect.pathname).toBe(REDIRECT_URI);
    expect(redirect.searchParams.get('state')).toBe('state-1');
    expect(redirect.searchParams.get('iss')).toBe(PUBLIC_URL + '/ai-connect');
    // Zustimmen geht nur einmal.
    expect(await consent(service, requestId)).toBeNull();

    const token = await service.token({ grant_type: 'authorization_code', code: redirect.searchParams.get('code'), code_verifier: VERIFIER, client_id: clientId, redirect_uri: REDIRECT_URI });
    expect(token.status).toBe(200);
    const accessToken = token.body['access_token'] as string;
    expect(accessToken.startsWith('rmai_')).toBe(true);
    expect(token.body['refresh_token']).toMatch(/^rmair_/);

    const row = [...connections.rows.values()][0]!;
    expect(row).toMatchObject({ profile: 'profile-1', user: 'user-1', client_name: 'Claude', redirect_host: 'claude.ai' });
    // Gespeichert ist nur der Hash, nie das Token.
    expect(row.access_token_hash).not.toContain(accessToken.split('.')[1]);

    expect(await service.authenticate(accessToken)).toEqual({ connectionId: row.id, userId: 'user-1', profileId: 'profile-1' });
    expect(await service.authenticate(accessToken + 'x')).toBeNull();
    expect(await service.authenticate(null)).toBeNull();
  });

  it('accepts a code only once and only with the right PKCE verifier', async () => {
    const { service } = createService();
    const clientId = register(service);
    const authorize = (await service.authorize(authorizeQuery(clientId))) as { url: string };
    const redirect = new URL((await consent(service, new URL(authorize.url).searchParams.get('request')!))!);
    const code = redirect.searchParams.get('code');

    const wrongVerifier = await service.token({ grant_type: 'authorization_code', code, code_verifier: 'x'.repeat(43) });
    expect(wrongVerifier.body['error']).toBe('invalid_grant');
    // Der Code ist nach dem ersten Versuch verbraucht, auch wenn der fehlschlug.
    const retry = await service.token({ grant_type: 'authorization_code', code, code_verifier: VERIFIER });
    expect(retry.body['error']).toBe('invalid_grant');
  });

  it('refuses authorize requests without PKCE or with unregistered redirects', async () => {
    const { service } = createService();
    const clientId = register(service);
    const noPkce = await service.authorize(authorizeQuery(clientId, { code_challenge_method: 'plain' }));
    expect(noPkce.kind).toBe('redirect');
    expect(new URL((noPkce as { url: string }).url).searchParams.get('error')).toBe('invalid_request');

    const otherRedirect = await service.authorize(authorizeQuery(clientId, { redirect_uri: 'https://chatgpt.com/other' }));
    expect(otherRedirect).toMatchObject({ kind: 'error', status: 400 });

    const unknownClient = await service.authorize(authorizeQuery('rmc_unknown'));
    expect(unknownClient).toMatchObject({ kind: 'error', error: 'invalid_client' });
  });

  it('remembers the tenant of the MCP address for the consent page', async () => {
    const { service } = createService();
    const clientId = register(service);
    const fromResource = (await service.authorize(authorizeQuery(clientId, { resource: PUBLIC_URL + '/mcp?tenant=darmstadt' }))) as { url: string };
    expect((await service.getRequestInfo(new URL(fromResource.url).searchParams.get('request')!))?.tenant).toBe('darmstadt');
    const fromParam = (await service.authorize(authorizeQuery(clientId, { tenant: 'swosy' }))) as { url: string };
    expect((await service.getRequestInfo(new URL(fromParam.url).searchParams.get('request')!))?.tenant).toBe('swosy');
    const invalid = (await service.authorize(authorizeQuery(clientId, { tenant: '<x>' }))) as { url: string };
    expect((await service.getRequestInfo(new URL(invalid.url).searchParams.get('request')!))?.tenant).toBeNull();
    expect(AiConnectOAuthHelper.buildWwwAuthenticateHeader(PUBLIC_URL + '/ai-connect', undefined, 'darmstadt')).toContain('/.well-known/oauth-protected-resource?tenant=darmstadt"');
  });

  it('sends access_denied back when the user denies', async () => {
    const { service } = createService();
    const authorize = (await service.authorize(authorizeQuery(register(service)))) as { url: string };
    const requestId = new URL(authorize.url).searchParams.get('request')!;
    const consentToken = await service.issueConsentToken(requestId, USER.userId);
    const redirect = new URL((await service.deny(requestId, USER.userId, consentToken))!);
    expect(redirect.searchParams.get('error')).toBe('access_denied');
    expect(redirect.searchParams.get('state')).toBe('state-1');
  });

  it('needs the consent token of the same user, once', async () => {
    const { service } = createService();
    const authorize = (await service.authorize(authorizeQuery(register(service)))) as { url: string };
    const requestId = new URL(authorize.url).searchParams.get('request')!;
    // Ohne Token (fremdes Formular) passiert nichts.
    expect(await service.consent(requestId, USER, '')).toBeNull();
    const forOther = await service.issueConsentToken(requestId, 'user-2');
    expect(await service.consent(requestId, USER, forOther)).toBeNull();
    const wrong = await service.issueConsentToken(requestId, USER.userId);
    expect(await service.consent(requestId, USER, wrong + 'x')).toBeNull();
    // Die Anfrage selbst bleibt offen, mit einem gültigen Token klappt es.
    expect(await consent(service, requestId)).not.toBeNull();
  });

  it('expires access tokens and rotates refresh tokens', async () => {
    const { service, clock } = createService();
    const { token } = await connect(service);
    const accessToken = token.body['access_token'] as string;
    const refreshToken = token.body['refresh_token'] as string;

    clock.now = new Date(clock.now.getTime() + 61 * 60 * 1000);
    expect(await service.authenticate(accessToken)).toBeNull();

    const refreshed = await service.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
    expect(refreshed.status).toBe(200);
    expect(await service.authenticate(refreshed.body['access_token'] as string)).not.toBeNull();
    // Das alte Refresh Token gilt nach dem Tausch nicht mehr.
    expect((await service.token({ grant_type: 'refresh_token', refresh_token: refreshToken })).body['error']).toBe('invalid_grant');
  });

  it('disconnects when the connection row is deleted or the token is revoked', async () => {
    const { service, connections } = createService();
    const first = await connect(service);
    const accessToken = first.token.body['access_token'] as string;
    expect(await service.revoke({ token: first.token.body['refresh_token'] })).toEqual({ status: 200, body: {} });
    expect(connections.rows.size).toBe(0);
    expect(await service.authenticate(accessToken)).toBeNull();

    const second = await connect(service);
    connections.rows.clear();
    expect(await service.authenticate(second.token.body['access_token'] as string)).toBeNull();
    expect((await service.token({ grant_type: 'refresh_token', refresh_token: second.token.body['refresh_token'] })).body['error']).toBe('invalid_grant');
  });
});
