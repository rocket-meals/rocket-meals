import { TranslationLanguage } from 'repo-depkit-common';
import { AiConnectConsentPage } from '../AiConnectConsentPage';

const PUBLIC_URL = 'https://test.rocket-meals.de/rocket-meals/api';
const REQUEST = { clientName: '<script>Claude</script>', redirectHost: 'claude.ai', redirectOrigin: 'https://claude.ai', redirectUri: 'https://claude.ai/api/mcp/auth_callback', tenant: null };
const BRANDING = { appName: 'Test Server', logoUrl: PUBLIC_URL + '/assets/logo-1', color: '#2563eb' };

describe('AiConnectConsentPage', () => {
  it('picks the first supported language by weight, else German', () => {
    expect(AiConnectConsentPage.resolveLanguage('en-US,en;q=0.9,de;q=0.8')).toBe(TranslationLanguage.EN);
    expect(AiConnectConsentPage.resolveLanguage('nl;q=1, fr;q=0.5, en;q=0.7')).toBe(TranslationLanguage.EN);
    expect(AiConnectConsentPage.resolveLanguage('nl')).toBe(TranslationLanguage.DE);
    expect(AiConnectConsentPage.resolveLanguage(undefined)).toBe(TranslationLanguage.DE);
  });

  it('links only redirect based SSO providers back to the consent page, with their icon', () => {
    const env = { AUTH_PROVIDERS: 'apple, google,ldap', AUTH_APPLE_DRIVER: 'openid', AUTH_APPLE_LABEL: 'Apple', AUTH_APPLE_ICON: 'apple', AUTH_GOOGLE_DRIVER: 'openid', AUTH_LDAP_DRIVER: 'ldap' };
    const returnUrl = PUBLIC_URL + '/ai-connect/consent-page?request=abc';
    expect(AiConnectConsentPage.buildLoginLinks(env, PUBLIC_URL + '/', returnUrl)).toEqual([
      { label: 'Apple', url: PUBLIC_URL + '/auth/login/apple?redirect=' + encodeURIComponent(returnUrl), icon: 'apple' },
      { label: 'google', url: PUBLIC_URL + '/auth/login/google?redirect=' + encodeURIComponent(returnUrl), icon: null },
    ]);
    expect(AiConnectConsentPage.buildLoginLinks({}, PUBLIC_URL, returnUrl)).toEqual([]);
  });

  it('offers the password login unless Directus disables it', () => {
    expect(AiConnectConsentPage.isPasswordLoginEnabled({})).toBe(true);
    expect(AiConnectConsentPage.isPasswordLoginEnabled({ AUTH_DISABLE_DEFAULT: 'true' })).toBe(false);
    expect(AiConnectConsentPage.isPasswordLoginEnabled({ AUTH_DISABLE_DEFAULT: true })).toBe(false);
  });

  it('names known assistants by their checked redirect host, others by their own name', () => {
    expect(AiConnectConsentPage.resolveAssistant(REQUEST)).toEqual({ name: 'Claude', icon: 'claude' });
    expect(AiConnectConsentPage.resolveAssistant({ ...REQUEST, redirectHost: 'chatgpt.com' })).toEqual({ name: 'ChatGPT', icon: 'openai' });
    expect(AiConnectConsentPage.resolveAssistant({ ...REQUEST, clientName: 'Cursor', redirectHost: 'localhost' })).toEqual({ name: 'Cursor', icon: null });
  });

  it('shows assistant, project, scopes, redirect and account on the consent page, escaped', () => {
    const page = AiConnectConsentPage.render({ kind: 'consent', branding: BRANDING, request: REQUEST, accountLabel: '<b>nils</b>', requestId: 'req"1', consentToken: 'tok', consentUrl: PUBLIC_URL + '/ai-connect/consent', denyUrl: PUBLIC_URL + '/ai-connect/deny', logoutUrl: PUBLIC_URL + '/ai-connect/logout' }, TranslationLanguage.DE);
    expect(page.status).toBe(200);
    expect(page.html).not.toContain('<script>');
    expect(page.html).toContain('<strong>Claude</strong> verbinden mit <strong>Test Server</strong>');
    expect(page.html).toContain('„&lt;script&gt;Claude&lt;/script&gt;“');
    expect(page.html).toContain('<strong>Claude</strong>');
    expect(page.html).toContain('src="' + PUBLIC_URL + '/assets/logo-1"');
    expect(page.html).toContain('https://claude.ai/api/mcp/auth_callback');
    expect(page.html).toContain('Angemeldet als &lt;b&gt;nils&lt;/b&gt;');
    expect(page.html).toContain('value="req&quot;1"');
    expect(page.html).toContain('<form method="post" action="' + PUBLIC_URL + '/ai-connect/logout"><input type="hidden" name="request" value="req&quot;1"><button type="submit" class="link">Abmelden</button></form>');
    expect(page.html).toContain('name="consent_token" value="tok"');
    expect(page.html).toContain('--project:#2563eb');
    expect(page.contentSecurityPolicy).toContain("form-action 'self' https://claude.ai;");
    expect(page.contentSecurityPolicy).toContain("frame-ancestors 'none'");
  });

  it('renders the login with password form, SSO links and errors', () => {
    const state = { kind: 'login' as const, branding: { ...BRANDING, color: 'red;}' }, request: REQUEST, requestId: 'abc', loginUrl: PUBLIC_URL + '/ai-connect/login', loginLinks: [{ label: 'Apple', url: 'https://x/auth?a=1&b=2', icon: 'apple' }], error: null, email: '', appCode: null };
    const login = AiConnectConsentPage.render(state, TranslationLanguage.EN);
    expect(login.status).toBe(200);
    expect(login.html).toContain('Connect <strong>Claude</strong> with <strong>Test Server</strong>');
    expect(login.html).toContain('name="password"');
    expect(login.html.indexOf('Sign in with Apple')).toBeLessThan(login.html.indexOf('<details class="staff"><summary class="button">For staff</summary>'));
    expect(login.html).not.toContain('<details class="staff" open>');
    expect(login.html).toContain('href="https://x/auth?a=1&amp;b=2"');
    expect(login.html).toContain('Sign in with Apple');
    expect(login.html).not.toContain('--project:red');
    const failed = AiConnectConsentPage.render({ ...state, error: 'invalid', email: 'a"b@example.com' }, TranslationLanguage.DE);
    expect(failed.status).toBe(401);
    expect(failed.html).toContain('E-Mail oder Passwort ist falsch.');
    expect(failed.html).toContain('value="a&quot;b@example.com"');
    expect(failed.html).toContain('<details class="staff" open>');
    expect(AiConnectConsentPage.render({ ...state, loginLinks: [] }, TranslationLanguage.DE).html).not.toContain('<details class="staff">');
    expect(AiConnectConsentPage.render({ ...state, error: 'otp' }, TranslationLanguage.DE).html).toContain('name="otp"');
    expect(AiConnectConsentPage.render({ ...state, loginUrl: null }, TranslationLanguage.DE).html).not.toContain('name="password"');
  });

  it('offers the one time code from the app below the sign in, with a paste button and the attempts left', () => {
    const appCode = { loginUrl: PUBLIC_URL + '/ai-connect/code-login', error: null, scriptNonce: 'n0nce' };
    const state = { kind: 'login' as const, branding: BRANDING, request: REQUEST, requestId: 'abc', loginUrl: PUBLIC_URL + '/ai-connect/login', loginLinks: [], error: null, email: '', appCode };
    const login = AiConnectConsentPage.render(state, TranslationLanguage.DE);
    expect(login.status).toBe(200);
    expect(login.html).toContain('<h2>Mit Einmal Code aus der App anmelden</h2>');
    expect(login.html).toContain('action="' + PUBLIC_URL + '/ai-connect/code-login"');
    expect(login.html).toContain('<input id="app-code" name="code"');
    expect(login.html).toContain('id="paste-code" class="button paste" hidden');
    expect(login.html).toContain('<script nonce="n0nce">');
    expect(login.html.indexOf('name="password"')).toBeLessThan(login.html.indexOf('id="app-code"'));
    expect(login.contentSecurityPolicy).toContain("script-src 'nonce-n0nce'");
    const wrong = AiConnectConsentPage.render({ ...state, appCode: { ...appCode, error: { attemptsLeft: 3 } } }, TranslationLanguage.DE);
    expect(wrong.status).toBe(401);
    expect(wrong.html).toContain('Noch 3 Versuche.');
    const blocked = AiConnectConsentPage.render({ ...state, appCode: { ...appCode, error: { attemptsLeft: 0 } } }, TranslationLanguage.DE);
    expect(blocked.html).toContain('Zu viele falsche Versuche.');
    expect(blocked.html).not.toContain('id="app-code"');
    expect(AiConnectConsentPage.render({ ...state, appCode: null }, TranslationLanguage.DE).contentSecurityPolicy).not.toContain('script-src');
  });

  it('renders expired and error states, right to left for Arabic', () => {
    expect(AiConnectConsentPage.render({ kind: 'expired', branding: BRANDING }, TranslationLanguage.DE).status).toBe(410);
    const error = AiConnectConsentPage.render({ kind: 'error', branding: BRANDING }, TranslationLanguage.AR);
    expect(error.status).toBe(500);
    expect(error.html).toContain('dir="rtl"');
  });


  it('renders the MCP address page with a copy button allowed only by its nonce and a sign out button', () => {
    const page = AiConnectConsentPage.render({ kind: 'mcp', branding: BRANDING, mcpUrl: PUBLIC_URL + '/mcp?tenant=darmstadt', signedIn: true, accountLabel: '<b>nils</b>', scriptNonce: 'n0nce', logoutUrl: PUBLIC_URL + '/ai-connect/logout', tenant: 'darmstadt' }, TranslationLanguage.DE);
    expect(page.status).toBe(200);
    expect(page.html).toContain('<code id="mcp-url" class="address">' + PUBLIC_URL + '/mcp?tenant=darmstadt</code>');
    expect(page.html).toContain('<script nonce="n0nce">');
    expect(page.html).toContain('Angemeldet als &lt;b&gt;nils&lt;/b&gt;');
    expect(page.html).toContain('name="tenant" value="darmstadt"');
    expect(page.html).toContain('class="link">Abmelden</button>');
    expect(page.html).toContain('schon angemeldet');
    expect(page.contentSecurityPolicy).toContain("script-src 'nonce-n0nce'");

    const signedOut = AiConnectConsentPage.render({ kind: 'mcp', branding: BRANDING, mcpUrl: PUBLIC_URL + '/mcp', signedIn: false, accountLabel: null, scriptNonce: 'n0nce', logoutUrl: PUBLIC_URL + '/ai-connect/logout', tenant: null }, TranslationLanguage.EN);
    expect(signedOut.html).toContain('you sign in with your account');
    expect(signedOut.html).not.toContain('Signed in as');
    expect(signedOut.html).not.toContain('/ai-connect/logout');
  });

  it('explains an expired or used app link', () => {
    const page = AiConnectConsentPage.render({ kind: 'handoff-expired', branding: BRANDING }, TranslationLanguage.DE);
    expect(page.status).toBe(410);
    expect(page.html).toContain('Im Browser anmelden');
  });
});
