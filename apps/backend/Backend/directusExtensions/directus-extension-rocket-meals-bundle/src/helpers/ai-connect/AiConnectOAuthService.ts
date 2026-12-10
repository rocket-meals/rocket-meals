import { AiConnectHelper } from 'repo-depkit-common';
import { KeyValueStore } from '../RedisHelper';
import { AiConnectAuthorizationRequest, AiConnectOAuthHelper } from './AiConnectOAuthHelper';

/**
 * Der zustandsbehaftete Teil des OAuth-Servers von `ai-connect`: offene Anfragen, Codes und Tokens.
 *
 * - Offene Anfragen (zwischen `/authorize` und der Zustimmung in der App) und Autorisierungscodes
 *   liegen kurz im {@link KeyValueStore} (Redis, sonst Speicher des Prozesses).
 * - Jede erteilte Zustimmung ist eine Zeile in `ai_connections`. Gespeichert werden nur Hashes der
 *   Token-Geheimnisse. Ein Token hat die Form `<Präfix><Verbindungs-Id>.<Geheimnis>`, so findet der
 *   Server die Zeile ohne Index auf dem Hash.
 * - Refresh Tokens rotieren: Jeder Refresh macht das alte ungültig.
 * - Wer die Zeile löscht (der Nutzer in der App, ein Admin in Directus, Kontolöschung per Cascade),
 *   trennt die Verbindung sofort.
 *
 * Datenbank, Zufall und Uhr kommen von außen ({@link AiConnectServiceDeps}), damit der ganze Ablauf
 * ohne Directus testbar ist.
 */

export type AiConnectionRecord = {
  id: string;
  profile: string;
  user: string;
  access_token_hash: string | null;
  access_token_expires: string | null;
  refresh_token_hash: string | null;
  refresh_token_expires: string | null;
  date_last_used: string | null;
};

export type AiConnectionCreate = {
  profile: string;
  user: string;
  client_id: string;
  client_name: string;
  redirect_host: string;
  scope: string;
};

export type AiConnectionTokenFields = Pick<AiConnectionRecord, 'access_token_hash' | 'access_token_expires' | 'refresh_token_hash' | 'refresh_token_expires'>;

export interface AiConnectionRepository {
  create(data: AiConnectionCreate): Promise<string>;
  findById(id: string): Promise<AiConnectionRecord | null>;
  update(id: string, data: Partial<AiConnectionTokenFields & { date_last_used: string }>): Promise<void>;
  delete(id: string): Promise<void>;
}

export type AiConnectServiceDeps = {
  store: KeyValueStore;
  connections: AiConnectionRepository;
  randomString: (length: number) => Promise<string>;
  now: () => Date;
  /** Adresse des Backends (`PUBLIC_URL`). */
  publicUrl: string;
  allowedRedirectHosts: readonly string[];
};

/** Was die Zustimmungsseite über eine offene Anfrage anzeigt. */
export type AiConnectRequestInfo = {
  /** Name, unter dem sich der Assistent registriert hat. Kommt vom Assistenten, nicht von uns geprüft. */
  clientName: string;
  /** Host der Rücksprungadresse, z. B. `claude.ai`. Den zeigt die Seite groß an, er ist geprüft. */
  redirectHost: string;
  /** Origin der Rücksprungadresse, für `form-action` der Seite. */
  redirectOrigin: string;
  /** Die ganze Rücksprungadresse, die Seite zeigt sie an. */
  redirectUri: string;
  /** Tenant aus der MCP-Adresse, für Name, Logo und Farbe. */
  tenant: string | null;
};

export type AiConnectUser = {
  userId: string;
  profileId: string;
};

export type AiConnectAuthenticated = {
  connectionId: string;
  userId: string;
  profileId: string;
};

export type OAuthJsonResult = { status: number; body: Record<string, unknown> };

export type AuthorizeResult = { kind: 'redirect'; url: string } | { kind: 'error'; status: number; error: string; description: string };

type StoredAuthorizationCode = AiConnectAuthorizationRequest & AiConnectUser;

const REQUEST_PREFIX = 'ai_connect_request_';
const CODE_PREFIX = 'ai_connect_code_';
const CONSENT_TOKEN_PREFIX = 'ai_connect_consent_';
const CONSENT_TOKEN_LENGTH = 32;

const REQUEST_TTL_MS = 15 * 60 * 1000;
const CODE_TTL_MS = 2 * 60 * 1000;
const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** `date_last_used` wird höchstens so oft geschrieben, nicht bei jedem MCP-Aufruf. */
const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;

const REQUEST_ID_LENGTH = 32;
const CODE_LENGTH = 48;
const SECRET_LENGTH = 48;

function oauthError(status: number, error: string, description: string): OAuthJsonResult {
  return { status, body: { error, error_description: description } };
}

export class AiConnectOAuthService {
  constructor(private readonly deps: AiConnectServiceDeps) {}

  /** Adresse des Backends (`PUBLIC_URL`). */
  get publicUrl(): string {
    return this.deps.publicUrl;
  }

  get baseUrl(): string {
    return AiConnectHelper.buildBaseUrl(this.deps.publicUrl);
  }

  /** Die Zustimmungsseite, die das Backend selbst ausliefert. */
  get consentPageUrl(): string {
    return this.baseUrl + AiConnectHelper.CONSENT_PAGE_SUB_PATH;
  }

  register(body: unknown): OAuthJsonResult {
    const result = AiConnectOAuthHelper.validateRegistration(body, this.deps.allowedRedirectHosts);
    if ('error' in result) {
      return oauthError(400, result.error, result.description);
    }
    return {
      status: 201,
      body: {
        client_id: AiConnectOAuthHelper.encodeClientId(result.client),
        client_id_issued_at: Math.floor(this.deps.now().getTime() / 1000),
        client_name: result.client.clientName,
        redirect_uris: result.client.redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: AiConnectHelper.SCOPE_ACCOUNT,
      },
    };
  }

  /** `/authorize`: merkt sich die Anfrage und schickt den Nutzer zur Zustimmungsseite. */
  async authorize(query: Record<string, unknown>): Promise<AuthorizeResult> {
    const result = AiConnectOAuthHelper.validateAuthorizationRequest(query, this.deps.allowedRedirectHosts);
    if ('error' in result) {
      if (result.redirectUri) {
        return { kind: 'redirect', url: this.buildErrorRedirect(result.redirectUri, result.error, result.description, result.state) };
      }
      return { kind: 'error', status: 400, error: result.error, description: result.description };
    }
    const requestId = await this.deps.randomString(REQUEST_ID_LENGTH);
    await this.deps.store.set({ key: REQUEST_PREFIX + requestId, value: JSON.stringify(result.request), ttlMs: REQUEST_TTL_MS });
    return { kind: 'redirect', url: AiConnectHelper.buildConsentPageUrl(this.consentPageUrl, requestId) };
  }

  async getRequestInfo(requestId: string): Promise<AiConnectRequestInfo | null> {
    const request = await this.readRequest(requestId);
    if (!request) {
      return null;
    }
    return { clientName: request.clientName, redirectHost: AiConnectOAuthHelper.getRedirectHost(request.redirectUri), redirectOrigin: new URL(request.redirectUri).origin, redirectUri: request.redirectUri, tenant: request.tenant ?? null };
  }

  /**
   * Schutz gegen untergeschobene Zustimmung (CSRF): Die Seite bekommt für genau diese Anfrage und diesen
   * Nutzer ein Einmal-Token, das ein fremdes Formular nicht kennen kann.
   */
  async issueConsentToken(requestId: string, userId: string): Promise<string> {
    const token = await this.deps.randomString(CONSENT_TOKEN_LENGTH);
    await this.deps.store.set({ key: CONSENT_TOKEN_PREFIX + requestId, value: JSON.stringify({ token, userId }), ttlMs: REQUEST_TTL_MS });
    return token;
  }

  private async takeConsentToken(requestId: string, userId: string, token: string): Promise<boolean> {
    const raw = await this.deps.store.get(CONSENT_TOKEN_PREFIX + requestId);
    await this.deps.store.del(CONSENT_TOKEN_PREFIX + requestId);
    if (!raw || token.length === 0) {
      return false;
    }
    const stored = JSON.parse(raw) as { token: string; userId: string };
    return stored.userId === userId && AiConnectOAuthHelper.constantTimeEquals(stored.token, token);
  }

  /** Der Nutzer hat auf der Zustimmungsseite zugestimmt: Code erzeugen, Rücksprungadresse zurückgeben. */
  async consent(requestId: string, user: AiConnectUser, consentToken: string): Promise<string | null> {
    if (!(await this.takeConsentToken(requestId, user.userId, consentToken))) {
      return null;
    }
    const request = await this.takeRequest(requestId);
    if (!request) {
      return null;
    }
    const code = await this.deps.randomString(CODE_LENGTH);
    const stored: StoredAuthorizationCode = { ...request, ...user };
    await this.deps.store.set({ key: CODE_PREFIX + code, value: JSON.stringify(stored), ttlMs: CODE_TTL_MS });
    return AiConnectOAuthHelper.buildRedirectUrl(request.redirectUri, { code, state: request.state, iss: this.baseUrl });
  }

  async deny(requestId: string, userId: string, consentToken: string): Promise<string | null> {
    if (!(await this.takeConsentToken(requestId, userId, consentToken))) {
      return null;
    }
    const request = await this.takeRequest(requestId);
    if (!request) {
      return null;
    }
    return this.buildErrorRedirect(request.redirectUri, 'access_denied', 'The user denied the request.', request.state);
  }

  async token(body: Record<string, unknown>): Promise<OAuthJsonResult> {
    const grantType = body['grant_type'];
    if (grantType === 'authorization_code') {
      return this.exchangeCode(body);
    }
    if (grantType === 'refresh_token') {
      return this.refresh(body);
    }
    return oauthError(400, 'unsupported_grant_type', 'Only authorization_code and refresh_token are supported.');
  }

  /** RFC 7009: Antwortet immer mit 200, auch für unbekannte Tokens. */
  async revoke(body: Record<string, unknown>): Promise<OAuthJsonResult> {
    const parsed = AiConnectOAuthHelper.parseToken(body['token'], AiConnectHelper.REFRESH_TOKEN_PREFIX) ?? AiConnectOAuthHelper.parseToken(body['token'], AiConnectHelper.ACCESS_TOKEN_PREFIX);
    if (parsed) {
      const connection = await this.deps.connections.findById(parsed.connectionId);
      const hash = AiConnectOAuthHelper.hashSecret(parsed.secret);
      if (connection && (this.hashMatches(connection.refresh_token_hash, hash) || this.hashMatches(connection.access_token_hash, hash))) {
        await this.deps.connections.delete(connection.id);
      }
    }
    return { status: 200, body: {} };
  }

  /** Prüft das Bearer-Token einer MCP-Anfrage. `null` heißt: 401 mit `WWW-Authenticate`. */
  async authenticate(token: string | null): Promise<AiConnectAuthenticated | null> {
    const parsed = AiConnectOAuthHelper.parseToken(token, AiConnectHelper.ACCESS_TOKEN_PREFIX);
    if (!parsed) {
      return null;
    }
    const connection = await this.deps.connections.findById(parsed.connectionId);
    const now = this.deps.now();
    if (!connection || !this.hashMatches(connection.access_token_hash, AiConnectOAuthHelper.hashSecret(parsed.secret)) || this.isExpired(connection.access_token_expires, now)) {
      return null;
    }
    const lastUsed = connection.date_last_used ? new Date(connection.date_last_used).getTime() : 0;
    if (now.getTime() - lastUsed > LAST_USED_WRITE_INTERVAL_MS) {
      await this.deps.connections.update(connection.id, { date_last_used: now.toISOString() });
    }
    return { connectionId: connection.id, userId: connection.user, profileId: connection.profile };
  }

  private async exchangeCode(body: Record<string, unknown>): Promise<OAuthJsonResult> {
    const code = body['code'];
    if (typeof code !== 'string' || code.length === 0) {
      return oauthError(400, 'invalid_request', 'code is missing.');
    }
    const raw = await this.deps.store.get(CODE_PREFIX + code);
    // Ein Code gilt genau einmal (RFC 6749 4.1.2).
    await this.deps.store.del(CODE_PREFIX + code);
    if (!raw) {
      return oauthError(400, 'invalid_grant', 'The code is unknown, expired or already used.');
    }
    const stored = JSON.parse(raw) as StoredAuthorizationCode;
    if (body['client_id'] !== undefined && body['client_id'] !== stored.clientId) {
      return oauthError(400, 'invalid_grant', 'The code was issued to another client.');
    }
    if (body['redirect_uri'] !== undefined && body['redirect_uri'] !== stored.redirectUri) {
      return oauthError(400, 'invalid_grant', 'redirect_uri does not match.');
    }
    if (!AiConnectOAuthHelper.verifyPkce(body['code_verifier'], stored.codeChallenge)) {
      return oauthError(400, 'invalid_grant', 'PKCE verification failed.');
    }
    const connectionId = await this.deps.connections.create({
      profile: stored.profileId,
      user: stored.userId,
      client_id: stored.clientId,
      client_name: stored.clientName,
      redirect_host: AiConnectOAuthHelper.getRedirectHost(stored.redirectUri),
      scope: stored.scope,
    });
    return this.issueTokens(connectionId, stored.scope);
  }

  private async refresh(body: Record<string, unknown>): Promise<OAuthJsonResult> {
    const parsed = AiConnectOAuthHelper.parseToken(body['refresh_token'], AiConnectHelper.REFRESH_TOKEN_PREFIX);
    if (!parsed) {
      return oauthError(400, 'invalid_grant', 'Unknown refresh_token.');
    }
    const connection = await this.deps.connections.findById(parsed.connectionId);
    if (!connection || !this.hashMatches(connection.refresh_token_hash, AiConnectOAuthHelper.hashSecret(parsed.secret)) || this.isExpired(connection.refresh_token_expires, this.deps.now())) {
      return oauthError(400, 'invalid_grant', 'The refresh_token is invalid, expired or the connection was removed.');
    }
    return this.issueTokens(connection.id, AiConnectHelper.SCOPE_ACCOUNT);
  }

  private async issueTokens(connectionId: string, scope: string): Promise<OAuthJsonResult> {
    const accessSecret = await this.deps.randomString(SECRET_LENGTH);
    const refreshSecret = await this.deps.randomString(SECRET_LENGTH);
    const now = this.deps.now().getTime();
    await this.deps.connections.update(connectionId, {
      access_token_hash: AiConnectOAuthHelper.hashSecret(accessSecret),
      access_token_expires: new Date(now + ACCESS_TOKEN_TTL_MS).toISOString(),
      refresh_token_hash: AiConnectOAuthHelper.hashSecret(refreshSecret),
      refresh_token_expires: new Date(now + REFRESH_TOKEN_TTL_MS).toISOString(),
    });
    return {
      status: 200,
      body: {
        access_token: AiConnectOAuthHelper.buildToken(AiConnectHelper.ACCESS_TOKEN_PREFIX, connectionId, accessSecret),
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_MS / 1000,
        refresh_token: AiConnectOAuthHelper.buildToken(AiConnectHelper.REFRESH_TOKEN_PREFIX, connectionId, refreshSecret),
        scope,
      },
    };
  }

  private async readRequest(requestId: string): Promise<AiConnectAuthorizationRequest | null> {
    if (!requestId) {
      return null;
    }
    const raw = await this.deps.store.get(REQUEST_PREFIX + requestId);
    return raw ? (JSON.parse(raw) as AiConnectAuthorizationRequest) : null;
  }

  /** Liest die Anfrage und löscht sie: Zustimmen oder Ablehnen geht nur einmal. */
  private async takeRequest(requestId: string): Promise<AiConnectAuthorizationRequest | null> {
    const request = await this.readRequest(requestId);
    if (request) {
      await this.deps.store.del(REQUEST_PREFIX + requestId);
    }
    return request;
  }

  private buildErrorRedirect(redirectUri: string, error: string, description: string, state: string | null): string {
    return AiConnectOAuthHelper.buildRedirectUrl(redirectUri, { error, error_description: description, state, iss: this.baseUrl });
  }

  private hashMatches(storedHash: string | null, hash: string): boolean {
    return !!storedHash && AiConnectOAuthHelper.constantTimeEquals(storedHash, hash);
  }

  private isExpired(expires: string | null, now: Date): boolean {
    return !expires || new Date(expires).getTime() <= now.getTime();
  }
}
