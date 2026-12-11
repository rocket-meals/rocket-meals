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
 *
 * Zweiter Weg, für jeden Browser und jedes Gerät: Die App zeigt einen Anmeldecode aus Ziffern
 * ({@link issueLoginCode}, `POST /ai-connect/app-code`). Der Nutzer tippt ihn auf der Anmeldeseite des
 * Assistenten ein ({@link redeemLoginCode}). Pro Anfrage gibt es nur {@link MAX_LOGIN_CODE_ATTEMPTS} Versuche,
 * danach muss der Assistent neu starten. So lässt sich der Code nicht durchprobieren.
 */

export type AiConnectAppHandoffDeps = {
  store: KeyValueStore;
  randomString: (length: number) => Promise<string>;
};

const CODE_PREFIX = 'ai_connect_handoff_';
const CODE_CLAIM_PREFIX = 'ai_connect_handoff_claim_';
const SESSION_PREFIX = 'ai_connect_browser_session_';
const LOGIN_CODE_PREFIX = 'ai_connect_app_login_code_';
const LOGIN_CODE_ATTEMPTS_PREFIX = 'ai_connect_app_login_code_attempts_';
const LOGIN_CODE_DIGITS = 8;
const LOGIN_CODE_PATTERN = /^\d{8}$/;
const MAX_LOGIN_CODE_TRIES = 5;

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

  /** So lange gilt ein Anmeldecode aus der App. */
  static readonly LOGIN_CODE_TTL_MS = 5 * 60 * 1000;
  /** Falsche Versuche pro Anfrage des Assistenten, danach ist die Anfrage verbraucht. */
  static readonly MAX_LOGIN_CODE_ATTEMPTS = 5;

  constructor(private readonly deps: AiConnectAppHandoffDeps) {}

  /** Anmeldecode aus {@link LOGIN_CODE_DIGITS} Ziffern für den angemeldeten Nutzer der App. Jeder Code ist gerade nur einmal vergeben. */
  async issueLoginCode(userId: string): Promise<string> {
    for (const _attempt of Array.from({ length: MAX_LOGIN_CODE_TRIES })) {
      const code = AiConnectAppHandoff.toDigits(await this.deps.randomString(LOGIN_CODE_DIGITS * 2));
      const stored = await this.deps.store.setIfAbsent({ key: LOGIN_CODE_PREFIX + code, value: userId, ttlMs: AiConnectAppHandoff.LOGIN_CODE_TTL_MS });
      if (stored) {
        return code;
      }
    }
    throw new Error('Could not find a free login code');
  }

  /**
   * Prüft einen eingetippten Anmeldecode für eine Anfrage des Assistenten. Richtig: der Code ist verbraucht
   * und es gibt eine Browser-Sitzung. Falsch: zählt einen Versuch, `attemptsLeft` sagt, wie viele bleiben.
   */
  async redeemLoginCode(rawCode: unknown, requestId: string): Promise<{ kind: 'ok'; userId: string; sessionToken: string } | { kind: 'invalid'; attemptsLeft: number }> {
    const attemptsKey = LOGIN_CODE_ATTEMPTS_PREFIX + requestId;
    const attempts = Number.parseInt((await this.deps.store.get(attemptsKey)) ?? '0', 10) || 0;
    if (attempts >= AiConnectAppHandoff.MAX_LOGIN_CODE_ATTEMPTS) {
      return { kind: 'invalid', attemptsLeft: 0 };
    }
    const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';
    const userId = LOGIN_CODE_PATTERN.test(code) ? await this.deps.store.get(LOGIN_CODE_PREFIX + code) : null;
    if (!userId || !(await this.deps.store.setIfAbsent({ key: CODE_CLAIM_PREFIX + 'login_' + code, value: '1', ttlMs: AiConnectAppHandoff.LOGIN_CODE_TTL_MS }))) {
      await this.deps.store.set({ key: attemptsKey, value: String(attempts + 1), ttlMs: AiConnectAppHandoff.LOGIN_CODE_TTL_MS * 3 });
      return { kind: 'invalid', attemptsLeft: AiConnectAppHandoff.MAX_LOGIN_CODE_ATTEMPTS - attempts - 1 };
    }
    await this.deps.store.del(LOGIN_CODE_PREFIX + code, attemptsKey);
    return { kind: 'ok', userId, sessionToken: await this.createSession(userId) };
  }

  /** Ziffern aus einer zufälligen Zeichenkette, gleich verteilt genug für einen kurzlebigen Code mit Versuchsgrenze. */
  private static toDigits(random: string): string {
    return [...random]
      .slice(0, LOGIN_CODE_DIGITS)
      .map(char => String(char.charCodeAt(0) % 10))
      .join('');
  }

  private async createSession(userId: string): Promise<string> {
    const sessionToken = await this.deps.randomString(SESSION_TOKEN_LENGTH);
    await this.deps.store.set({ key: SESSION_PREFIX + sessionToken, value: userId, ttlMs: AiConnectAppHandoff.SESSION_TTL_MS });
    return sessionToken;
  }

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
    return { userId, sessionToken: await this.createSession(userId) };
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
