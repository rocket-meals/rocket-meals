import { AiConnectHelper } from '../AiConnectHelper';

describe('AiConnectHelper', () => {
  it('builds the MCP server url below the backend url', () => {
    expect(AiConnectHelper.buildMcpServerUrl('https://test.rocket-meals.de/rocket-meals/api')).toBe('https://test.rocket-meals.de/rocket-meals/api/ai-connect/mcp');
    expect(AiConnectHelper.buildMcpServerUrl(' https://example.com/api// ')).toBe('https://example.com/api/ai-connect/mcp');
    expect(AiConnectHelper.buildBaseUrl('https://example.com')).toBe('https://example.com/ai-connect');
  });

  it('builds paths relative to the backend', () => {
    expect(AiConnectHelper.buildPath(AiConnectHelper.CONSENT_SUB_PATH)).toBe('/ai-connect/consent');
    expect(AiConnectHelper.buildRequestInfoPath('a b')).toBe('/ai-connect/request/a%20b');
  });

  it('appends the request id to the consent page url', () => {
    expect(AiConnectHelper.buildConsentPageUrl('https://app.example/public/ai-connect', 'r1')).toBe('https://app.example/public/ai-connect?request=r1');
    expect(AiConnectHelper.buildConsentPageUrl('https://app.example/x?fullscreen=true', 'r1')).toBe('https://app.example/x?fullscreen=true&request=r1');
  });

  it('parses the request info', () => {
    expect(AiConnectHelper.parseRequestInfo({ clientName: 'Claude', redirectHost: 'claude.ai' })).toEqual({ clientName: 'Claude', redirectHost: 'claude.ai' });
    expect(AiConnectHelper.parseRequestInfo({ clientName: 'Claude', redirectHost: '' })).toBeNull();
    expect(AiConnectHelper.parseRequestInfo({ clientName: 1, redirectHost: 'claude.ai' })).toBeNull();
    expect(AiConnectHelper.parseRequestInfo(null)).toBeNull();
  });

  it('parses the decision result', () => {
    expect(AiConnectHelper.parseDecisionResult({ redirectUrl: 'https://claude.ai/cb?code=1' })).toEqual({ redirectUrl: 'https://claude.ai/cb?code=1' });
    expect(AiConnectHelper.parseDecisionResult({ redirectUrl: '' })).toBeNull();
    expect(AiConnectHelper.parseDecisionResult('x')).toBeNull();
  });

  it('reads the request param from strings and arrays', () => {
    expect(AiConnectHelper.parseRequestParam('abc')).toBe('abc');
    expect(AiConnectHelper.parseRequestParam(['abc', 'def'])).toBe('abc');
    expect(AiConnectHelper.parseRequestParam(' ')).toBeNull();
    expect(AiConnectHelper.parseRequestParam(undefined)).toBeNull();
  });
});
