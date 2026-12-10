import { TranslationLanguage } from 'repo-depkit-common';
import { AiConnectConsentPage } from '../AiConnectConsentPage';

const PUBLIC_URL = 'https://test.rocket-meals.de/rocket-meals/api';
const REQUEST = { clientName: '<script>Claude</script>', redirectHost: 'claude.ai', redirectOrigin: 'https://claude.ai' };

describe('AiConnectConsentPage', () => {
  it('picks the first supported language by weight, else German', () => {
    expect(AiConnectConsentPage.resolveLanguage('en-US,en;q=0.9,de;q=0.8')).toBe(TranslationLanguage.EN);
    expect(AiConnectConsentPage.resolveLanguage('nl;q=1, fr;q=0.5, en;q=0.7')).toBe(TranslationLanguage.EN);
    expect(AiConnectConsentPage.resolveLanguage('nl')).toBe(TranslationLanguage.DE);
    expect(AiConnectConsentPage.resolveLanguage(undefined)).toBe(TranslationLanguage.DE);
  });

  it('links only redirect based SSO providers back to the consent page', () => {
    const env = {
      AUTH_PROVIDERS: 'apple, google,ldap',
      AUTH_APPLE_DRIVER: 'openid',
      AUTH_APPLE_LABEL: 'Apple',
      AUTH_GOOGLE_DRIVER: 'openid',
      AUTH_LDAP_DRIVER: 'ldap',
    };
    const returnUrl = PUBLIC_URL + '/ai-connect/consent-page?request=abc';
    const links = AiConnectConsentPage.buildLoginLinks(env, PUBLIC_URL + '/', returnUrl);
    expect(links).toEqual([
      { label: 'Apple', url: PUBLIC_URL + '/auth/login/apple?redirect=' + encodeURIComponent(returnUrl) },
      { label: 'google', url: PUBLIC_URL + '/auth/login/google?redirect=' + encodeURIComponent(returnUrl) },
    ]);
    expect(AiConnectConsentPage.buildLoginLinks({}, PUBLIC_URL, returnUrl)).toEqual([]);
  });

  it('escapes the client name and allows forms only to itself and the redirect origin', () => {
    const page = AiConnectConsentPage.render({ kind: 'consent', request: REQUEST, requestId: 'req"1', consentToken: 'tok', consentUrl: PUBLIC_URL + '/ai-connect/consent', denyUrl: PUBLIC_URL + '/ai-connect/deny' }, TranslationLanguage.DE);
    expect(page.status).toBe(200);
    expect(page.html).not.toContain('<script>');
    expect(page.html).toContain('<strong>&lt;script&gt;Claude&lt;/script&gt;</strong>');
    expect(page.html).toContain('value="req&quot;1"');
    expect(page.html).toContain('name="consent_token" value="tok"');
    expect(page.contentSecurityPolicy).toContain("form-action 'self' https://claude.ai;");
    expect(page.contentSecurityPolicy).toContain("frame-ancestors 'none'");
  });

  it('renders login, expired and error states, right to left for Arabic', () => {
    const login = AiConnectConsentPage.render({ kind: 'login', request: REQUEST, loginLinks: [{ label: 'Apple', url: 'https://x/auth?a=1&b=2' }] }, TranslationLanguage.EN);
    expect(login.html).toContain('href="https://x/auth?a=1&amp;b=2"');
    expect(login.html).toContain('Continue with Apple');
    expect(AiConnectConsentPage.render({ kind: 'expired' }, TranslationLanguage.DE).status).toBe(410);
    const error = AiConnectConsentPage.render({ kind: 'error' }, TranslationLanguage.AR);
    expect(error.status).toBe(500);
    expect(error.html).toContain('dir="rtl"');
  });
});
