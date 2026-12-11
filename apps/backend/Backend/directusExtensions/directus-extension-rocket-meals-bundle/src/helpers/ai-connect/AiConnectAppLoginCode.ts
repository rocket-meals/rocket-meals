import { KeyValueStore } from '../RedisHelper';

/**
 * Anmelden mit einem Einmal-Code aus der App, für jeden Browser und jedes Gerät.
 *
 * 1. Die angemeldete App holt sich mit ihrem Token einen Code aus Ziffern ({@link issueCode},
 *    `POST /ai-connect/app-code`). Er gilt {@link CODE_TTL_MS} und nur ein einziges Mal.
 * 2. Auf der Anmeldeseite des Assistenten fügt der Nutzer ihn ein oder tippt ihn ab ({@link redeemCode},
 *    `POST /ai-connect/code-login`). Pro Anfrage des Assistenten gibt es nur {@link MAX_ATTEMPTS} falsche
 *    Versuche, danach muss der Assistent neu starten. So lässt sich der Code nicht durchprobieren.
 * 3. Richtig: der Browser bekommt eine Sitzung, deren Token nur im Cookie steht ({@link getUserOfSession}).
 *    Sie gilt nur für `/ai-connect` und ist keine Sitzung von Directus: Damit kann man nur einer
 *    KI-Verbindung zustimmen, nicht Directus oder die REST API benutzen.
 *
 * Das langlebige Token der App verlässt die App nie.
 */

export type AiConnectAppLoginCodeDeps = {
  store: KeyValueStore;
  randomString: (length: number) => Promise<string>;
};

const CODE_PREFIX = 'ai_connect_app_code_';
const CODE_CLAIM_PREFIX = 'ai_connect_app_code_claim_';
const ATTEMPTS_PREFIX = 'ai_connect_app_code_attempts_';
const SESSION_PREFIX = 'ai_connect_browser_session_';

const CODE_DIGITS = 8;
const CODE_PATTERN = /^\d{8}$/;
const MAX_FREE_CODE_TRIES = 5;
const SESSION_TOKEN_LENGTH = 48;
/** Sitzungstokens sind URL-sicher (nanoid) und genau so lang, alles andere wird gar nicht erst nachgeschlagen. */
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{48}$/;

export type AiConnectCodeLoginResult = { kind: 'ok'; userId: string; sessionToken: string } | { kind: 'invalid'; attemptsLeft: number };

export class AiConnectAppLoginCode {
  /** So lange gilt ein Code: Zeit genug, um ihn zu kopieren und im Assistenten die Adresse einzutragen. */
  static readonly CODE_TTL_MS = 10 * 60 * 1000;
  /** Falsche Codes pro Anfrage des Assistenten, danach ist die Anfrage verbraucht. */
  static readonly MAX_ATTEMPTS = 5;
  /** So lange bleibt der Browser für `ai-connect` angemeldet, wie eine Sitzung von Directus (`SESSION_COOKIE_TTL`). */
  static readonly SESSION_TTL_MS = 24 * 60 * 60 * 1000;
  static readonly SESSION_COOKIE_NAME = 'rocket_meals_ai_connect_session';

  constructor(private readonly deps: AiConnectAppLoginCodeDeps) {}

  /** Code für den angemeldeten Nutzer der App. Jeder Code ist gerade nur einmal vergeben. */
  async issueCode(userId: string): Promise<string> {
    for (const _try of Array.from({ length: MAX_FREE_CODE_TRIES })) {
      const code = AiConnectAppLoginCode.toDigits(await this.deps.randomString(CODE_DIGITS));
      if (await this.deps.store.setIfAbsent({ key: CODE_PREFIX + code, value: userId, ttlMs: AiConnectAppLoginCode.CODE_TTL_MS })) {
        return code;
      }
    }
    throw new Error('Could not find a free login code');
  }

  /** Prüft einen eingegebenen Code für eine Anfrage des Assistenten. Leerzeichen und Striche zählen nicht. */
  async redeemCode(rawCode: unknown, requestId: string): Promise<AiConnectCodeLoginResult> {
    const attemptsKey = ATTEMPTS_PREFIX + requestId;
    const attempts = Number.parseInt((await this.deps.store.get(attemptsKey)) ?? '0', 10) || 0;
    if (attempts >= AiConnectAppLoginCode.MAX_ATTEMPTS) {
      return { kind: 'invalid', attemptsLeft: 0 };
    }
    const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';
    const userId = CODE_PATTERN.test(code) ? await this.deps.store.get(CODE_PREFIX + code) : null;
    const claimed = userId ? await this.deps.store.setIfAbsent({ key: CODE_CLAIM_PREFIX + code, value: '1', ttlMs: AiConnectAppLoginCode.CODE_TTL_MS }) : false;
    if (!userId || !claimed) {
      await this.deps.store.set({ key: attemptsKey, value: String(attempts + 1), ttlMs: AiConnectAppLoginCode.CODE_TTL_MS * 2 });
      return { kind: 'invalid', attemptsLeft: AiConnectAppLoginCode.MAX_ATTEMPTS - attempts - 1 };
    }
    await this.deps.store.del(CODE_PREFIX + code, attemptsKey);
    const sessionToken = await this.deps.randomString(SESSION_TOKEN_LENGTH);
    await this.deps.store.set({ key: SESSION_PREFIX + sessionToken, value: userId, ttlMs: AiConnectAppLoginCode.SESSION_TTL_MS });
    return { kind: 'ok', userId, sessionToken };
  }

  /** Der Nutzer zur Browser-Sitzung aus dem Cookie, sonst `null`. */
  async getUserOfSession(sessionToken: unknown): Promise<string | null> {
    if (typeof sessionToken !== 'string' || !SESSION_TOKEN_PATTERN.test(sessionToken)) {
      return null;
    }
    return await this.deps.store.get(SESSION_PREFIX + sessionToken);
  }

  /** Liest ein Cookie aus dem `Cookie`-Kopf, falls Directus die Cookies nicht schon gelesen hat. */
  static readCookie(cookieHeader: unknown, name: string): string | null {
    const header = typeof cookieHeader === 'string' ? cookieHeader : '';
    const prefix = name + '=';
    const entry = header
      .split(';')
      .map(part => part.trim())
      .find(part => part.startsWith(prefix));
    return entry ? decodeURIComponent(entry.slice(prefix.length)) : null;
  }

  /** Cookie nur unter dem Pfad von `ai-connect`, `SameSite=Lax`, `Secure` bei https. */
  static buildCookieOptions(baseUrl: string): { httpOnly: boolean; secure: boolean; sameSite: 'lax'; path: string; maxAge: number } {
    const url = new URL(baseUrl);
    return { httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax', path: url.pathname || '/', maxAge: AiConnectAppLoginCode.SESSION_TTL_MS };
  }

  /** Ziffern aus einer zufälligen Zeichenkette. Leicht ungleich verteilt, für einen kurzlebigen Code mit Versuchsgrenze genug. */
  private static toDigits(random: string): string {
    return [...random]
      .slice(0, CODE_DIGITS)
      .map(char => String(char.charCodeAt(0) % 10))
      .join('');
  }
}
