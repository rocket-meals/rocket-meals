/**
 * ai-connect-auth-hook – Tokens von `ai-connect` für den eingebauten MCP-Server von Directus (`/mcp`).
 *
 * Directus 11 kennt am MCP nur statische Tokens. Unser OAuth-Server (`ai-connect-endpoint`) gibt eigene
 * Tokens aus (`AiConnectHelper.ACCESS_TOKEN_PREFIX`, z. B. `rmai_…`). Dieser Hook verbindet beides:
 *
 * - Filter `authenticate` (läuft vor der Prüfung von Directus): Auf `/mcp` wird ein gültiges Token zur
 *   Accountability des Nutzers. Der Assistent darf dort also genau, was der Nutzer darf. Auf allen anderen
 *   Routen gibt so ein Token nur Public Rechte, die REST API bleibt der App vorbehalten.
 * - Middleware vor `/mcp`: Ohne Anmeldung antwortet sie mit 401 und `WWW-Authenticate`. Darüber findet der
 *   Assistent unsere OAuth-Metadaten und startet die Anmeldung. Statische Tokens (z. B. `MCP_Public`)
 *   gehen unverändert durch.
 */

import { defineHook } from '@directus/extensions-sdk';
import { AiConnectHelper } from 'repo-depkit-common';
import { ApiContext } from '../helpers/ApiContext';
import { SharedStore } from '../helpers/RedisHelper';
import { AiConnectOAuthHelper } from '../helpers/ai-connect/AiConnectOAuthHelper';
import { AiConnectServiceFactory } from '../helpers/ai-connect/AiConnectServiceFactory';
import { AiConnectUserAccountability } from '../helpers/ai-connect/AiConnectUserAccountability';

const INVALID_TOKEN_FLAG = 'aiConnectInvalidToken';

function isMcpRequest(req: any): boolean {
  const path = String(req?.path ?? '');
  return path === AiConnectHelper.DIRECTUS_MCP_PATH || path.startsWith(AiConnectHelper.DIRECTUS_MCP_PATH + '/');
}

export default defineHook(({ filter, init }, apiContext: ApiContext) => {
  const store = new SharedStore(apiContext.env as Record<string, unknown>);

  filter('authenticate', async (defaultAccountability: any, meta: any) => {
    const req = meta?.req;
    const token = req?.token;
    if (typeof token !== 'string' || !token.startsWith(AiConnectHelper.ACCESS_TOKEN_PREFIX)) {
      return defaultAccountability;
    }
    // Directus soll das Token nicht selbst prüfen, es kennt es nicht und bräche mit 401 ab.
    req.token = null;
    if (!isMcpRequest(req)) {
      return defaultAccountability;
    }
    const { service } = AiConnectServiceFactory.create(apiContext, store);
    const connection = await service.authenticate(token);
    const accountability = connection ? await AiConnectUserAccountability.build(apiContext.database, connection.userId, defaultAccountability) : null;
    if (!accountability) {
      req[INVALID_TOKEN_FLAG] = true;
      return defaultAccountability;
    }
    return accountability;
  });

  init('routes.before', ({ app }: any) => {
    app.use(AiConnectHelper.DIRECTUS_MCP_PATH, (req: any, res: any, next: any) => {
      const accountability = req.accountability;
      if (req.method === 'OPTIONS' || accountability?.user || accountability?.role || accountability?.admin === true) {
        return next();
      }
      const { service } = AiConnectServiceFactory.create(apiContext, store);
      res.set('WWW-Authenticate', AiConnectOAuthHelper.buildWwwAuthenticateHeader(service.baseUrl, req[INVALID_TOKEN_FLAG] ? 'invalid_token' : undefined, AiConnectHelper.normalizeTenant(req.query?.[AiConnectHelper.TENANT_PARAM])));
      return res.status(401).json({ errors: [{ message: 'Connect your Rocket Meals account first.', extensions: { code: 'INVALID_CREDENTIALS' } }] });
    });
  });
});
