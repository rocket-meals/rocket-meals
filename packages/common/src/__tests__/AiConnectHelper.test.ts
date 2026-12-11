import { AiConnectHelper } from '../AiConnectHelper';

describe('AiConnectHelper', () => {
  it('builds the MCP server url below the backend url', () => {
    expect(AiConnectHelper.buildMcpServerUrl('https://test.rocket-meals.de/rocket-meals/api')).toBe('https://test.rocket-meals.de/rocket-meals/api/mcp');
    expect(AiConnectHelper.buildMcpServerUrl(' https://example.com/api// ')).toBe('https://example.com/api/mcp');
    expect(AiConnectHelper.buildBaseUrl('https://example.com')).toBe('https://example.com/ai-connect');
  });

  it('adds and reads the tenant of the MCP server url', () => {
    expect(AiConnectHelper.buildMcpServerUrl('https://example.com/api/', 'darmstadt')).toBe('https://example.com/api/mcp?tenant=darmstadt');
    expect(AiConnectHelper.buildMcpServerUrl('https://example.com/api', ' ')).toBe('https://example.com/api/mcp');
    expect(AiConnectHelper.buildMcpServerUrl('https://example.com/api', '../x')).toBe('https://example.com/api/mcp');
    expect(AiConnectHelper.parseTenantFromUrl('https://example.com/api/mcp?tenant=darmstadt')).toBe('darmstadt');
    expect(AiConnectHelper.parseTenantFromUrl('https://example.com/api/mcp')).toBeNull();
    expect(AiConnectHelper.parseTenantFromUrl('not a url')).toBeNull();
    expect(AiConnectHelper.parseTenantFromUrl(undefined)).toBeNull();
  });

  it('appends the request id to the consent page url', () => {
    expect(AiConnectHelper.buildConsentPageUrl('https://example.com/ai-connect/consent-page', 'r 1')).toBe('https://example.com/ai-connect/consent-page?request=r%201');
    expect(AiConnectHelper.buildConsentPageUrl('https://example.com/x?lang=de', 'r1')).toBe('https://example.com/x?lang=de&request=r1');
  });

  it('builds the handoff url and the MCP page url of the app button', () => {
    expect(AiConnectHelper.buildHandoffUrl('https://example.com/api/', 'a b')).toBe('https://example.com/api/ai-connect/handoff?code=a%20b');
    expect(AiConnectHelper.buildHandoffUrl('https://example.com/api', 'c1', 'darmstadt')).toBe('https://example.com/api/ai-connect/handoff?code=c1&tenant=darmstadt');
    expect(AiConnectHelper.buildHandoffUrl('https://example.com/api', 'c1', '../x')).toBe('https://example.com/api/ai-connect/handoff?code=c1');
    expect(AiConnectHelper.buildMcpPageUrl('https://example.com/api')).toBe('https://example.com/api/ai-connect/mcp-page');
    expect(AiConnectHelper.buildMcpPageUrl('https://example.com/api', 'darmstadt')).toBe('https://example.com/api/ai-connect/mcp-page?tenant=darmstadt');
  });
});
