import { AiConnectHelper } from '../AiConnectHelper';

describe('AiConnectHelper', () => {
  it('builds the MCP server url below the backend url', () => {
    expect(AiConnectHelper.buildMcpServerUrl('https://test.rocket-meals.de/rocket-meals/api')).toBe('https://test.rocket-meals.de/rocket-meals/api/mcp');
    expect(AiConnectHelper.buildMcpServerUrl(' https://example.com/api// ')).toBe('https://example.com/api/mcp');
    expect(AiConnectHelper.buildBaseUrl('https://example.com')).toBe('https://example.com/ai-connect');
  });

  it('appends the request id to the consent page url', () => {
    expect(AiConnectHelper.buildConsentPageUrl('https://example.com/ai-connect/consent-page', 'r 1')).toBe('https://example.com/ai-connect/consent-page?request=r%201');
    expect(AiConnectHelper.buildConsentPageUrl('https://example.com/x?lang=de', 'r1')).toBe('https://example.com/x?lang=de&request=r1');
  });
});
