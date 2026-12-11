import { ServerHelper } from '../ServerHelper';

describe('ServerHelper.findAppSchemeForServerUrl', () => {
  it('finds the native app scheme of a known server', () => {
    expect(ServerHelper.findAppSchemeForServerUrl('https://test.rocket-meals.de/rocket-meals/api')).toBe('app-rocket-meals');
    expect(ServerHelper.findAppSchemeForServerUrl('https://SWOSY.rocket-meals.de/rocket-meals/api/')).toBe('app-rocket-meals-swosy');
  });

  it('returns null for unknown servers and servers without a native app', () => {
    expect(ServerHelper.findAppSchemeForServerUrl('http://127.0.0.1:8055')).toBeNull();
    expect(ServerHelper.findAppSchemeForServerUrl(ServerHelper.DARMSTADT_SERVER_CONFIG.server_url)).toBeNull();
    expect(ServerHelper.findAppSchemeForServerUrl(undefined)).toBeNull();
  });
});
