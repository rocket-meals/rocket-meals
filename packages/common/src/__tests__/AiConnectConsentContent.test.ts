import { AiConnectConsentContent } from '../AiConnectConsentContent';
import { aiConnectTranslations } from '../translations/aiConnectTranslations';
import { TranslationLanguage } from '../translations/TranslationLanguage';

const translate = (key: string) => aiConnectTranslations[key]?.[TranslationLanguage.DE] ?? key;
const REQUEST = { clientName: 'Claude', redirectHost: 'claude.ai', redirectUri: 'https://claude.ai/api/mcp/auth_callback' };

describe('AiConnectConsentContent', () => {
  it('recognizes the assistant by the redirect host, not by the chosen name', () => {
    expect(AiConnectConsentContent.resolveAssistant(REQUEST)).toEqual({ name: 'Claude', icon: 'claude' });
    expect(AiConnectConsentContent.resolveAssistant({ clientName: 'Claude', redirectHost: 'evil.example' })).toEqual({ name: 'Claude', icon: null });
    expect(AiConnectConsentContent.resolveAssistant({ clientName: 'X', redirectHost: 'chatgpt.com' }).icon).toBe('openai');
  });

  it('builds the same content for both screens', () => {
    const content = AiConnectConsentContent.build({ request: REQUEST, appName: 'Test Server', accountLabel: 'a@example.com' }, translate);
    expect(content.title).toEqual([
      { text: 'Claude', strong: true },
      { text: ' verbinden mit ', strong: false },
      { text: 'Test Server', strong: true },
    ]);
    expect(content.clientHint).toBeNull();
    expect(content.scopes).toHaveLength(4);
    expect(content.warning).toContain('in Test Server.');
    expect(content.signedInAs).toBe('Angemeldet als a@example.com');
    expect(content.allow).toBe('Zugriff erlauben');
  });

  it('names a client that calls itself differently', () => {
    const content = AiConnectConsentContent.build({ request: { ...REQUEST, clientName: 'Other Tool' }, appName: 'App' }, translate);
    expect(content.clientHint).toContain('Other Tool');
    expect(content.signedInAs).toBeNull();
  });

  it('keeps unknown placeholders as text', () => {
    expect(AiConnectConsentContent.toParts('{{a}} and {{b}}', { a: 'A' })).toEqual([
      { text: 'A', strong: true },
      { text: ' and {{b}}', strong: false },
    ]);
  });
});
