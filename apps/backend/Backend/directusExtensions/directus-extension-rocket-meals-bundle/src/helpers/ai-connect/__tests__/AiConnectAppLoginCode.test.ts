import { MemoryKeyValueStore } from '../../RedisHelper';
import { AiConnectAppLoginCode } from '../AiConnectAppLoginCode';

function createLoginCode() {
  const clock = { now: Date.parse('2026-12-11T10:00:00Z') };
  const random = { counter: 0 };
  const store = new MemoryKeyValueStore(() => clock.now);
  const loginCode = new AiConnectAppLoginCode({
    store,
    randomString: async length => {
      random.counter += 1;
      return (String(random.counter).padStart(4, '0').repeat(Math.ceil(length / 4)) + 'x'.repeat(length)).slice(0, length);
    },
  });
  return { loginCode, clock };
}

function wrongCodeFor(code: string): string {
  return code === '99999999' ? '11111111' : '99999999';
}

describe('AiConnectAppLoginCode', () => {
  it('signs a browser in automatically with the handoff link of the app, once', async () => {
    const { loginCode, clock } = createLoginCode();
    const code = await loginCode.issueHandoffCode('user-1');
    const result = await loginCode.redeemHandoffCode(code);
    expect(result?.userId).toBe('user-1');
    expect(await loginCode.getUserOfSession(result?.sessionToken)).toBe('user-1');
    expect(await loginCode.redeemHandoffCode(code)).toBeNull();
    expect(await loginCode.redeemHandoffCode('short')).toBeNull();
    const late = await loginCode.issueHandoffCode('user-1');
    clock.now += AiConnectAppLoginCode.HANDOFF_CODE_TTL_MS + 1;
    expect(await loginCode.redeemHandoffCode(late)).toBeNull();
  });

  it('signs the browser out', async () => {
    const { loginCode } = createLoginCode();
    const result = await loginCode.redeemHandoffCode(await loginCode.issueHandoffCode('user-1'));
    await loginCode.endSession(result?.sessionToken);
    expect(await loginCode.getUserOfSession(result?.sessionToken)).toBeNull();
    await expect(loginCode.endSession(undefined)).resolves.toBeUndefined();
  });

  it('signs a browser in with a code from the app, once', async () => {
    const { loginCode } = createLoginCode();
    const code = await loginCode.issueCode('user-1');
    expect(code).toMatch(/^\d{8}$/);
    const result = await loginCode.redeemCode(code.slice(0, 4) + ' ' + code.slice(4), 'request-1');
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? await loginCode.getUserOfSession(result.sessionToken) : null).toBe('user-1');
    expect((await loginCode.redeemCode(code, 'request-2')).kind).toBe('invalid');
  });

  it('allows only a few wrong codes per request of the assistant', async () => {
    const { loginCode } = createLoginCode();
    const code = await loginCode.issueCode('user-1');
    expect(await loginCode.redeemCode(wrongCodeFor(code), 'request-1')).toEqual({ kind: 'invalid', attemptsLeft: AiConnectAppLoginCode.MAX_ATTEMPTS - 1 });
    for (const _try of Array.from({ length: AiConnectAppLoginCode.MAX_ATTEMPTS - 1 })) {
      await loginCode.redeemCode(wrongCodeFor(code), 'request-1');
    }
    expect(await loginCode.redeemCode(code, 'request-1')).toEqual({ kind: 'invalid', attemptsLeft: 0 });
    expect((await loginCode.redeemCode(code, 'request-2')).kind).toBe('ok');
  });

  it('expires codes and sessions', async () => {
    const { loginCode, clock } = createLoginCode();
    const expiring = await loginCode.issueCode('user-1');
    clock.now += AiConnectAppLoginCode.CODE_TTL_MS + 1;
    expect((await loginCode.redeemCode(expiring, 'request-1')).kind).toBe('invalid');
    const result = await loginCode.redeemCode(await loginCode.issueCode('user-1'), 'request-2');
    clock.now += AiConnectAppLoginCode.SESSION_TTL_MS + 1;
    expect(result.kind === 'ok' ? await loginCode.getUserOfSession(result.sessionToken) : 'not ok').toBeNull();
    expect(await loginCode.getUserOfSession('not a token')).toBeNull();
  });

  it('reads its cookie and scopes it to the ai-connect path', () => {
    expect(AiConnectAppLoginCode.readCookie('a=1; ' + AiConnectAppLoginCode.SESSION_COOKIE_NAME + '=abc; b=2', AiConnectAppLoginCode.SESSION_COOKIE_NAME)).toBe('abc');
    expect(AiConnectAppLoginCode.readCookie(undefined, 'x')).toBeNull();
    expect(AiConnectAppLoginCode.buildCookieOptions('https://test.rocket-meals.de/rocket-meals/api/ai-connect')).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/rocket-meals/api/ai-connect',
      maxAge: AiConnectAppLoginCode.SESSION_TTL_MS,
    });
  });
});
