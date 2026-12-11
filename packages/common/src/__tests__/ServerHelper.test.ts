import { ServerHelper } from '../ServerHelper';

describe('ServerHelper.findWebUrlForServerUrl', () => {
  it('finds the web app of a known server', () => {
    expect(ServerHelper.findWebUrlForServerUrl('https://test.rocket-meals.de/rocket-meals/api')).toBe('https://rocket-meals.de/rocket-meals');
    expect(ServerHelper.findWebUrlForServerUrl('https://SWOSY.rocket-meals.de/rocket-meals/api/')).toBe('https://rocket-meals.de/swosy');
  });

  it('returns null for unknown or missing servers', () => {
    expect(ServerHelper.findWebUrlForServerUrl('http://127.0.0.1:8055')).toBeNull();
    expect(ServerHelper.findWebUrlForServerUrl(undefined)).toBeNull();
  });
});
