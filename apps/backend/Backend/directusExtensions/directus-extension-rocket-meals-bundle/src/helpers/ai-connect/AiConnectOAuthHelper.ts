import { AiConnectHelper } from 'repo-depkit-common';
import { Sha256Helper } from './Sha256Helper';

/**
 * Reine Hilfsfunktionen des OAuth-2.1-Servers von `ai-connect`, ohne Datenbank und ohne Express.
 *
 * - Client-Ids aus der dynamischen Registrierung (RFC 7591) sind zustandslos: Name und erlaubte
 *   Rücksprungadressen stecken base64url-kodiert in der Id selbst. Fälschen bringt nichts, weil jede
 *   Rücksprungadresse bei jeder Anfrage gegen die Liste erlaubter Hosts geprüft wird und der Nutzer
 *   den Host auf der Zustimmungsseite sieht.
 * - Rücksprung nur zu https auf erlaubten Hosts (Standard: Claude und ChatGPT) oder zu http auf
 *   `localhost`/`127.0.0.1`/`[::1]` (Desktop-Clients, RFC 8252).
 * - PKCE ist Pflicht, nur `S256`.
 */

/** Hosts, zu denen ohne weitere Einstellung zurückgeleitet werden darf. `*.` erlaubt Subdomains. */
export const AI_CONNECT_DEFAULT_REDIRECT_HOSTS: readonly string[] = ['claude.ai', 'claude.com', '*.claude.ai', '*.claude.com', 'chatgpt.com', '*.chatgpt.com', 'chat.openai.com', 'platform.openai.com'];

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const MAX_CLIENT_NAME_LENGTH = 100;
const MAX_REDIRECT_URIS = 10;

export type AiConnectClient = {
  clientName: string;
  redirectUris: string[];
};

export type AiConnectAuthorizationRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  scope: string;
  /** Tenant aus der MCP-Adresse (`resource`), nur für die Optik der Zustimmungsseite. */
  tenant: string | null;
};

export type ParsedToken = {
  connectionId: string;
  secret: string;
};

export class AiConnectOAuthHelper {
  /** Liest die Liste erlaubter Hosts aus einem Env-Wert (Komma-getrennt oder Array), sonst die Standardliste. */
  static parseRedirectHosts(raw: unknown): string[] {
    const entries = Array.isArray(raw) ? raw.map(String) : typeof raw === 'string' ? raw.split(',') : [];
    const hosts = entries.map(entry => entry.trim().toLowerCase()).filter(entry => entry.length > 0);
    return hosts.length > 0 ? hosts : [...AI_CONNECT_DEFAULT_REDIRECT_HOSTS];
  }

  static isHostAllowed(host: string, allowedHosts: readonly string[]): boolean {
    const lowerHost = host.toLowerCase();
    return allowedHosts.some(allowed => {
      if (allowed.startsWith('*.')) {
        const suffix = allowed.slice(1);
        return lowerHost.endsWith(suffix) && lowerHost.length > suffix.length;
      }
      return lowerHost === allowed;
    });
  }

  static parseUrl(value: unknown): URL | null {
    if (typeof value !== 'string' || value.length === 0) {
      return null;
    }
    try {
      return new URL(value);
    } catch {
      return null;
    }
  }

  static isRedirectUriAllowed(redirectUri: string, allowedHosts: readonly string[]): boolean {
    const url = AiConnectOAuthHelper.parseUrl(redirectUri);
    if (!url || url.hash || url.username || url.password) {
      return false;
    }
    if (url.protocol === 'http:') {
      return LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
    }
    return url.protocol === 'https:' && AiConnectOAuthHelper.isHostAllowed(url.hostname, allowedHosts);
  }

  /** Host für die Anzeige, z. B. `claude.ai` oder `localhost:3118`. */
  static getRedirectHost(redirectUri: string): string {
    return AiConnectOAuthHelper.parseUrl(redirectUri)?.host ?? '';
  }

  static encodeClientId(client: AiConnectClient): string {
    const payload = JSON.stringify({ n: client.clientName, r: client.redirectUris });
    return AiConnectHelper.CLIENT_ID_PREFIX + Buffer.from(payload, 'utf8').toString('base64url');
  }

  static decodeClientId(clientId: unknown): AiConnectClient | null {
    if (typeof clientId !== 'string' || !clientId.startsWith(AiConnectHelper.CLIENT_ID_PREFIX)) {
      return null;
    }
    try {
      const json = Buffer.from(clientId.slice(AiConnectHelper.CLIENT_ID_PREFIX.length), 'base64url').toString('utf8');
      const parsed = JSON.parse(json) as { n?: unknown; r?: unknown };
      if (typeof parsed.n !== 'string' || !Array.isArray(parsed.r) || !parsed.r.every(uri => typeof uri === 'string')) {
        return null;
      }
      return { clientName: parsed.n, redirectUris: parsed.r as string[] };
    } catch {
      return null;
    }
  }

  /**
   * Prüft eine Registrierung (RFC 7591) und gibt den Client zurück, oder eine Fehlermeldung im Sinne von
   * `invalid_redirect_uri` / `invalid_client_metadata`.
   */
  static validateRegistration(body: unknown, allowedHosts: readonly string[]): { client: AiConnectClient } | { error: string; description: string } {
    const metadata = (typeof body === 'object' && body !== null ? body : {}) as { client_name?: unknown; redirect_uris?: unknown };
    const redirectUris = Array.isArray(metadata.redirect_uris) ? metadata.redirect_uris.filter((uri): uri is string => typeof uri === 'string') : [];
    if (redirectUris.length === 0 || redirectUris.length > MAX_REDIRECT_URIS) {
      return { error: 'invalid_redirect_uri', description: 'redirect_uris must contain between 1 and ' + MAX_REDIRECT_URIS + ' entries.' };
    }
    const forbidden = redirectUris.find(uri => !AiConnectOAuthHelper.isRedirectUriAllowed(uri, allowedHosts));
    if (forbidden) {
      return { error: 'invalid_redirect_uri', description: 'redirect_uri not allowed: ' + forbidden };
    }
    const rawName = typeof metadata.client_name === 'string' ? metadata.client_name.trim() : '';
    const clientName = (rawName || AiConnectOAuthHelper.getRedirectHost(redirectUris[0]!)).slice(0, MAX_CLIENT_NAME_LENGTH);
    return { client: { clientName, redirectUris } };
  }

  /**
   * Prüft die Parameter von `/authorize`. Ist die Rücksprungadresse ungültig, darf laut RFC 6749 nicht
   * dorthin zurückgeleitet werden (`redirect: false`). Andere Fehler gehen an den Client zurück.
   */
  static validateAuthorizationRequest(query: Record<string, unknown>, allowedHosts: readonly string[]): { request: AiConnectAuthorizationRequest } | { error: string; description: string; redirectUri: string | null; state: string | null } {
    const read = (key: string): string | null => {
      const value = query[key];
      return typeof value === 'string' && value.length > 0 ? value : null;
    };
    const state = read('state');
    const clientId = read('client_id');
    const client = AiConnectOAuthHelper.decodeClientId(clientId);
    if (!client || !clientId) {
      return { error: 'invalid_client', description: 'Unknown client_id. Register first.', redirectUri: null, state };
    }
    const requestedRedirect = read('redirect_uri');
    const redirectUri = requestedRedirect ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : null);
    if (!redirectUri || !client.redirectUris.includes(redirectUri) || !AiConnectOAuthHelper.isRedirectUriAllowed(redirectUri, allowedHosts)) {
      return { error: 'invalid_request', description: 'redirect_uri is missing or not registered for this client.', redirectUri: null, state };
    }
    if (read('response_type') !== 'code') {
      return { error: 'unsupported_response_type', description: 'Only response_type=code is supported.', redirectUri, state };
    }
    const codeChallenge = read('code_challenge');
    if (!codeChallenge || read('code_challenge_method') !== 'S256') {
      return { error: 'invalid_request', description: 'PKCE with code_challenge_method=S256 is required.', redirectUri, state };
    }
    const tenant = AiConnectHelper.parseTenantFromUrl(query['resource']) ?? AiConnectHelper.normalizeTenant(query[AiConnectHelper.TENANT_PARAM]);
    return { request: { clientId, clientName: client.clientName, redirectUri, codeChallenge, state, scope: AiConnectHelper.SCOPE_ACCOUNT, tenant } };
  }

  static verifyPkce(codeVerifier: unknown, codeChallenge: string): boolean {
    if (typeof codeVerifier !== 'string' || codeVerifier.length < 43 || codeVerifier.length > 128) {
      return false;
    }
    return Sha256Helper.base64Url(codeVerifier) === codeChallenge;
  }

  /** Hängt Parameter an eine Rücksprungadresse, bestehende Query-Parameter bleiben. */
  static buildRedirectUrl(redirectUri: string, params: Record<string, string | null | undefined>): string {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) {
      if (value !== null && value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  }

  static buildToken(prefix: string, connectionId: string, secret: string): string {
    return prefix + connectionId + '.' + secret;
  }

  static parseToken(token: unknown, prefix: string): ParsedToken | null {
    if (typeof token !== 'string' || !token.startsWith(prefix)) {
      return null;
    }
    const rest = token.slice(prefix.length);
    const separator = rest.indexOf('.');
    if (separator <= 0 || separator === rest.length - 1) {
      return null;
    }
    return { connectionId: rest.slice(0, separator), secret: rest.slice(separator + 1) };
  }

  static hashSecret(secret: string): string {
    return Sha256Helper.hex(secret);
  }

  /** Vergleich in konstanter Zeit, damit die Antwortzeit nichts über den Hash verrät. */
  static constantTimeEquals(a: string, b: string): boolean {
    if (a.length !== b.length) {
      return false;
    }
    const difference = [...a].reduce((acc, char, index) => acc | (char.charCodeAt(0) ^ b.charCodeAt(index)), 0);
    return difference === 0;
  }

  /** Liest `Authorization: Bearer <token>`. */
  static readBearerToken(authorizationHeader: unknown): string | null {
    if (typeof authorizationHeader !== 'string') {
      return null;
    }
    const parts = authorizationHeader
      .trim()
      .split(' ')
      .filter(part => part.length > 0);
    return parts.length === 2 && parts[0]!.toLowerCase() === 'bearer' ? parts[1]! : null;
  }

  /** Metadaten des MCP-Servers `resource` (RFC 9728), dessen Tokens der OAuth-Server unter `baseUrl` ausstellt. */
  static buildProtectedResourceMetadata(baseUrl: string, resource: string, resourceName: string) {
    return {
      resource,
      authorization_servers: [baseUrl],
      scopes_supported: [AiConnectHelper.SCOPE_ACCOUNT],
      bearer_methods_supported: ['header'],
      resource_name: resourceName,
    };
  }

  static buildAuthorizationServerMetadata(baseUrl: string) {
    return {
      issuer: baseUrl,
      authorization_endpoint: baseUrl + AiConnectHelper.AUTHORIZE_SUB_PATH,
      token_endpoint: baseUrl + AiConnectHelper.TOKEN_SUB_PATH,
      registration_endpoint: baseUrl + AiConnectHelper.REGISTER_SUB_PATH,
      revocation_endpoint: baseUrl + AiConnectHelper.REVOKE_SUB_PATH,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [AiConnectHelper.SCOPE_ACCOUNT],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: false,
    };
  }

  static buildWwwAuthenticateHeader(baseUrl: string, error?: string, tenant?: string | null): string {
    const alias = AiConnectHelper.normalizeTenant(tenant);
    const tenantQuery = alias ? '?' + AiConnectHelper.TENANT_PARAM + '=' + encodeURIComponent(alias) : '';
    const parts = ['resource_metadata="' + baseUrl + '/.well-known/oauth-protected-resource' + tenantQuery + '"', 'scope="' + AiConnectHelper.SCOPE_ACCOUNT + '"'];
    if (error) {
      parts.push('error="' + error + '"');
    }
    return 'Bearer ' + parts.join(', ');
  }
}
