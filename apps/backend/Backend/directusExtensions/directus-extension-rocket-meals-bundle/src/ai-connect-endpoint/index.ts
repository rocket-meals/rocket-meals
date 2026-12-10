/**
 * ai-connect-endpoint – KI-Assistenten (Claude, ChatGPT, …) mit dem eigenen Konto verbinden.
 *
 * Eigener OAuth-2.1-Server unter `<PUBLIC_URL>/ai-connect` für den eingebauten MCP-Server von Directus
 * (`<PUBLIC_URL>/mcp`), der OAuth erst ab Directus 12 kann (und wir bleiben bei 11). Die Tokens nimmt
 * `ai-connect-auth-hook` an. Ablauf und Gründe stehen in `packages/common/src/AiConnectHelper.ts`.
 *
 * Routen (alle unter `/ai-connect`):
 * - `GET  /.well-known/oauth-protected-resource`   Metadaten zu `<PUBLIC_URL>/mcp` (RFC 9728)
 * - `GET  /.well-known/oauth-authorization-server` Metadaten des OAuth-Servers (RFC 8414), auch als `openid-configuration`
 * - `POST /register`   Dynamische Registrierung (RFC 7591), zustandslos
 * - `GET  /authorize`  Startet die Anmeldung, leitet zur Zustimmungsseite
 * - `GET  /consent-page?request=<id>` Zustimmungsseite als HTML. Ohne Sitzung zeigt sie die SSO-Anbieter aus
 *   `AUTH_PROVIDERS`, die nach der Anmeldung (Sitzungsmodus, Cookie auf dem Backend) hierher zurückleiten.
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
import { AiConnectHelper, RelationHelper } from 'repo-depkit-common';
import { ApiContext } from '../helpers/ApiContext';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { SharedStore } from '../helpers/RedisHelper';
import { AiConnectOAuthHelper } from '../helpers/ai-connect/AiConnectOAuthHelper';
import { AiConnectConsentPage, AiConnectConsentPageState } from '../helpers/ai-connect/AiConnectConsentPage';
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

function sendConsentPage(req: any, res: any, state: AiConnectConsentPageState) {
  const page = AiConnectConsentPage.render(state, AiConnectConsentPage.resolveLanguage(req.headers?.['accept-language']));
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Content-Security-Policy', page.contentSecurityPolicy);
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Frame-Options', 'DENY');
  return res.status(page.status).send(page.html);
}

function consentPageUrlFor(service: AiConnectOAuthService, requestId: string): string {
  return AiConnectHelper.buildConsentPageUrl(service.consentPageUrl, requestId);
}

async function readProfileOfUser(myDatabaseHelper: MyDatabaseHelper, userId: string): Promise<string | null> {
  const users = await myDatabaseHelper.getUsersHelper().readByQuery({ filter: { id: { _eq: userId } }, fields: ['profile'], limit: 1 });
  return RelationHelper.getId(users[0]?.profile) ?? null;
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

    const sendProtectedResourceMetadata = (_req: any, res: any) => {
      const { service } = createContext();
      res.set('Access-Control-Allow-Origin', '*');
      return res.json(AiConnectOAuthHelper.buildProtectedResourceMetadata(service.baseUrl, AiConnectHelper.buildMcpServerUrl(service.publicUrl), 'Rocket Meals'));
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
        return sendConsentPage(req, res, { kind: 'error' });
      }
    };

    router.get(
      AiConnectHelper.CONSENT_PAGE_SUB_PATH,
      handlePage('consent-page', async (req, res) => {
        const requestId = String(req.query?.[AiConnectHelper.CONSENT_REQUEST_PARAM] ?? '');
        const { service, myDatabaseHelper } = createContext();
        const request = await service.getRequestInfo(requestId);
        if (!request) {
          return sendConsentPage(req, res, { kind: 'expired' });
        }
        const userId = req.accountability?.user;
        if (!userId) {
          const loginLinks = AiConnectConsentPage.buildLoginLinks(apiContext.env as Record<string, unknown>, service.publicUrl, consentPageUrlFor(service, requestId));
          return sendConsentPage(req, res, { kind: 'login', request, loginLinks });
        }
        if (!(await readProfileOfUser(myDatabaseHelper, userId))) {
          return sendConsentPage(req, res, { kind: 'error' });
        }
        const consentToken = await service.issueConsentToken(requestId, userId);
        return sendConsentPage(req, res, {
          kind: 'consent',
          request,
          requestId,
          consentToken,
          consentUrl: service.baseUrl + AiConnectHelper.CONSENT_SUB_PATH,
          denyUrl: service.baseUrl + AiConnectHelper.DENY_SUB_PATH,
        });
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
          return res.redirect(303, consentPageUrlFor(service, requestId));
        }
        const redirectUrl = await decide(service, myDatabaseHelper, requestId, userId, consentToken);
        if (!redirectUrl) {
          return sendConsentPage(req, res, { kind: 'expired' });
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
