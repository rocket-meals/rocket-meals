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
 * 4. Das Backend leitet zu seiner eigenen Zustimmungsseite (`/ai-connect/consent-page?request=<id>`). Dort
 *    meldet sich der Nutzer per SSO über Directus an (Sitzungs-Cookie), „Erlauben“ schickt `POST /ai-connect/consent`.
 * 5. Der Assistent tauscht den Code gegen ein Token (`/ai-connect/token`) und ruft damit `/mcp` auf. Der
 *    Hook macht daraus die Accountability des Nutzers: Der Assistent darf genau, was der Nutzer darf.
 *    Systemcollections (Konto, Passwort, E-Mail) lässt der MCP von Directus ohnehin nicht zu.
 *
 * Jede Verbindung ist eine Zeile in `ai_connections`. Admins sehen sie in Directus und können sie dort trennen
 * (löschen). Nutzer trennen sie im Assistenten. Die Anleitung dazu steht im Directus-Modul (`McpInstructionHelper`).
 *
 * Pfade und Adressen, für das Backend-Bundle.
 */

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
  /** Anmeldung mit E-Mail und Passwort auf der Zustimmungsseite (Formular, setzt das Sitzungs-Cookie von Directus). */
  static readonly LOGIN_SUB_PATH = '/login';
  /** Zustimmungsseite, die das Backend selbst ausliefert (mit Anmeldung per SSO über Directus). */
  static readonly CONSENT_PAGE_SUB_PATH = '/consent-page';

  /**
   * Für die Zustimmung in der App: `GET` liefert Anfrage, Branding und Einmal-Token als JSON, `POST` mit
   * `{ request, consent_token, allow }` beantwortet sie und gibt die Rücksprungadresse zurück. Beides nur mit
   * dem Token der App im Header `Authorization`, nie über das Sitzungs-Cookie.
   */
  static readonly APP_CONSENT_SUB_PATH = '/app-consent';

  /** Query-Parameter der Zustimmungsseite mit der Id der offenen Anfrage. */
  static readonly CONSENT_REQUEST_PARAM = 'request';
  /** Formularfeld mit dem Einmal-Token der Zustimmungsseite (Schutz gegen untergeschobene Zustimmung). */
  static readonly CONSENT_TOKEN_PARAM = 'consent_token';

  /**
   * Präfix aller Tokens, die der eigene OAuth-Server ausgibt. Daran erkennt der `ai-connect-auth-hook`
   * sie und hält sie von der Anmeldung von Directus fern (die kennt sie nicht und würde mit 401 abbrechen).
   */
  static readonly ACCESS_TOKEN_PREFIX = 'rmai_';
  static readonly REFRESH_TOKEN_PREFIX = 'rmair_';

  /** Präfix der Client-Ids aus der dynamischen Registrierung. */
  static readonly CLIENT_ID_PREFIX = 'rmc_';

  /**
   * Query-Parameter der MCP-Adresse für einen Tenant: `<Backend>/mcp?tenant=darmstadt`. Er ändert nur die
   * Optik der Anmeldung (Name, Logo, Farbe des Tenants), Konto und Rechte bleiben die des Servers.
   */
  static readonly TENANT_PARAM = 'tenant';

  /** Scope, den Tokens tragen: alles, was der Nutzer selbst darf (mit den Rechten seiner Rolle). */
  static readonly SCOPE_ACCOUNT = 'rocket-meals:account';

  static normalizeBackendUrl(backendUrl: string): string {
    const trimmed = backendUrl.trim();
    const end = AiConnectHelper.findEndWithoutTrailingSlashes(trimmed);
    return trimmed.slice(0, end);
  }

  private static findEndWithoutTrailingSlashes(value: string): number {
    const lastNonSlash = [...value].reverse().findIndex(char => char !== '/');
    return lastNonSlash === -1 ? 0 : value.length - lastNonSlash;
  }

  /** `https://host/api` → `https://host/api/ai-connect`, der Issuer des OAuth-Servers. */
  static buildBaseUrl(backendUrl: string): string {
    return AiConnectHelper.normalizeBackendUrl(backendUrl) + '/' + AiConnectHelper.ENDPOINT_ID;
  }

  /** Die Adresse, die der Nutzer im KI-Assistenten einträgt: der MCP-Server von Directus, optional mit Tenant. */
  static buildMcpServerUrl(backendUrl: string, tenant?: string | null): string {
    const url = AiConnectHelper.normalizeBackendUrl(backendUrl) + AiConnectHelper.DIRECTUS_MCP_PATH;
    const alias = AiConnectHelper.normalizeTenant(tenant);
    return alias ? url + '?' + AiConnectHelper.TENANT_PARAM + '=' + encodeURIComponent(alias) : url;
  }

  /** Ein Tenant-Alias aus einer Adresse oder Eingabe: nur Buchstaben, Ziffern, `-` und `_`, sonst `null`. */
  static normalizeTenant(tenant: unknown): string | null {
    const value = typeof tenant === 'string' ? tenant.trim() : '';
    return /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null;
  }

  /** Der Tenant aus einer MCP-Adresse (`resource` der OAuth-Anfrage), sonst `null`. */
  static parseTenantFromUrl(url: unknown): string | null {
    if (typeof url !== 'string') {
      return null;
    }
    try {
      return AiConnectHelper.normalizeTenant(new URL(url).searchParams.get(AiConnectHelper.TENANT_PARAM));
    } catch {
      return null;
    }
  }

  /** Hängt die Anfrage-Id an die Adresse der Zustimmungsseite. */
  static buildConsentPageUrl(consentPageUrl: string, requestId: string): string {
    const separator = consentPageUrl.includes('?') ? '&' : '?';
    return consentPageUrl + separator + AiConnectHelper.CONSENT_REQUEST_PARAM + '=' + encodeURIComponent(requestId);
  }

  /** Pfad des Zustimmungs-Screens in der App (`apps/frontend/app/app/public/ai-connect`). */
  static readonly APP_CONSENT_SCREEN_PATH = '/public/ai-connect';

  /**
   * „In der App öffnen“ auf der Zustimmungsseite: dieselbe Anfrage im Zustimmungs-Screen der Web App,
   * z. B. `https://rocket-meals.de/swosy/public/ai-connect?request=<id>`. Ohne bekannte Web App `null`.
   */
  static buildAppConsentScreenUrl(webAppUrl: string | null | undefined, requestId: string): string | null {
    if (!webAppUrl) return null;
    return AiConnectHelper.buildConsentPageUrl(AiConnectHelper.normalizeBackendUrl(webAppUrl) + AiConnectHelper.APP_CONSENT_SCREEN_PATH, requestId);
  }
}
