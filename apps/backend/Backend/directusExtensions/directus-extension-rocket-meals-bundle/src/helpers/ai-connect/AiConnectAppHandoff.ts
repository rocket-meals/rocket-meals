import { KeyValueStore } from '../RedisHelper';

/**
 * "MCP anbinden" aus der App: die angemeldete App gibt ihre Anmeldung an den Browser weiter.
 *
 * 1. Die App ruft mit ihrem Token `POST /ai-connect/app-handoff` auf und bekommt einen Einmal-Code
 *    ({@link issueCode}). Der Code gilt {@link CODE_TTL_MS} und nur ein einziges Mal.
 * 2. Die App öffnet `GET /ai-connect/handoff?code=…` im Browser. Das Backend löst den Code ein
 *    ({@link redeemCode}) und legt eine Browser-Sitzung an, deren Token nur im Cookie steht.
 * 3. Die Seiten von `ai-connect` (MCP-Adresse, Zustimmung) erkennen den Nutzer über dieses Cookie
 *    ({@link getUserOfSession}). Es gilt nur für `/ai-connect` und ist keine Sitzung von Directus:
 *    Damit kann man nur einer KI-Verbindung zustimmen, nicht Directus oder die REST API benutzen.
 *
 * Das langlebige Token der App verlässt die App nie, in der Adresse steht nur der kurzlebige Code.
 */

export type AiConnectAppHandoffDeps = {
  store: KeyValueStore;
  randomString: (length: number) => Promise<string>;
};

const CODE_PREFIX = 'ai_connect_handoff_';
const CODE_CLAIM_PREFIX = 'ai_connect_handoff_claim_';
const SESSION_PREFIX = 'ai_connect_browser_session_';

const CODE_LENGTH = 48;
const SESSION_TOKEN_LENGTH = 48;

/** Ein Code ist URL-sicher (nanoid) und hat genau diese Länge, alles andere wird gar nicht erst nachgeschlagen. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{48}$/;

export class AiConnectAppHandoff {
  /** So lange darf es vom Tippen in der App bis zum Öffnen im Browser dauern. */
  static readonly CODE_TTL_MS = 2 * 60 * 1000;
  /** So lange bleibt der Nutzer im Browser für `ai-connect` angemeldet, wie eine Sitzung von Directus (`SESSION_COOKIE_TTL`). */
  static readonly SESSION_TTL_MS = 24 * 60 * 60 * 1000;
  /** Name des Cookies mit dem Token der Browser-Sitzung. */
  static readonly SESSION_COOKIE_NAME = 'rocket_meals_ai_connect_session';

  constructor(private readonly deps: AiConnectAppHandoffDeps) {}

  /** Einmal-Code für den angemeldeten Nutzer der App. */
  async issueCode(userId: string): Promise<string> {
    const code = await this.deps.randomString(CODE_LENGTH);
    await this.deps.store.set({ key: CODE_PREFIX + code, value: userId, ttlMs: AiConnectAppHandoff.CODE_TTL_MS });
    return code;
  }

  /**
   * Löst den Code genau einmal ein und legt die Browser-Sitzung an. `null`, wenn der Code unbekannt,
   * abgelaufen oder schon benutzt ist. Bei mehreren Replicas gewinnt genau eine (`setIfAbsent`).
   */
  async redeemCode(code: unknown): Promise<{ userId: string; sessionToken: string } | null> {
    if (typeof code !== 'string' || !TOKEN_PATTERN.test(code)) {
      return null;
    }
    const claimed = await this.deps.store.setIfAbsent({ key: CODE_CLAIM_PREFIX + code, value: '1', ttlMs: AiConnectAppHandoff.CODE_TTL_MS });
    if (!claimed) {
      return null;
    }
    const userId = await this.deps.store.get(CODE_PREFIX + code);
    await this.deps.store.del(CODE_PREFIX + code);
    if (!userId) {
      return null;
    }
    const sessionToken = await this.deps.randomString(SESSION_TOKEN_LENGTH);
    await this.deps.store.set({ key: SESSION_PREFIX + sessionToken, value: userId, ttlMs: AiConnectAppHandoff.SESSION_TTL_MS });
    return { userId, sessionToken };
  }

  /** Der Nutzer zur Browser-Sitzung aus dem Cookie, sonst `null`. */
  async getUserOfSession(sessionToken: unknown): Promise<string | null> {
    if (typeof sessionToken !== 'string' || !TOKEN_PATTERN.test(sessionToken)) {
      return null;
    }
    return await this.deps.store.get(SESSION_PREFIX + sessionToken);
  }

  /** Liest das Cookie der Browser-Sitzung aus dem `Cookie`-Kopf. */
  static readSessionCookie(cookieHeader: unknown): string | null {
    const header = typeof cookieHeader === 'string' ? cookieHeader : '';
    const prefix = AiConnectAppHandoff.SESSION_COOKIE_NAME + '=';
    const entry = header
      .split(';')
      .map(part => part.trim())
      .find(part => part.startsWith(prefix));
    return entry ? decodeURIComponent(entry.slice(prefix.length)) : null;
  }

  /**
   * Cookie-Optionen: nur unter dem Pfad von `ai-connect`, `SameSite=Lax`, damit es auch beim Öffnen aus
   * dem Anmeldefenster des Assistenten mitkommt (eine Navigation von fremder Seite), `Secure` bei https.
   */
  static buildCookieOptions(baseUrl: string): { httpOnly: boolean; secure: boolean; sameSite: 'lax'; path: string; maxAge: number } {
    const url = new URL(baseUrl);
    return { httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax', path: url.pathname || '/', maxAge: AiConnectAppHandoff.SESSION_TTL_MS };
  }
}
