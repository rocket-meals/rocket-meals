/**
 * KI-Assistenten (Claude, ChatGPT, …) mit dem eigenen Rocket-Meals-Konto verbinden, ohne Token kopieren.
 *
 * Der Assistent nutzt den eingebauten MCP-Server von Directus (`<Backend>/mcp`). Directus 11 kann dort nur
 * statische Tokens, kein OAuth (erst ab 12, und wir bleiben bei 11). Deshalb bringt das Backend-Bundle einen
 * eigenen OAuth-2.1-Server mit (Endpoint `ai-connect`). Der Ablauf:
 *
 * 1. Der Nutzer trägt im KI-Assistenten nur die MCP-Adresse ein: `<Backend>/mcp`.
 * 2. Ohne Token antwortet `/mcp` mit 401 und verweist auf unsere OAuth-Metadaten (`ai-connect-auth-hook`).
 * 3. Der Assistent registriert sich (`/ai-connect/register`) und schickt den Nutzer zu `/ai-connect/authorize`.
 * 4. Das Backend leitet zur Zustimmungsseite der Web-App (`/public/ai-connect?request=<id>`). Dort ist der
 *    Nutzer angemeldet, auch per SSO oder als Gast. „Erlauben“ schickt `POST /ai-connect/consent`.
 * 5. Der Assistent tauscht den Code gegen ein Token (`/ai-connect/token`) und ruft damit `/mcp` auf. Der
 *    Hook macht daraus die Accountability des Nutzers: Der Assistent darf genau, was der Nutzer darf.
 *    Systemcollections (Konto, Passwort, E-Mail) lässt der MCP von Directus ohnehin nicht zu.
 *
 * Jede Verbindung ist eine Zeile in `ai_connections`. Der Nutzer sieht seine Verbindungen in der App und
 * kann sie dort trennen (löschen).
 *
 * Diese Datei teilen sich App und Backend: Pfade, Parameter und das Parsen der Antworten.
 */

/** Was die Zustimmungsseite über eine offene Anfrage anzeigt (`GET /ai-connect/request/<id>`). */
export type AiConnectRequestInfo = {
  /** Name, unter dem sich der Assistent registriert hat. Kommt vom Assistenten, nicht von uns geprüft. */
  clientName: string;
  /** Host der Rücksprungadresse, z. B. `claude.ai`. Den zeigt die App groß an, er ist geprüft. */
  redirectHost: string;
};

/** Antwort von `POST /ai-connect/consent` und `POST /ai-connect/deny`. */
export type AiConnectDecisionResult = {
  /** Dorthin leitet die App weiter, zurück zum Assistenten. */
  redirectUrl: string;
};

export class AiConnectHelper {
  /** Id des Endpoints im Backend-Bundle, gleichzeitig der Pfad unter der Backend-Adresse. */
  static readonly ENDPOINT_ID = 'ai-connect';

  /** Pfad des eingebauten MCP-Servers von Directus, relativ zur Backend-Adresse. */
  static readonly DIRECTUS_MCP_PATH = '/mcp';
  static readonly REGISTER_SUB_PATH = '/register';
  static readonly AUTHORIZE_SUB_PATH = '/authorize';
  static readonly TOKEN_SUB_PATH = '/token';
  static readonly REVOKE_SUB_PATH = '/revoke';
  static readonly CONSENT_SUB_PATH = '/consent';
  static readonly DENY_SUB_PATH = '/deny';
  static readonly REQUEST_SUB_PATH = '/request';

  /** Query-Parameter der Zustimmungsseite mit der Id der offenen Anfrage. */
  static readonly CONSENT_REQUEST_PARAM = 'request';

  /**
   * Präfix aller Tokens, die der eigene OAuth-Server ausgibt. Daran erkennt der `ai-connect-auth-hook`
   * sie und hält sie von der Anmeldung von Directus fern (die kennt sie nicht und würde mit 401 abbrechen).
   */
  static readonly ACCESS_TOKEN_PREFIX = 'rmai_';
  static readonly REFRESH_TOKEN_PREFIX = 'rmair_';

  /** Präfix der Client-Ids aus der dynamischen Registrierung. */
  static readonly CLIENT_ID_PREFIX = 'rmc_';

  /** Scope, den Tokens tragen: alles, was der Nutzer selbst darf (mit den Rechten seiner Rolle). */
  static readonly SCOPE_ACCOUNT = 'rocket-meals:account';

  static normalizeBackendUrl(backendUrl: string): string {
    const trimmed = backendUrl.trim();
    const end = AiConnectHelper.findEndWithoutTrailingSlashes(trimmed);
    return trimmed.slice(0, end);
  }

  private static findEndWithoutTrailingSlashes(value: string): number {
    const lastNonSlash = [...value].reverse().findIndex((char) => char !== '/');
    return lastNonSlash === -1 ? 0 : value.length - lastNonSlash;
  }

  /** `https://host/api` → `https://host/api/ai-connect`, der Issuer des OAuth-Servers. */
  static buildBaseUrl(backendUrl: string): string {
    return AiConnectHelper.normalizeBackendUrl(backendUrl) + '/' + AiConnectHelper.ENDPOINT_ID;
  }

  /** Die Adresse, die der Nutzer im KI-Assistenten einträgt: der MCP-Server von Directus. */
  static buildMcpServerUrl(backendUrl: string): string {
    return AiConnectHelper.normalizeBackendUrl(backendUrl) + AiConnectHelper.DIRECTUS_MCP_PATH;
  }

  /** Pfad relativ zur Backend-Adresse, z. B. `/ai-connect/consent`. */
  static buildPath(subPath: string): string {
    return '/' + AiConnectHelper.ENDPOINT_ID + subPath;
  }

  static buildRequestInfoPath(requestId: string): string {
    return AiConnectHelper.buildPath(AiConnectHelper.REQUEST_SUB_PATH) + '/' + encodeURIComponent(requestId);
  }

  /** Hängt die Anfrage-Id an die Adresse der Zustimmungsseite. */
  static buildConsentPageUrl(consentPageUrl: string, requestId: string): string {
    const separator = consentPageUrl.includes('?') ? '&' : '?';
    return consentPageUrl + separator + AiConnectHelper.CONSENT_REQUEST_PARAM + '=' + encodeURIComponent(requestId);
  }

  static parseRequestInfo(value: unknown): AiConnectRequestInfo | null {
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const { clientName, redirectHost } = value as { clientName?: unknown; redirectHost?: unknown };
    if (typeof clientName !== 'string' || typeof redirectHost !== 'string' || redirectHost.length === 0) {
      return null;
    }
    return { clientName, redirectHost };
  }

  static parseDecisionResult(value: unknown): AiConnectDecisionResult | null {
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const redirectUrl = (value as { redirectUrl?: unknown }).redirectUrl;
    return typeof redirectUrl === 'string' && redirectUrl.length > 0 ? { redirectUrl } : null;
  }

  /** `useLocalSearchParams` liefert je nach Router einen String oder ein Array. */
  static parseRequestParam(value: string | string[] | null | undefined): string | null {
    const raw = Array.isArray(value) ? value[0] : value;
    const trimmed = raw?.trim();
    return trimmed ? trimmed : null;
  }
}
