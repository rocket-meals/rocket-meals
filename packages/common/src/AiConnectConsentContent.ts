import { AiConnectTranslationKeys } from './translations/AiConnectTranslationKeys';
import { interpolateTranslation } from './translations/TranslationHelper';

/**
 * Inhalt der Zustimmung "KI Assistent mit meinem Konto verbinden", einmal für beide Darstellungen:
 * die HTML-Seite des Backends (`AiConnectConsentPage`) und den Screen der App. Beide zeichnen nur, was
 * hier gebaut wird. Texte kommen aus {@link AiConnectTranslationKeys}, die Liste der Rechte steht hier.
 */

/** Ein Stück Text, Namen (Assistent, App) sind fett. */
export type AiConnectTextPart = { text: string; strong: boolean };

export type AiConnectAssistantIcon = 'claude' | 'openai' | null;

/** Was zur offenen Anfrage über `GET /ai-connect/request-info` bekannt ist. */
export type AiConnectConsentRequest = {
  /** Selbst gewählter Name aus der dynamischen Registrierung, nicht geprüft. */
  clientName: string;
  /** Host der geprüften Rücksprungadresse, daran wird der Assistent erkannt. */
  redirectHost: string;
  redirectUri: string;
};

export type AiConnectConsentInput = {
  request: AiConnectConsentRequest;
  appName: string;
  /** E-Mail oder Name des angemeldeten Kontos. */
  accountLabel?: string | null;
};

export type AiConnectConsentContentValue = {
  assistant: { name: string; icon: AiConnectAssistantIcon };
  title: AiConnectTextPart[];
  /** Nur wenn sich die Anwendung anders nennt als der erkannte Assistent. */
  clientHint: string | null;
  scopeIntro: AiConnectTextPart[];
  scopes: string[];
  warning: string;
  redirectLabel: string;
  redirectUri: string;
  allow: string;
  deny: string;
  signedInAs: string | null;
  privacyHint: string;
};

/** Liefert den Text zu einem Key in der Sprache des Nutzers, Platzhalter `{{name}}` noch offen. */
export type AiConnectTranslate = (key: AiConnectTranslationKeys) => string;

const ASSISTANTS: readonly { hosts: readonly string[]; name: string; icon: AiConnectAssistantIcon }[] = [
  { hosts: ['claude.ai', 'claude.com'], name: 'Claude', icon: 'claude' },
  { hosts: ['chatgpt.com', 'openai.com'], name: 'ChatGPT', icon: 'openai' },
];

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export class AiConnectConsentContent {
  /** Was der Assistent darf, in dieser Reihenfolge angezeigt. */
  static readonly SCOPE_KEYS: readonly AiConnectTranslationKeys[] = [
    AiConnectTranslationKeys.ai_connect_scope_menu,
    AiConnectTranslationKeys.ai_connect_scope_profile,
    AiConnectTranslationKeys.ai_connect_scope_feedback,
    AiConnectTranslationKeys.ai_connect_scope_all,
  ];

  /** Name und Icon des Assistenten nach dem geprüften Rücksprung-Host, sonst sein selbst gewählter Name. */
  static resolveAssistant(request: Pick<AiConnectConsentRequest, 'clientName' | 'redirectHost'>): { name: string; icon: AiConnectAssistantIcon } {
    const host = request.redirectHost.toLowerCase();
    const known = ASSISTANTS.find(assistant => assistant.hosts.some(candidate => host === candidate || host.endsWith('.' + candidate)));
    return known ? { name: known.name, icon: known.icon } : { name: request.clientName, icon: null };
  }

  /** Setzt Platzhalter ein, die genannten als fette Teile. */
  static toParts(template: string, strong: Record<string, string>, plain: Record<string, string> = {}): AiConnectTextPart[] {
    const parts: AiConnectTextPart[] = [];
    const state = { lastIndex: 0 };
    for (const match of template.matchAll(PLACEHOLDER)) {
      const name = match[1] ?? '';
      const index = match.index ?? 0;
      const isStrong = name in strong;
      const value = isStrong ? strong[name] : plain[name];
      if (value === undefined) {
        continue;
      }
      parts.push({ text: template.slice(state.lastIndex, index), strong: false });
      parts.push({ text: value, strong: isStrong });
      state.lastIndex = index + match[0].length;
    }
    parts.push({ text: template.slice(state.lastIndex), strong: false });
    return parts.filter(part => part.text.length > 0);
  }

  /** Titel "Claude verbinden mit App", auch für die Anmeldung. */
  static buildTitle(translate: AiConnectTranslate, assistantName: string, appName: string): AiConnectTextPart[] {
    return AiConnectConsentContent.toParts(translate(AiConnectTranslationKeys.ai_connect_connect_title), { assistant: assistantName, app: appName });
  }

  static build(input: AiConnectConsentInput, translate: AiConnectTranslate): AiConnectConsentContentValue {
    const assistant = AiConnectConsentContent.resolveAssistant(input.request);
    const app = input.appName;
    const clientName = input.request.clientName.trim();
    return {
      assistant,
      title: AiConnectConsentContent.buildTitle(translate, assistant.name, app),
      clientHint: clientName.toLowerCase() === assistant.name.toLowerCase() ? null : interpolateTranslation(translate(AiConnectTranslationKeys.ai_connect_client_identifies), { client: clientName }),
      scopeIntro: AiConnectConsentContent.toParts(translate(AiConnectTranslationKeys.ai_connect_scope_intro), { assistant: assistant.name, app }),
      scopes: AiConnectConsentContent.SCOPE_KEYS.map(key => translate(key)),
      warning: interpolateTranslation(translate(AiConnectTranslationKeys.ai_connect_all_data_warning), { app }),
      redirectLabel: translate(AiConnectTranslationKeys.ai_connect_redirects_to),
      redirectUri: input.request.redirectUri,
      allow: translate(AiConnectTranslationKeys.ai_connect_allow),
      deny: translate(AiConnectTranslationKeys.ai_connect_deny),
      signedInAs: input.accountLabel ? interpolateTranslation(translate(AiConnectTranslationKeys.ai_connect_signed_in_as), { account: input.accountLabel }) : null,
      privacyHint: translate(AiConnectTranslationKeys.ai_connect_privacy_hint),
    };
  }
}
