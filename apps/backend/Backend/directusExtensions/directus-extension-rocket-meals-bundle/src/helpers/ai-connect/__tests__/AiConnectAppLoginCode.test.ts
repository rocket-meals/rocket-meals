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
      return (String(random.counter).padStart(4, '0').repeat(Math.ceil(length / 4)) + 'x'.repeat(length)).slice(0, length);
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
    expect(AiConnectAppHandoff.readCookie('a=1; ' + AiConnectAppHandoff.SESSION_COOKIE_NAME + '=abc; b=2', AiConnectAppHandoff.SESSION_COOKIE_NAME)).toBe('abc');
    expect(AiConnectAppHandoff.readCookie('a=1', 'x')).toBeNull();
    expect(AiConnectAppHandoff.readCookie(undefined, 'x')).toBeNull();
    expect(AiConnectAppHandoff.buildCookieOptions('https://test.rocket-meals.de/rocket-meals/api/ai-connect')).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/rocket-meals/api/ai-connect',
      maxAge: AiConnectAppHandoff.SESSION_TTL_MS,
    });
    expect(AiConnectAppHandoff.buildCookieOptions('http://localhost:8055/ai-connect').secure).toBe(false);
  });

  it('pairs the browser that shows the code with the user who enters it in the app', async () => {
    const { handoff } = createHandoff();
    const pairing = await handoff.getOrCreatePairing('request-1', null);
    expect(pairing.code).toMatch(/^\d{8}$/);
    expect(await handoff.getOrCreatePairing('request-1', pairing.browserSecret)).toEqual(pairing);
    expect(await handoff.isPaired('request-1')).toBe(false);
    expect(await handoff.confirmPairing('user-1', pairing.code.slice(0, 4) + ' ' + pairing.code.slice(4))).toBe('ok');
    expect(await handoff.isPaired('request-1')).toBe(true);
    expect(await handoff.confirmPairing('user-2', pairing.code)).toBe('invalid');
    expect(await handoff.takePairedUser('request-1', 'other browser')).toBeNull();
    const taken = await handoff.takePairedUser('request-1', pairing.browserSecret);
    expect(taken?.userId).toBe('user-1');
    expect(await handoff.getUserOfSession(taken?.sessionToken)).toBe('user-1');
    expect(await handoff.takePairedUser('request-1', pairing.browserSecret)).toBeNull();
  });

  it('limits wrong codes per user of the app', async () => {
    const { handoff } = createHandoff();
    const pairing = await handoff.getOrCreatePairing('request-1', null);
    const wrongCode = pairing.code === '99999999' ? '11111111' : '99999999';
    for (const _try of Array.from({ length: AiConnectAppHandoff.MAX_PAIRING_ATTEMPTS })) {
      expect(await handoff.confirmPairing('user-1', wrongCode)).toBe('invalid');
    }
    expect(await handoff.confirmPairing('user-1', pairing.code)).toBe('too_many_attempts');
    expect(await handoff.confirmPairing('user-2', pairing.code)).toBe('ok');
  });

  it('expires the code with the request', async () => {
    const { handoff, clock } = createHandoff();
    const pairing = await handoff.getOrCreatePairing('request-1', null);
    clock.now += AiConnectAppHandoff.PAIRING_TTL_MS + 1;
    expect(await handoff.confirmPairing('user-1', pairing.code)).toBe('invalid');
  });
});
