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
 * Zweiter Weg, für jeden Browser und jedes Gerät (wie beim Fernseher, der einen Code zeigt): Die Anmeldeseite
 * des Assistenten zeigt einen Code ({@link getOrCreatePairing}), der Nutzer tippt ihn in der angemeldeten App ein
 * ({@link confirmPairing}, `POST /ai-connect/app-pair`). Die Seite fragt nach (`GET /ai-connect/pair-status`) und
 * geht weiter zur Zustimmung. Auf der Webseite lässt sich nichts durchprobieren, und in der App nur mit Konto
 * und {@link MAX_PAIRING_ATTEMPTS} Versuchen.
 */

export type AiConnectAppHandoffDeps = {
  store: KeyValueStore;
  randomString: (length: number) => Promise<string>;
};

const CODE_PREFIX = 'ai_connect_handoff_';
const CODE_CLAIM_PREFIX = 'ai_connect_handoff_claim_';
const SESSION_PREFIX = 'ai_connect_browser_session_';
const PAIRING_CODE_PREFIX = 'ai_connect_pairing_code_';
const PAIRING_REQUEST_PREFIX = 'ai_connect_pairing_request_';
const PAIRING_ATTEMPTS_PREFIX = 'ai_connect_pairing_attempts_';
const PAIRING_CODE_DIGITS = 8;
const PAIRING_CODE_PATTERN = /^\d{8}$/;
const MAX_PAIRING_CODE_TRIES = 5;

type PairingRecord = { code: string; secret: string; userId: string | null };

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

  /** So lange gilt der Code der Anmeldeseite, so lange wie die Anfrage des Assistenten. */
  static readonly PAIRING_TTL_MS = 15 * 60 * 1000;
  /** Falsche Codes pro Nutzer der App in {@link PAIRING_TTL_MS}, danach muss er warten. */
  static readonly MAX_PAIRING_ATTEMPTS = 10;
  /** Name des Cookies, das den Browser an den angezeigten Code bindet. */
  static readonly PAIRING_COOKIE_NAME = 'rocket_meals_ai_connect_pairing';

  constructor(private readonly deps: AiConnectAppHandoffDeps) {}

  /**
   * Code für die Anmeldeseite einer Anfrage des Assistenten. Die Seite zeigt ihn, der Nutzer tippt ihn in der
   * angemeldeten App ein ({@link confirmPairing}). Das Geheimnis kommt in ein Cookie dieses Browsers: Nur
   * er kann die Anmeldung danach abholen ({@link takePairedUser}), nicht wer nur den Code kennt.
   * Mit dem Geheimnis aus dem Cookie bleibt es beim Neuladen derselbe Code.
   */
  async getOrCreatePairing(requestId: string, browserSecret: unknown): Promise<{ code: string; browserSecret: string }> {
    const existing = await this.readPairing(requestId);
    if (existing && typeof browserSecret === 'string' && existing.secret === browserSecret && !existing.userId) {
      return { code: existing.code, browserSecret: existing.secret };
    }
    if (existing) {
      await this.deps.store.del(PAIRING_CODE_PREFIX + existing.code);
    }
    for (const _attempt of Array.from({ length: MAX_PAIRING_CODE_TRIES })) {
      const code = AiConnectAppHandoff.toDigits(await this.deps.randomString(PAIRING_CODE_DIGITS));
      const free = await this.deps.store.setIfAbsent({ key: PAIRING_CODE_PREFIX + code, value: requestId, ttlMs: AiConnectAppHandoff.PAIRING_TTL_MS });
      if (free) {
        const secret = await this.deps.randomString(SESSION_TOKEN_LENGTH);
        const record: PairingRecord = { code, secret, userId: null };
        await this.deps.store.set({ key: PAIRING_REQUEST_PREFIX + requestId, value: JSON.stringify(record), ttlMs: AiConnectAppHandoff.PAIRING_TTL_MS });
        return { code, browserSecret: secret };
      }
    }
    throw new Error('Could not find a free pairing code');
  }

  /**
   * Die App bestätigt den Code der Anmeldeseite für ihren Nutzer. Falsche Codes zählen pro Nutzer, so kann
   * auch ein angemeldeter Nutzer keine fremden Codes durchprobieren.
   */
  async confirmPairing(userId: string, rawCode: unknown): Promise<'ok' | 'invalid' | 'too_many_attempts'> {
    const attemptsKey = PAIRING_ATTEMPTS_PREFIX + userId;
    const attempts = Number.parseInt((await this.deps.store.get(attemptsKey)) ?? '0', 10) || 0;
    if (attempts >= AiConnectAppHandoff.MAX_PAIRING_ATTEMPTS) {
      return 'too_many_attempts';
    }
    const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';
    const requestId = PAIRING_CODE_PATTERN.test(code) ? await this.deps.store.get(PAIRING_CODE_PREFIX + code) : null;
    const record = requestId ? await this.readPairing(requestId) : null;
    if (!requestId || !record || record.code !== code || record.userId) {
      await this.deps.store.set({ key: attemptsKey, value: String(attempts + 1), ttlMs: AiConnectAppHandoff.PAIRING_TTL_MS });
      return 'invalid';
    }
    await this.deps.store.del(PAIRING_CODE_PREFIX + code);
    await this.deps.store.set({ key: PAIRING_REQUEST_PREFIX + requestId, value: JSON.stringify({ ...record, userId }), ttlMs: AiConnectAppHandoff.PAIRING_TTL_MS });
    return 'ok';
  }

  /** Ob der Code der Anfrage schon in der App bestätigt ist. Mehr verrät die Seite beim Nachfragen nicht. */
  async isPaired(requestId: string): Promise<boolean> {
    return !!(await this.readPairing(requestId))?.userId;
  }

  /** Holt die bestätigte Anmeldung ab, nur mit dem Geheimnis aus dem Cookie, und nur einmal. Legt die Browser-Sitzung an. */
  async takePairedUser(requestId: string, browserSecret: unknown): Promise<{ userId: string; sessionToken: string } | null> {
    const record = await this.readPairing(requestId);
    if (!record?.userId || typeof browserSecret !== 'string' || record.secret !== browserSecret) {
      return null;
    }
    if (!(await this.deps.store.setIfAbsent({ key: CODE_CLAIM_PREFIX + 'pairing_' + requestId, value: '1', ttlMs: AiConnectAppHandoff.PAIRING_TTL_MS }))) {
      return null;
    }
    await this.deps.store.del(PAIRING_REQUEST_PREFIX + requestId);
    return { userId: record.userId, sessionToken: await this.createSession(record.userId) };
  }

  private async readPairing(requestId: string): Promise<PairingRecord | null> {
    if (!requestId) {
      return null;
    }
    const raw = await this.deps.store.get(PAIRING_REQUEST_PREFIX + requestId);
    try {
      return raw ? (JSON.parse(raw) as PairingRecord) : null;
    } catch {
      return null;
    }
  }

  /** Ziffern aus einer zufälligen Zeichenkette. Leicht ungleich verteilt, für einen kurzlebigen Code mit Versuchsgrenze genug. */
  private static toDigits(random: string): string {
    return [...random]
      .slice(0, PAIRING_CODE_DIGITS)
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

  /**
   * Cookie-Optionen: nur unter dem Pfad von `ai-connect`, `SameSite=Lax`, damit es auch beim Öffnen aus
   * dem Anmeldefenster des Assistenten mitkommt (eine Navigation von fremder Seite), `Secure` bei https.
   */
  static buildCookieOptions(baseUrl: string): { httpOnly: boolean; secure: boolean; sameSite: 'lax'; path: string; maxAge: number } {
    const url = new URL(baseUrl);
    return { httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax', path: url.pathname || '/', maxAge: AiConnectAppHandoff.SESSION_TTL_MS };
  }
}
