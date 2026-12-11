/**
 * ai-connect-endpoint – KI-Assistenten (Claude, ChatGPT, …) mit dem eigenen Konto verbinden.
 *
 * Eigener OAuth-2.1-Server unter `<PUBLIC_URL>/ai-connect` für den eingebauten MCP-Server von Directus
 * (`<PUBLIC_URL>/mcp`), der OAuth erst ab Directus 12 kann (und wir bleiben bei 11). Die Tokens nimmt
 * `ai-connect-auth-hook` an. Ablauf und Gründe stehen in `packages/common/src/AiConnectHelper.ts`.
 *
 * Routen (alle unter `/ai-connect`):
 * - `GET  /.well-known/oauth-protected-resource`   Metadaten zu `<PUBLIC_URL>/mcp` (RFC 9728), mit `?tenant=` zu `<PUBLIC_URL>/mcp?tenant=…`
 * - `GET  /.well-known/oauth-authorization-server` Metadaten des OAuth-Servers (RFC 8414), auch als `openid-configuration`
 * - `POST /register`   Dynamische Registrierung (RFC 7591), zustandslos
 * - `GET  /authorize`  Startet die Anmeldung, leitet zur Zustimmungsseite
 * - `GET  /consent-page?request=<id>` Zustimmungsseite als HTML. Ohne Sitzung zeigt sie die SSO-Anbieter aus
 *   `AUTH_PROVIDERS`, die nach der Anmeldung (Sitzungsmodus, Cookie auf dem Backend) hierher zurückleiten.
 * - `POST /login`      Anmeldung mit E-Mail und Passwort (Formular der Seite), setzt das Sitzungs-Cookie von Directus
 * - `POST /consent`    Zustimmung (Formular der Seite), leitet mit Code zum Assistenten zurück
 * - `POST /deny`       Ablehnung (Formular der Seite), leitet mit `access_denied` zurück
 * - `POST /token`      Code bzw. Refresh Token gegen Tokens tauschen
 * - `POST /revoke`     Token widerrufen (RFC 7009), löscht die Verbindung
 *
 * Env:
 * - `AI_CONNECT_REDIRECT_HOSTS` Optional: erlaubte Rücksprung-Hosts, Komma-getrennt, `*.` für Subdomains.
 *   Standard sind Claude und ChatGPT, dazu immer `localhost` per http.
 */

import { defineEndpoint } from '@directus/extensions-sdk';
import { AiConnectHelper, CollectionNames, RelationHelper, ServerHelper } from 'repo-depkit-common';
import { ApiContext } from '../helpers/ApiContext';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { SharedStore } from '../helpers/RedisHelper';
import { AiConnectOAuthHelper } from '../helpers/ai-connect/AiConnectOAuthHelper';
import { AiConnectBranding, AiConnectConsentPage, AiConnectConsentPageState, AiConnectLoginError } from '../helpers/ai-connect/AiConnectConsentPage';
import { AiConnectOAuthService, OAuthJsonResult } from '../helpers/ai-connect/AiConnectOAuthService';
import { AiConnectServiceFactory } from '../helpers/ai-connect/AiConnectServiceFactory';

const ENDPOINT_NAME = AiConnectHelper.ENDPOINT_ID;
const MAX_FORM_BODY_BYTES = 64 * 1024;

/** Liest einen `application/x-www-form-urlencoded`-Body. Directus parst von sich aus nur JSON. */
async function readBody(req: any): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
    return req.body as Record<string, unknown>;
  }
  const contentType = String(req.headers?.['content-type'] ?? '');
  if (!contentType.includes('application/x-www-form-urlencoded') || req.readableEnded) {
    return {};
  }
  const chunks: Buffer[] = [];
  const state = { size: 0 };
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    state.size += buffer.length;
    if (state.size > MAX_FORM_BODY_BYTES) {
      throw new Error('Form body too large');
    }
    chunks.push(buffer);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}

function sendOAuthJson(res: any, result: OAuthJsonResult) {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  return res.status(result.status).json(result.body);
}

/** Nach einer Weiterleitung von einer fremden Seite (Assistent, SSO) schickt der Browser das `SameSite=Strict`-Cookie der Sitzung nicht mit. Ein Sprung auf derselben Seite holt es nach. */
/** Der Teil des `AuthenticationService` von Directus, den die Anmeldung braucht. Er steht in `services`, aber nicht in deren Typen. */
type DirectusAuthenticationServiceConstructor = new (options: { accountability: Record<string, unknown>; schema: unknown }) => {
  login(provider: string, payload: Record<string, unknown>, options: { session: boolean; otp?: string }): Promise<{ accessToken: string }>;
};

const SESSION_CHECK_PARAM = 'checked';
const DEFAULT_LOGIN_STALL_MS = 500;

function sendConsentPage(req: any, res: any, state: AiConnectConsentPageState) {
  const page = AiConnectConsentPage.render(state, AiConnectConsentPage.resolveLanguage(req.headers?.['accept-language']));
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Content-Security-Policy', page.contentSecurityPolicy);
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Frame-Options', 'DENY');
  return res.status(page.status).send(page.html);
}

/** Eine leere Seite, die sofort dieselbe Adresse noch einmal lädt, diesmal als Navigation von der eigenen Seite. */
function sendSessionCheckHop(res: any, url: string) {
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  const escaped = url.replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
  return res.status(200).send('<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=' + escaped + '"></head><body></body></html>');
}

function consentPageUrlFor(service: AiConnectOAuthService, requestId: string): string {
  return AiConnectHelper.buildConsentPageUrl(service.consentPageUrl, requestId);
}

function withSessionCheck(url: string): string {
  return url + (url.includes('?') ? '&' : '?') + SESSION_CHECK_PARAM + '=1';
}

async function readUser(myDatabaseHelper: MyDatabaseHelper, userId: string): Promise<{ profileId: string | null; accountLabel: string | null }> {
  const users = await myDatabaseHelper.getUsersHelper().readByQuery({ filter: { id: { _eq: userId } }, fields: ['profile', 'email', 'first_name', 'last_name'], limit: 1 });
  const user = users[0];
  const name = [user?.first_name, user?.last_name].filter(part => !!part).join(' ');
  return { profileId: RelationHelper.getId(user?.profile) ?? null, accountLabel: user?.email || name || null };
}

async function readProfileOfUser(myDatabaseHelper: MyDatabaseHelper, userId: string): Promise<string | null> {
  return (await readUser(myDatabaseHelper, userId)).profileId;
}

type ProjectBrandingFields = { project_name?: string | null; project_logo?: unknown; project_color?: string | null };

/**
 * Name, Logo und Farbe wie in der App: zuerst die App-Einstellungen des Tenants (`?tenant=` der MCP-Adresse),
 * dann die des Servers, zuletzt die Directus-Einstellungen. Logos sind ohne Anmeldung abrufbar, die App lädt sie
 * schon vor dem Login.
 */
async function readBranding(apiContext: ApiContext, publicUrl: string, tenant: string | null = null): Promise<AiConnectBranding> {
  const fields = ['project_name', 'project_logo', 'project_color'];
  const sources: ProjectBrandingFields[] = [];
  const myDatabaseHelper = new MyDatabaseHelper(apiContext);
  try {
    if (tenant) {
      const rows = await myDatabaseHelper.getAppSettingsHelper().getTenantAppSettings({ fields: [...fields, 'tenant.name'], filter: { tenant: { alias: { _eq: tenant } } } });
      const row = rows[0] as (ProjectBrandingFields & { tenant?: { name?: string | null } | string | null }) | undefined;
      if (row) {
        const tenantName = typeof row.tenant === 'object' ? row.tenant?.name : null;
        sources.push({ ...row, project_name: row.project_name || tenantName || null });
      }
    }
    const serverRow = await myDatabaseHelper.getAppSettingsHelper().getAppSettings();
    if (serverRow) {
      sources.push(serverRow as ProjectBrandingFields);
    }
  } catch (error) {
    console.error(ENDPOINT_NAME + ': could not read the app settings', error);
  }
  try {
    const settings = await apiContext
      .database(CollectionNames.DIRECTUS_SETTINGS)
      .select(...fields)
      .first();
    if (settings) {
      sources.push(settings as ProjectBrandingFields);
    }
  } catch (error) {
    console.error(ENDPOINT_NAME + ': could not read the project settings', error);
  }
  const name = sources.map(source => source.project_name).find(value => !!value);
  const logo = sources.map(source => RelationHelper.getId(source.project_logo as string | { id: string } | null | undefined)).find(value => !!value);
  const color = sources.map(source => source.project_color).find(value => !!value);
  return {
    appName: name || 'Rocket Meals',
    logoUrl: logo ? publicUrl + '/assets/' + encodeURIComponent(String(logo)) : null,
    color: color ?? null,
  };
}

/** `1d`, `15m`, `7200` (Millisekunden) wie `SESSION_COOKIE_TTL` von Directus. */
function parseDurationMs(value: unknown, fallbackMs: number): number {
  const match = /^(\d+)\s*(ms|s|m|h|d|w)?$/.exec(String(value ?? '').trim());
  if (!match) {
    return fallbackMs;
  }
  const factors: Record<string, number> = { ms: 1, s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000, w: 7 * 24 * 60 * 60 * 1000 };
  return Number.parseInt(match[1] ?? '0', 10) * factors[match[2] ?? 'ms']!;
}

/** Dieselben Cookie-Optionen wie `SESSION_COOKIE_OPTIONS` von Directus, damit die Sitzung überall gilt. */
function getSessionCookie(env: Record<string, unknown>): { name: string; options: Record<string, unknown> } {
  const sameSite = String(env['SESSION_COOKIE_SAME_SITE'] || 'strict');
  const secure = env['SESSION_COOKIE_SECURE'];
  return {
    name: String(env['SESSION_COOKIE_NAME'] || 'directus_session_token'),
    options: {
      httpOnly: true,
      domain: env['SESSION_COOKIE_DOMAIN'] || undefined,
      maxAge: parseDurationMs(env['SESSION_COOKIE_TTL'], 24 * 60 * 60 * 1000),
      secure: secure === true || String(secure).toLowerCase() === 'true',
      sameSite,
    },
  };
}

function readLoginError(error: unknown): AiConnectLoginError {
  const code = (error as { code?: string } | null)?.code;
  return code === 'INVALID_OTP' ? 'otp' : 'invalid';
}

async function stallUntil(startMs: number, env: Record<string, unknown>) {
  const remaining = parseDurationMs(env['LOGIN_STALL_TIME'], DEFAULT_LOGIN_STALL_MS) - (Date.now() - startMs);
  if (remaining > 0) {
    await new Promise(resolve => setTimeout(resolve, remaining));
  }
}

export default defineEndpoint({
  id: ENDPOINT_NAME,
  handler: (router, apiContext: ApiContext) => {
    const store = new SharedStore(apiContext.env as Record<string, unknown>);

    const createContext = () => AiConnectServiceFactory.create(apiContext, store);

    const handle = (name: string, fn: (req: any, res: any) => Promise<unknown>) => async (req: any, res: any) => {
      try {
        return await fn(req, res);
      } catch (error) {
        console.error(ENDPOINT_NAME + ': ' + name + ' failed', error);
        return res.status(500).json({ error: 'server_error', error_description: 'Internal error.' });
      }
    };

    /** Mit `?tenant=` nennt die Ressource dieselbe Adresse, die der Nutzer eingetragen hat (`<Backend>/mcp?tenant=…`). */
    const sendProtectedResourceMetadata = (req: any, res: any) => {
      const { service } = createContext();
      res.set('Access-Control-Allow-Origin', '*');
      const tenant = AiConnectHelper.normalizeTenant(req.query?.[AiConnectHelper.TENANT_PARAM]);
      return res.json(AiConnectOAuthHelper.buildProtectedResourceMetadata(service.baseUrl, AiConnectHelper.buildMcpServerUrl(service.publicUrl, tenant), 'Rocket Meals'));
    };
    const sendAuthorizationServerMetadata = (_req: any, res: any) => {
      const { service } = createContext();
      res.set('Access-Control-Allow-Origin', '*');
      return res.json(AiConnectOAuthHelper.buildAuthorizationServerMetadata(service.baseUrl));
    };

    router.get('/.well-known/oauth-protected-resource', sendProtectedResourceMetadata);
    router.get('/.well-known/oauth-authorization-server', sendAuthorizationServerMetadata);
    router.get('/.well-known/openid-configuration', sendAuthorizationServerMetadata);

    router.post(
      AiConnectHelper.REGISTER_SUB_PATH,
      handle('register', async (req, res) => sendOAuthJson(res, createContext().service.register(await readBody(req))))
    );

    router.get(
      AiConnectHelper.AUTHORIZE_SUB_PATH,
      handle('authorize', async (req, res) => {
        const result = await createContext().service.authorize(req.query ?? {});
        if (result.kind === 'redirect') {
          return res.redirect(302, result.url);
        }
        res.set('Content-Type', 'text/plain; charset=utf-8');
        return res.status(result.status).send(result.error + ': ' + result.description);
      })
    );

    const handlePage = (name: string, fn: (req: any, res: any) => Promise<unknown>) => async (req: any, res: any) => {
      try {
        return await fn(req, res);
      } catch (error) {
        console.error(ENDPOINT_NAME + ': ' + name + ' failed', error);
        return sendConsentPage(req, res, { kind: 'error', branding: { appName: 'Rocket Meals', logoUrl: null, color: null } });
      }
    };

    const env = apiContext.env as Record<string, unknown>;

    const showLogin = async (req: any, res: any, service: AiConnectOAuthService, branding: AiConnectBranding, requestId: string, error: AiConnectLoginError, email: string) => {
      const request = await service.getRequestInfo(requestId);
      if (!request) {
        return sendConsentPage(req, res, { kind: 'expired', branding });
      }
      const loginLinks = AiConnectConsentPage.buildLoginLinks(env, service.publicUrl, consentPageUrlFor(service, requestId));
      const loginUrl = AiConnectConsentPage.isPasswordLoginEnabled(env) ? service.baseUrl + AiConnectHelper.LOGIN_SUB_PATH : null;
      // "In der App öffnen" only on phones: the native app is not on a desktop.
      const appUrl = AiConnectConsentPage.isMobileUserAgent(req.headers?.['user-agent']) ? AiConnectHelper.buildAppConsentDeepLink(ServerHelper.findAppSchemeForServerUrl(service.publicUrl), requestId) : null;
      return sendConsentPage(req, res, { kind: 'login', branding, request, requestId, loginUrl, loginLinks, error, email, appUrl });
    };

    router.get(
      AiConnectHelper.CONSENT_PAGE_SUB_PATH,
      handlePage('consent-page', async (req, res) => {
        const requestId = String(req.query?.[AiConnectHelper.CONSENT_REQUEST_PARAM] ?? '');
        const { service, myDatabaseHelper } = createContext();
        const request = await service.getRequestInfo(requestId);
        if (!request) {
          return sendConsentPage(req, res, { kind: 'expired', branding: await readBranding(apiContext, service.publicUrl) });
        }
        const branding = await readBranding(apiContext, service.publicUrl, request.tenant);
        const userId = req.accountability?.user;
        if (!userId) {
          if (!req.query?.[SESSION_CHECK_PARAM]) {
            return sendSessionCheckHop(res, withSessionCheck(consentPageUrlFor(service, requestId)));
          }
          return showLogin(req, res, service, branding, requestId, null, '');
        }
        const user = await readUser(myDatabaseHelper, userId);
        if (!user.profileId) {
          return sendConsentPage(req, res, { kind: 'error', branding });
        }
        const consentToken = await service.issueConsentToken(requestId, userId);
        return sendConsentPage(req, res, {
          kind: 'consent',
          branding,
          request,
          accountLabel: user.accountLabel,
          requestId,
          consentToken,
          consentUrl: service.baseUrl + AiConnectHelper.CONSENT_SUB_PATH,
          denyUrl: service.baseUrl + AiConnectHelper.DENY_SUB_PATH,
        });
      })
    );

    /** E-Mail und Passwort über den `AuthenticationService` von Directus, im Sitzungsmodus wie dessen eigene Anmeldung. */
    router.post(
      AiConnectHelper.LOGIN_SUB_PATH,
      handlePage('login', async (req, res) => {
        const startMs = Date.now();
        const body = await readBody(req);
        const requestId = String(body[AiConnectHelper.CONSENT_REQUEST_PARAM] ?? '');
        const email = String(body['email'] ?? '').trim();
        const otp = String(body['otp'] ?? '').trim() || undefined;
        const { service } = createContext();
        const request = await service.getRequestInfo(requestId);
        if (!request) {
          return sendConsentPage(req, res, { kind: 'expired', branding: await readBranding(apiContext, service.publicUrl) });
        }
        const branding = await readBranding(apiContext, service.publicUrl, request.tenant);
        if (!AiConnectConsentPage.isPasswordLoginEnabled(env)) {
          return showLogin(req, res, service, branding, requestId, 'invalid', email);
        }
        try {
          const authenticationService = new (apiContext.services as unknown as { AuthenticationService: DirectusAuthenticationServiceConstructor }).AuthenticationService({
            accountability: { role: null, roles: [], user: null, admin: false, app: false, ip: req.ip ?? null, userAgent: String(req.get?.('user-agent') ?? '').slice(0, 1024) || undefined },
            schema: await apiContext.getSchema(),
          });
          const { accessToken } = await authenticationService.login('default', { email, password: String(body['password'] ?? ''), otp }, { session: true, otp });
          const cookie = getSessionCookie(env);
          res.cookie(cookie.name, accessToken, cookie.options);
          return res.redirect(303, withSessionCheck(consentPageUrlFor(service, requestId)));
        } catch (error) {
          await stallUntil(startMs, env);
          return showLogin(req, res, service, branding, requestId, readLoginError(error), email);
        }
      })
    );

    /** Zustimmen und Ablehnen: Formulare der Zustimmungsseite, angemeldet über das Sitzungs-Cookie. */
    const answer = (name: string, decide: (service: AiConnectOAuthService, myDatabaseHelper: MyDatabaseHelper, requestId: string, userId: string, consentToken: string) => Promise<string | null>) =>
      handlePage(name, async (req, res) => {
        const body = await readBody(req);
        const requestId = String(body[AiConnectHelper.CONSENT_REQUEST_PARAM] ?? '');
        const consentToken = String(body[AiConnectHelper.CONSENT_TOKEN_PARAM] ?? '');
        const { service, myDatabaseHelper } = createContext();
        const userId = req.accountability?.user;
        if (!userId) {
          return res.redirect(303, withSessionCheck(consentPageUrlFor(service, requestId)));
        }
        const redirectUrl = await decide(service, myDatabaseHelper, requestId, userId, consentToken);
        if (!redirectUrl) {
          return sendConsentPage(req, res, { kind: 'expired', branding: await readBranding(apiContext, service.publicUrl) });
        }
        res.set('Cache-Control', 'no-store');
        return res.redirect(303, redirectUrl);
      });

    router.post(
      AiConnectHelper.CONSENT_SUB_PATH,
      answer('consent', async (service, myDatabaseHelper, requestId, userId, consentToken) => {
        const profileId = await readProfileOfUser(myDatabaseHelper, userId);
        return profileId ? service.consent(requestId, { userId, profileId }, consentToken) : null;
      })
    );

    router.post(
      AiConnectHelper.DENY_SUB_PATH,
      answer('deny', async (service, _myDatabaseHelper, requestId, userId, consentToken) => service.deny(requestId, userId, consentToken))
    );

    /**
     * Zustimmung in der App: nur mit dem Token der App im Header `Authorization`. So kann keine fremde Seite
     * über das Sitzungs-Cookie zustimmen, und ein Token eines KI-Assistenten (`rmai_`) darf keine neue Verbindung erlauben.
     */
    const readAppUser = (req: any): string | null => {
      const authorization = String(req.headers?.authorization ?? '');
      if (!authorization.toLowerCase().startsWith('bearer ') || authorization.slice(7).trim().startsWith(AiConnectHelper.ACCESS_TOKEN_PREFIX)) {
        return null;
      }
      return req.accountability?.user ?? null;
    };

    router.get(
      AiConnectHelper.APP_CONSENT_SUB_PATH,
      handle('app-consent', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const userId = readAppUser(req);
        if (!userId) {
          return res.status(401).json({ error: 'unauthorized' });
        }
        const { service, myDatabaseHelper } = createContext();
        const requestId = String(req.query?.[AiConnectHelper.CONSENT_REQUEST_PARAM] ?? '');
        const request = await service.getRequestInfo(requestId);
        if (!request) {
          return res.status(410).json({ error: 'expired' });
        }
        const user = await readUser(myDatabaseHelper, userId);
        if (!user.profileId) {
          return res.status(403).json({ error: 'no_profile' });
        }
        return res.json({
          request: { clientName: request.clientName, redirectHost: request.redirectHost, redirectUri: request.redirectUri, tenant: request.tenant },
          branding: await readBranding(apiContext, service.publicUrl, request.tenant),
          accountLabel: user.accountLabel,
          consentToken: await service.issueConsentToken(requestId, userId),
        });
      })
    );

    router.post(
      AiConnectHelper.APP_CONSENT_SUB_PATH,
      handle('app-consent-answer', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const userId = readAppUser(req);
        if (!userId) {
          return res.status(401).json({ error: 'unauthorized' });
        }
        const body = await readBody(req);
        const requestId = String(body[AiConnectHelper.CONSENT_REQUEST_PARAM] ?? '');
        const consentToken = String(body[AiConnectHelper.CONSENT_TOKEN_PARAM] ?? '');
        const { service, myDatabaseHelper } = createContext();
        const profileId = body['allow'] === true ? await readProfileOfUser(myDatabaseHelper, userId) : null;
        const redirect = body['allow'] === true ? (profileId ? await service.consent(requestId, { userId, profileId }, consentToken) : null) : await service.deny(requestId, userId, consentToken);
        return redirect ? res.json({ redirect }) : res.status(410).json({ error: 'expired' });
      })
    );

    router.post(
      AiConnectHelper.TOKEN_SUB_PATH,
      handle('token', async (req, res) => sendOAuthJson(res, await createContext().service.token(await readBody(req))))
    );

    router.post(
      AiConnectHelper.REVOKE_SUB_PATH,
      handle('revoke', async (req, res) => sendOAuthJson(res, await createContext().service.revoke(await readBody(req))))
    );
  },
});
