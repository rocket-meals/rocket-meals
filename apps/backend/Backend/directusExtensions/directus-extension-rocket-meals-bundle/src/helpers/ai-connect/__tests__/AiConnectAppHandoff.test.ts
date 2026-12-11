import { MemoryKeyValueStore } from '../../RedisHelper';
import { AiConnectAppHandoff } from '../AiConnectAppHandoff';

function createHandoff() {
  const clock = { now: Date.parse('2026-12-11T10:00:00Z') };
  const random = { counter: 0 };
  const store = new MemoryKeyValueStore(() => clock.now);
  const handoff = new AiConnectAppHandoff({
    store,
    randomString: async length => {
      random.counter += 1;
      return String(random.counter).padStart(length, 'x');
    },
  });
  return { handoff, clock };
}

describe('AiConnectAppHandoff', () => {
  it('redeems a code exactly once and signs the browser in', async () => {
    const { handoff } = createHandoff();
    const code = await handoff.issueCode('user-1');
    const first = await handoff.redeemCode(code);
    expect(first?.userId).toBe('user-1');
    expect(await handoff.getUserOfSession(first?.sessionToken)).toBe('user-1');
    expect(await handoff.redeemCode(code)).toBeNull();
  });

  it('rejects unknown, malformed and expired codes', async () => {
    const { handoff, clock } = createHandoff();
    expect(await handoff.redeemCode('y'.repeat(48))).toBeNull();
    expect(await handoff.redeemCode('short')).toBeNull();
    expect(await handoff.redeemCode(undefined)).toBeNull();
    const code = await handoff.issueCode('user-1');
    clock.now += AiConnectAppHandoff.CODE_TTL_MS + 1;
    expect(await handoff.redeemCode(code)).toBeNull();
  });

  it('ends the browser session after its lifetime', async () => {
    const { handoff, clock } = createHandoff();
    const result = await handoff.redeemCode(await handoff.issueCode('user-1'));
    clock.now += AiConnectAppHandoff.SESSION_TTL_MS + 1;
    expect(await handoff.getUserOfSession(result?.sessionToken)).toBeNull();
    expect(await handoff.getUserOfSession('not a token')).toBeNull();
  });

  it('reads its cookie and scopes it to the ai-connect path', () => {
    expect(AiConnectAppHandoff.readSessionCookie('a=1; ' + AiConnectAppHandoff.SESSION_COOKIE_NAME + '=abc; b=2')).toBe('abc');
    expect(AiConnectAppHandoff.readSessionCookie('a=1')).toBeNull();
    expect(AiConnectAppHandoff.readSessionCookie(undefined)).toBeNull();
    expect(AiConnectAppHandoff.buildCookieOptions('https://test.rocket-meals.de/rocket-meals/api/ai-connect')).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/rocket-meals/api/ai-connect',
      maxAge: AiConnectAppHandoff.SESSION_TTL_MS,
    });
    expect(AiConnectAppHandoff.buildCookieOptions('http://localhost:8055/ai-connect').secure).toBe(false);
  });

  it('signs in with a login code from the app once, with a limit of wrong attempts per request', async () => {
    const { handoff } = createHandoff();
    const code = await handoff.issueLoginCode('user-1');
    expect(code).toMatch(/^\d{8}$/);
    const wrongCode = code === '00000000' ? '11111111' : '00000000';
    expect(await handoff.redeemLoginCode(wrongCode, 'request-1')).toEqual({ kind: 'invalid', attemptsLeft: 4 });
    const result = await handoff.redeemLoginCode(code.slice(0, 4) + ' ' + code.slice(4), 'request-1');
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? await handoff.getUserOfSession(result.sessionToken) : null).toBe('user-1');
    expect((await handoff.redeemLoginCode(code, 'request-2')).kind).toBe('invalid');
  });

  it('blocks a request after too many wrong login codes', async () => {
    const { handoff } = createHandoff();
    const code = await handoff.issueLoginCode('user-1');
    const wrongCode = code === '00000000' ? '11111111' : '00000000';
    for (const _try of Array.from({ length: AiConnectAppHandoff.MAX_LOGIN_CODE_ATTEMPTS })) {
      await handoff.redeemLoginCode(wrongCode, 'request-1');
    }
    expect(await handoff.redeemLoginCode(code, 'request-1')).toEqual({ kind: 'invalid', attemptsLeft: 0 });
    expect((await handoff.redeemLoginCode(code, 'request-2')).kind).toBe('ok');
  });

  it('expires a login code after its lifetime', async () => {
    const { handoff, clock } = createHandoff();
    const code = await handoff.issueLoginCode('user-1');
    clock.now += AiConnectAppHandoff.LOGIN_CODE_TTL_MS + 1;
    expect((await handoff.redeemLoginCode(code, 'request-1')).kind).toBe('invalid');
  });
});
