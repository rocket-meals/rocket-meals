/**
 * ai-connect-auth-hook – hält die Tokens von `ai-connect` von der Anmeldung von Directus fern.
 *
 * Directus liest jedes `Authorization: Bearer …` selbst, bevor ein Endpoint drankommt, und bricht bei
 * einem Token, das es nicht kennt, mit 401 ab. Die Tokens unseres eigenen OAuth-Servers
 * (`AiConnectHelper.ACCESS_TOKEN_PREFIX`, z. B. `rmai_…`) kennt es nicht. Ohne diesen Hook käme eine
 * Anfrage an `/ai-connect/mcp` nie bei uns an, und der Client bekäme auch nicht den
 * `WWW-Authenticate`-Hinweis, den er für die Anmeldung braucht.
 *
 * Der Filter `authenticate` läuft vor der Prüfung von Directus. Er nimmt das Token aus `req.token`,
 * Directus behandelt die Anfrage dann wie eine ohne Anmeldung (Public). Der Endpoint `ai-connect`
 * liest den Header selbst und prüft das Token gegen `ai_connections`. Andere Routen sehen nur noch
 * eine Anfrage ohne Token: Unsere Tokens geben dort also nie Rechte, auch nicht die eines Nutzers.
 */

import { defineHook } from '@directus/extensions-sdk';
import { AiConnectHelper } from 'repo-depkit-common';

export default defineHook(({ filter }) => {
  filter('authenticate', (defaultAccountability, meta: any) => {
    const req = meta?.req;
    const token = req?.token;
    if (typeof token === 'string' && token.startsWith(AiConnectHelper.ACCESS_TOKEN_PREFIX)) {
      req.token = null;
    }
    return defaultAccountability;
  });
});
