import { AiConnectConsentContent, AiConnectHelper, AiConnectTextPart, normalizeTranslationLanguage, TranslationLanguage } from 'repo-depkit-common';
import { HtmlEscapeHelper } from '../html/HtmlEscapeHelper';
import { BACKEND_DEFAULT_TRANSLATION_LANGUAGE, BackendTranslator } from '../translations/BackendTranslator';
import { BackendTranslationKeys } from '../translations/BackendTranslationKeys';
import { AiConnectRequestInfo } from './AiConnectOAuthService';

/**
 * Die Seiten von `ai-connect`, vom Backend selbst als HTML ausgeliefert, ohne JavaScript.
 *
 * - Anmelden wie in der App: zuerst die
 *   SSO-Anbieter aus `AUTH_PROVIDERS`, darunter "Für Mitarbeitende" mit E-Mail und Passwort. SSO läuft über Directus im Sitzungsmodus und leitet zurück, weil
 *   die Seite auf dem Host von `PUBLIC_URL` liegt.
 * - Zustimmen: oben Assistent und Projekt mit Icon, darunter was der Assistent darf, die geprüfte
 *   Rücksprungadresse und wer angemeldet ist. Zustimmen und Ablehnen sind Formulare mit Einmal-Token.
 * - MCP-Adresse (`kind: 'mcp'`): Ziel von "Im Browser anmelden" in der App. Zeigt die Adresse zum Kopieren,
 *   mit einem kleinen Skript für den Kopieren-Knopf (Nonce in der CSP).
 * - Wer angemeldet ist, kann sich auf der Zustimmung und der MCP-Seite abmelden (Formular an `/logout`).
 * - Unter der Anmeldung: Einmal-Code aus der App einfügen. Nur dafür gibt es ein kleines Skript (Einfügen-Knopf),
 *   erlaubt per Nonce in der CSP. Ohne Skript tippt man den Code einfach ab.
 */

export type AiConnectLoginLink = { label: string; url: string; icon: string | null };

/** Name, Logo und Farbe des Projekts aus den Directus-Einstellungen. */
export type AiConnectBranding = { appName: string; logoUrl: string | null; color: string | null };

export type AiConnectLoginError = 'invalid' | 'otp' | null;

/** Falscher Einmal-Code: wie viele Versuche diese Anfrage noch hat. */
export type AiConnectAppCodeError = { attemptsLeft: number } | null;

/** Einmal-Code aus der App: Formular unter der Anmeldung. */
export type AiConnectAppCodeForm = { loginUrl: string; error: AiConnectAppCodeError; scriptNonce: string };

export type AiConnectConsentPageState = { kind: 'login'; branding: AiConnectBranding; request: AiConnectRequestInfo; requestId: string; loginUrl: string | null; loginLinks: AiConnectLoginLink[]; error: AiConnectLoginError; email: string; appCode: AiConnectAppCodeForm | null } | { kind: 'consent'; branding: AiConnectBranding; request: AiConnectRequestInfo; accountLabel: string | null; requestId: string; consentToken: string; consentUrl: string; denyUrl: string; logoutUrl: string } | { kind: 'mcp'; branding: AiConnectBranding; mcpUrl: string; signedIn: boolean; accountLabel: string | null; scriptNonce: string; logoutUrl: string; tenant: string | null } | { kind: 'expired'; branding: AiConnectBranding } | { kind: 'handoff-expired'; branding: AiConnectBranding } | { kind: 'error'; branding: AiConnectBranding };

export type AiConnectConsentPageResult = { status: number; html: string; contentSecurityPolicy: string };

type Text = (key: BackendTranslationKeys, params?: Record<string, string>) => string;
/** Text mit offenen Platzhaltern, für `AiConnectConsentContent`. */
type RawText = (key: BackendTranslationKeys) => string;

/** Nur diese Treiber melden über eine Weiterleitung an. `ldap` bräuchte ein eigenes Formular. */
const REDIRECT_LOGIN_DRIVERS = ['openid', 'oauth2', 'saml'];
const RTL_LANGUAGES: readonly TranslationLanguage[] = [TranslationLanguage.AR];

export class AiConnectConsentPage {
  /** Erste unterstützte Sprache aus `Accept-Language`, nach Gewicht sortiert. Sonst Deutsch. */
  static resolveLanguage(acceptLanguage: string | null | undefined): TranslationLanguage {
    const entries = String(acceptLanguage ?? '')
      .split(',')
      .map((part, index) => {
        const [tag, ...params] = part.trim().split(';');
        const quality = params.map(param => param.trim()).find(param => param.startsWith('q='));
        const weight = quality ? Number.parseFloat(quality.slice(2)) : 1;
        return { tag: tag ?? '', weight: Number.isNaN(weight) ? 0 : weight, index };
      })
      .filter(entry => entry.tag.length > 0 && entry.weight > 0)
      .sort((a, b) => b.weight - a.weight || a.index - b.index);
    const match = entries.map(entry => normalizeTranslationLanguage(entry.tag)).find(language => language !== undefined);
    return match ?? BACKEND_DEFAULT_TRANSLATION_LANGUAGE;
  }

  /** Anmeldelinks für alle SSO-Anbieter aus `AUTH_PROVIDERS`, die zurück auf `returnUrl` leiten. */
  static buildLoginLinks(env: Record<string, unknown>, publicUrl: string, returnUrl: string): AiConnectLoginLink[] {
    const rawProviders = env['AUTH_PROVIDERS'];
    const providers = (Array.isArray(rawProviders) ? rawProviders.map(String) : String(rawProviders ?? '').split(',')).map(provider => provider.trim()).filter(provider => provider.length > 0);
    return providers
      .filter(provider => REDIRECT_LOGIN_DRIVERS.includes(String(env['AUTH_' + provider.toUpperCase() + '_DRIVER'] ?? '').toLowerCase()))
      .map(provider => {
        const label = env['AUTH_' + provider.toUpperCase() + '_LABEL'];
        const icon = env['AUTH_' + provider.toUpperCase() + '_ICON'];
        return {
          label: typeof label === 'string' && label.length > 0 ? label : provider,
          url: AiConnectHelper.normalizeBackendUrl(publicUrl) + '/auth/login/' + encodeURIComponent(provider) + '?redirect=' + encodeURIComponent(returnUrl),
          icon: typeof icon === 'string' && icon.length > 0 ? icon : null,
        };
      });
  }

  /** Ob die Anmeldung mit E-Mail und Passwort von Directus an ist (`AUTH_DISABLE_DEFAULT`). */
  static isPasswordLoginEnabled(env: Record<string, unknown>): boolean {
    const disabled = env['AUTH_DISABLE_DEFAULT'];
    return !(disabled === true || String(disabled).toLowerCase() === 'true');
  }

  /** Name und Icon des Assistenten nach dem geprüften Rücksprung-Host (`AiConnectConsentContent`). */
  static resolveAssistant(request: AiConnectRequestInfo) {
    return AiConnectConsentContent.resolveAssistant(request);
  }

  static render(state: AiConnectConsentPageState, language: TranslationLanguage): AiConnectConsentPageResult {
    const translate = BackendTranslator.getTranslator(language);
    const text: Text = (key, params) => HtmlEscapeHelper.escapeHtml(translate(key, params));
    const raw: RawText = key => translate(key);
    const formActions = state.kind === 'consent' ? " 'self' " + state.request.redirectOrigin : " 'self'";
    const scriptNonce = state.kind === 'mcp' ? state.scriptNonce : state.kind === 'login' ? state.appCode?.scriptNonce : undefined;
    const scriptSource = scriptNonce ? "; script-src 'nonce-" + scriptNonce + "'" : '';
    const contentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" + scriptSource + '; form-action' + formActions + "; frame-ancestors 'none'; base-uri 'none'";
    const status = state.kind === 'expired' || state.kind === 'handoff-expired' ? 410 : state.kind === 'error' ? 500 : state.kind === 'login' && (state.error || state.appCode?.error) ? 401 : 200;
    const direction = RTL_LANGUAGES.includes(language) ? 'rtl' : 'ltr';
    const accent = AiConnectConsentPage.safeColor(state.branding.color);
    const html = '<!DOCTYPE html><html lang="' + language + '" dir="' + direction + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + text(BackendTranslationKeys.ai_connect_title) + ' · ' + HtmlEscapeHelper.escapeHtml(state.branding.appName) + '</title><style>' + STYLES + (accent ? ':root{--project:' + accent + '}' : '') + '</style></head><body><main class="card">' + AiConnectConsentPage.renderBody(state, text, raw) + '</main></body></html>';
    return { status, html, contentSecurityPolicy };
  }

  /** Nur Hex-Farben aus den Einstellungen landen im CSS. */
  private static safeColor(color: string | null): string | null {
    return color && /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : null;
  }

  /** Teile aus `AiConnectConsentContent` als HTML, Namen fett. */
  private static parts(parts: AiConnectTextPart[]): string {
    return parts.map(part => (part.strong ? '<strong>' + HtmlEscapeHelper.escapeHtml(part.text) + '</strong>' : HtmlEscapeHelper.escapeHtml(part.text))).join('');
  }

  private static renderLogos(state: { branding: AiConnectBranding; request: AiConnectRequestInfo }): string {
    const assistant = AiConnectConsentPage.resolveAssistant(state.request);
    const assistantIcon = assistant.icon ? BRAND_ICONS[assistant.icon] : '<span class="letter">' + HtmlEscapeHelper.escapeHtml(assistant.name.slice(0, 1).toUpperCase()) + '</span>';
    const projectIcon = state.branding.logoUrl ? '<img src="' + HtmlEscapeHelper.escapeHtml(state.branding.logoUrl) + '" alt="">' : '<span class="letter">' + HtmlEscapeHelper.escapeHtml(state.branding.appName.slice(0, 1).toUpperCase()) + '</span>';
    return '<div class="logos"><div class="logo assistant" title="' + HtmlEscapeHelper.escapeHtml(assistant.name) + '">' + assistantIcon + '</div><div class="dots" aria-hidden="true"><span></span><span></span><span></span></div><div class="logo project' + (state.branding.logoUrl ? ' image' : '') + '" title="' + HtmlEscapeHelper.escapeHtml(state.branding.appName) + '">' + projectIcon + '</div></div>';
  }

  private static renderBody(state: AiConnectConsentPageState, text: Text, raw: RawText): string {
    if (state.kind === 'expired') {
      return '<h1>' + text(BackendTranslationKeys.ai_connect_title) + '</h1><p>' + text(BackendTranslationKeys.ai_connect_request_expired) + '</p>';
    }
    if (state.kind === 'handoff-expired') {
      return '<h1>' + text(BackendTranslationKeys.ai_connect_mcp_button) + '</h1><p>' + text(BackendTranslationKeys.ai_connect_handoff_expired) + '</p>';
    }
    if (state.kind === 'error') {
      return '<h1>' + text(BackendTranslationKeys.ai_connect_title) + '</h1><p>' + text(BackendTranslationKeys.ai_connect_error) + '</p>';
    }
    if (state.kind === 'mcp') {
      return AiConnectConsentPage.renderMcp(state, text);
    }
    return AiConnectConsentPage.renderLogos(state) + (state.kind === 'login' ? AiConnectConsentPage.renderLogin(state, text, raw) : AiConnectConsentPage.renderConsent(state, text, raw));
  }

  /** "Angemeldet als …" mit einem Abmelden-Knopf darunter. Abmelden ist ein Formular, kein Link, damit es niemand von außen auslöst. */
  private static renderSignedIn(signedInHtml: string | null, logoutUrl: string, hiddenFields: Record<string, string | null>, text: Text): string {
    if (!signedInHtml) {
      return '';
    }
    const esc = HtmlEscapeHelper.escapeHtml;
    const fields = Object.entries(hiddenFields)
      .filter(([, value]) => !!value)
      .map(([name, value]) => '<input type="hidden" name="' + esc(name) + '" value="' + esc(value ?? '') + '">')
      .join('');
    return '<div class="signed-in"><p class="hint center">' + signedInHtml + '</p><form method="post" action="' + esc(logoutUrl) + '">' + fields + '<button type="submit" class="link">' + text(BackendTranslationKeys.logout) + '</button></form></div>';
  }

  /** Die MCP-Adresse zum Kopieren, mit Projekt-Logo, Anleitung in einem Satz und wer angemeldet ist. */
  private static renderMcp(state: Extract<AiConnectConsentPageState, { kind: 'mcp' }>, text: Text): string {
    const esc = HtmlEscapeHelper.escapeHtml;
    const logo = state.branding.logoUrl ? '<img src="' + esc(state.branding.logoUrl) + '" alt="">' : '<span class="letter">' + esc(state.branding.appName.slice(0, 1).toUpperCase()) + '</span>';
    const header = '<div class="logos"><div class="logo project' + (state.branding.logoUrl ? ' image' : '') + '" title="' + esc(state.branding.appName) + '">' + logo + '</div></div>';
    const title = '<h1>' + text(BackendTranslationKeys.ai_connect_mcp_button) + '</h1><p class="muted center">' + esc(state.branding.appName) + '</p>';
    const address = '<div class="copy"><code id="mcp-url" class="address">' + esc(state.mcpUrl) + '</code><button type="button" id="copy" class="button primary" data-copied="' + text(BackendTranslationKeys.copied) + '">' + COPY_ICON + '<span>' + text(BackendTranslationKeys.copy) + '</span></button></div>';
    const hint = '<p class="muted">' + text(state.signedIn ? BackendTranslationKeys.ai_connect_mcp_page_signed_in_hint : BackendTranslationKeys.ai_connect_mcp_page_login_hint) + '</p>';
    const signedInHtml = state.accountLabel ? text(BackendTranslationKeys.ai_connect_signed_in_as, { account: state.accountLabel }) : null;
    const signedIn = AiConnectConsentPage.renderSignedIn(signedInHtml, state.logoutUrl, { [AiConnectHelper.TENANT_PARAM]: state.tenant }, text);
    return header + title + '<p>' + text(BackendTranslationKeys.ai_connect_mcp_page_intro) + '</p>' + address + hint + signedIn + '<script nonce="' + esc(state.scriptNonce) + '">' + COPY_SCRIPT + '</script>';
  }

  private static renderLogin(state: Extract<AiConnectConsentPageState, { kind: 'login' }>, text: Text, raw: RawText): string {
    const assistant = AiConnectConsentPage.resolveAssistant(state.request).name;
    const title = '<h1>' + AiConnectConsentPage.parts(AiConnectConsentContent.buildTitle(raw, assistant, state.branding.appName)) + '</h1>';
    const subtitle = '<p class="muted center">' + AiConnectConsentPage.parts(AiConnectConsentContent.toParts(raw(BackendTranslationKeys.ai_connect_login_subtitle), { assistant })) + '</p>';
    const error = state.error ? '<p class="error">' + text(state.error === 'otp' ? BackendTranslationKeys.ai_connect_otp_required : BackendTranslationKeys.ai_connect_login_failed) + '</p>' : '';
    const links = state.loginLinks.map(link => '<a class="button sso" href="' + HtmlEscapeHelper.escapeHtml(link.url) + '"><span class="sso-icon">' + (PROVIDER_ICONS[link.icon ?? ''] ?? PROVIDER_ICONS['login']) + '</span><span>' + text(BackendTranslationKeys.ai_connect_login_with, { provider: link.label }) + '</span></a>').join('');
    return title + subtitle + error + '<div class="actions">' + links + AiConnectConsentPage.renderPasswordLogin(state, text) + '</div>' + AiConnectConsentPage.renderAppCode(state, text);
  }

  /**
   * Einmal-Code aus der App, unten unter der Anmeldung: Feld mit Einfügen-Knopf. Nach einem falschen Code
   * steht dort, wie viele Versuche bleiben. Ohne Versuche gibt es kein Feld mehr, der Assistent muss neu starten.
   */
  private static renderAppCode(state: Extract<AiConnectConsentPageState, { kind: 'login' }>, text: Text): string {
    const appCode = state.appCode;
    if (!appCode) {
      return '';
    }
    const esc = HtmlEscapeHelper.escapeHtml;
    const codeError = appCode.error;
    const error = codeError ? '<p class="error">' + (codeError.attemptsLeft > 0 ? text(BackendTranslationKeys.ai_connect_app_code_invalid, { count: String(codeError.attemptsLeft) }) : text(BackendTranslationKeys.ai_connect_app_code_no_attempts)) + '</p>' : '';
    const blocked = !!codeError && codeError.attemptsLeft <= 0;
    const field = blocked
      ? ''
      : '<label><span>' + text(BackendTranslationKeys.ai_connect_app_code_label) + '</span><span class="code-row"><input id="app-code" name="' + AiConnectHelper.APP_CODE_PARAM + '" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required' + (codeError ? ' autofocus' : '') + '><button type="button" id="paste-code" class="button paste" hidden>' + PASTE_ICON + '<span>' + text(BackendTranslationKeys.paste) + '</span></button></span></label><button type="submit" class="button primary">' + text(BackendTranslationKeys.ai_connect_login_button) + '</button>';
    const form = '<form method="post" action="' + esc(appCode.loginUrl) + '" class="login"><input type="hidden" name="' + AiConnectHelper.CONSENT_REQUEST_PARAM + '" value="' + esc(state.requestId) + '"><p class="hint">' + text(BackendTranslationKeys.ai_connect_app_code_page_hint) + '</p>' + error + field + '</form>';
    const script = blocked ? '' : '<script nonce="' + esc(appCode.scriptNonce) + '">' + PASTE_SCRIPT + '</script>';
    return '<section class="app-code"><h2>' + text(BackendTranslationKeys.ai_connect_app_code_login) + '</h2>' + form + '</section>' + script;
  }

  /**
   * E-Mail und Passwort wie in der App: hinter dem Knopf "Für Mitarbeitende", der die Felder ohne
   * JavaScript aufklappt (`details`). Offen nach einem Fehler oder wenn es keine SSO-Anbieter gibt.
   */
  private static renderPasswordLogin(state: Extract<AiConnectConsentPageState, { kind: 'login' }>, text: Text): string {
    if (!state.loginUrl) {
      return '';
    }
    const otpField = state.error === 'otp' ? '<label><span>' + text(BackendTranslationKeys.ai_connect_otp) + '</span><input name="otp" inputmode="numeric" autocomplete="one-time-code" required autofocus></label>' : '';
    const form = '<form method="post" action="' + HtmlEscapeHelper.escapeHtml(state.loginUrl) + '" class="login"><input type="hidden" name="' + AiConnectHelper.CONSENT_REQUEST_PARAM + '" value="' + HtmlEscapeHelper.escapeHtml(state.requestId) + '"><label><span>' + text(BackendTranslationKeys.ai_connect_email) + '</span><input type="email" name="email" autocomplete="username" required value="' + HtmlEscapeHelper.escapeHtml(state.email) + '"></label><label><span>' + text(BackendTranslationKeys.ai_connect_password) + '</span><input type="password" name="password" autocomplete="current-password" required></label>' + otpField + '<button type="submit" class="button primary">' + text(BackendTranslationKeys.ai_connect_login_button) + '</button></form>';
    if (state.loginLinks.length === 0) {
      return form;
    }
    const open = state.error ? ' open' : '';
    return '<details class="staff"' + open + '><summary class="button">' + text(BackendTranslationKeys.ai_connect_staff_login) + '</summary>' + form + '</details>';
  }

  private static renderConsent(state: Extract<AiConnectConsentPageState, { kind: 'consent' }>, text: Text, raw: RawText): string {
    const content = AiConnectConsentContent.build({ request: state.request, appName: state.branding.appName, accountLabel: state.accountLabel }, raw);
    const esc = HtmlEscapeHelper.escapeHtml;
    const scopes = content.scopes.map(scope => '<li>' + CHECK_ICON + '<span>' + esc(scope) + '</span></li>').join('');
    const hiddenFields = '<input type="hidden" name="' + AiConnectHelper.CONSENT_REQUEST_PARAM + '" value="' + esc(state.requestId) + '"><input type="hidden" name="' + AiConnectHelper.CONSENT_TOKEN_PARAM + '" value="' + esc(state.consentToken) + '">';
    return '<h1>' + AiConnectConsentPage.parts(content.title) + '</h1>' + (content.clientHint ? '<p class="muted">' + esc(content.clientHint) + '</p>' : '') + '<p>' + AiConnectConsentPage.parts(content.scopeIntro) + '</p>' + '<ul class="scopes">' + scopes + '</ul>' + '<p class="warning">' + WARNING_ICON + '<span>' + esc(content.warning) + '</span></p>' + '<div class="redirect"><span class="muted">' + esc(content.redirectLabel) + '</span><code>' + esc(content.redirectUri) + '</code></div>' + '<div class="actions row"><form method="post" action="' + esc(state.denyUrl) + '">' + hiddenFields + '<button type="submit" class="button">' + esc(content.deny) + '</button></form><form method="post" action="' + esc(state.consentUrl) + '">' + hiddenFields + '<button type="submit" class="button primary">' + esc(content.allow) + '</button></form></div>' + AiConnectConsentPage.renderSignedIn(content.signedInAs ? esc(content.signedInAs) : null, state.logoutUrl, { [AiConnectHelper.CONSENT_REQUEST_PARAM]: state.requestId }, text) + '<p class="hint">' + esc(content.privacyHint) + '</p>';
  }
}

const svg = (viewBox: string, body: string, attributes = '') => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox + '" aria-hidden="true"' + attributes + '>' + body + '</svg>';

/** Marken der Assistenten, wie in der App (`apps/frontend/app/assets/icons/brands`), nur zur Kennzeichnung. */
const BRAND_ICONS: Record<'claude' | 'openai', string> = {
  claude: svg('0 0 100 100', '<path d="m19.6 66.5 19.7-11 .3-1-.3-.5h-1l-3.3-.2-11.2-.3L14 53l-9.5-.5-2.4-.5L0 49l.2-1.5 2-1.3 2.9.2 6.3.5 9.5.6 6.9.4L38 49.1h1.6l.2-.7-.5-.4-.4-.4L29 41l-10.6-7-5.6-4.1-3-2-1.5-2-.6-4.2 2.7-3 3.7.3.9.2 3.7 2.9 8 6.1L37 36l1.5 1.2.6-.4.1-.3-.7-1.1L33 25l-6-10.4-2.7-4.3-.7-2.6c-.3-1-.4-2-.4-3l3-4.2L28 0l4.2.6L33.8 2l2.6 6 4.1 9.3L47 29.9l2 3.8 1 3.4.3 1h.7v-.5l.5-7.2 1-8.7 1-11.2.3-3.2 1.6-3.8 3-2L61 2.6l2 2.9-.3 1.8-1.1 7.7L59 27.1l-1.5 8.2h.9l1-1.1 4.1-5.4 6.9-8.6 3-3.5L77 13l2.3-1.8h4.3l3.1 4.7-1.4 4.9-4.4 5.6-3.7 4.7-5.3 7.1-3.2 5.7.3.4h.7l12-2.6 6.4-1.1 7.6-1.3 3.5 1.6.4 1.6-1.4 3.4-8.2 2-9.6 2-14.3 3.3-.2.1.2.3 6.4.6 2.8.2h6.8l12.6 1 3.3 2 1.9 2.7-.3 2-5.1 2.6-6.8-1.6-16-3.8-5.4-1.3h-.8v.4l4.6 4.5 8.3 7.5L89 80.1l.5 2.4-1.3 2-1.4-.2-9.2-7-3.6-3-8-6.8h-.5v.7l1.8 2.7 9.8 14.7.5 4.5-.7 1.4-2.6 1-2.7-.6-5.8-8-6-9-4.7-8.2-.5.4-2.9 30.2-1.3 1.5-3 1.2-2.5-2-1.4-3 1.4-6.2 1.6-8 1.3-6.4 1.2-7.9.7-2.6v-.2H49L43 72l-9 12.3-7.2 7.6-1.7.7-3-1.5.3-2.8L24 86l10-12.8 6-7.9 4-4.6-.1-.5h-.3L17.2 77.4l-4.7.6-2-2 .2-3 1-1 8-5.5Z"/>', ' fill="#d97757"'),
  openai: svg('1.68 1.75 16.65 16.5', '<path d="M11.248 18.25q-.825 0-1.568-.314a4.3 4.3 0 0 1-1.32-.874 4 4 0 0 1-1.304.214 4 4 0 0 1-2.046-.544 4.27 4.27 0 0 1-1.518-1.485 4 4 0 0 1-.56-2.095q0-.48.131-1.04A4.4 4.4 0 0 1 2.04 10.71a4.07 4.07 0 0 1 .017-3.4 4.2 4.2 0 0 1 1.056-1.418 3.8 3.8 0 0 1 1.6-.842 3.9 3.9 0 0 1 .76-1.683q.593-.759 1.451-1.188a4.04 4.04 0 0 1 1.832-.429q.825 0 1.567.313.742.314 1.32.875a4 4 0 0 1 1.304-.215q1.106 0 2.046.545a4.14 4.14 0 0 1 1.501 1.485q.578.941.578 2.095 0 .48-.132 1.04.66.61 1.023 1.419.363.792.363 1.666 0 .892-.38 1.717a4.3 4.3 0 0 1-1.072 1.435 3.8 3.8 0 0 1-1.584.825 3.8 3.8 0 0 1-.775 1.683 4.06 4.06 0 0 1-1.436 1.188 4.04 4.04 0 0 1-1.832.429m-4.076-2.062q.825 0 1.435-.347l3.103-1.782a.36.36 0 0 0 .164-.313v-1.42L7.881 14.62a.67.67 0 0 1-.726 0l-3.118-1.798a.5.5 0 0 1-.017.115v.198q0 .841.396 1.551.413.693 1.139 1.089a3.2 3.2 0 0 0 1.617.412m.165-2.69a.4.4 0 0 0 .181.05q.083 0 .165-.05l1.238-.71-3.977-2.31a.7.7 0 0 1-.363-.643v-3.58q-.825.362-1.32 1.122a2.9 2.9 0 0 0-.495 1.65q0 .809.413 1.55.412.743 1.072 1.123zm3.91 3.663q.875 0 1.585-.396a2.96 2.96 0 0 0 1.534-2.64v-3.564a.32.32 0 0 0-.165-.297l-1.254-.726v4.604a.7.7 0 0 1-.363.643l-3.119 1.799a3 3 0 0 0 1.783.577m.627-6.039V8.878L10.01 7.822 8.129 8.878v2.244l1.881 1.056zM7.057 5.859a.7.7 0 0 1 .363-.644l3.119-1.798a3 3 0 0 0-1.782-.578q-.874 0-1.584.396A2.96 2.96 0 0 0 6.05 4.324a3.07 3.07 0 0 0-.396 1.551v3.547q0 .199.165.314l1.237.726zm8.383 7.887q.825-.364 1.303-1.123.495-.758.495-1.65a3.15 3.15 0 0 0-.412-1.55q-.413-.743-1.073-1.123l-3.086-1.782q-.099-.065-.181-.049a.3.3 0 0 0-.165.05l-1.238.692 3.993 2.327a.6.6 0 0 1 .264.264.64.64 0 0 1 .1.363zm-3.317-8.382a.63.63 0 0 1 .726 0l3.135 1.831v-.297q0-.792-.396-1.501a2.86 2.86 0 0 0-1.105-1.155q-.71-.43-1.65-.43-.825 0-1.436.347L8.294 5.941a.36.36 0 0 0-.165.314v1.418z"/>', ' fill="currentColor"'),
};

/** Icons zu `AUTH_<PROVIDER>_ICON` (Namen wie in Directus). */
const PROVIDER_ICONS: Record<string, string> = {
  apple: svg('0 0 24 24', '<path d="M16.37 12.62c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.62-1.7-3.19-1.72-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.1 8.79.73 1.06 1.6 2.25 2.75 2.2 1.1-.04 1.52-.71 2.85-.71s1.7.71 2.87.69c1.19-.02 1.94-1.08 2.66-2.14.84-1.23 1.19-2.42 1.2-2.48-.03-.01-2.3-.88-2.32-3.5ZM14.17 6.15c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.69-.93 2.69.98.08 1.98-.5 2.59-1.23Z"/>', ' fill="currentColor"'),
  google: svg('0 0 24 24', '<path d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.9-1.75 2.99-4.32 2.99-7.33Z" fill="#4285F4"/><path d="M12 22c2.7 0 4.97-.9 6.62-2.43l-3.23-2.5c-.9.6-2.05.95-3.39.95-2.6 0-4.81-1.76-5.6-4.12H3.07v2.58A10 10 0 0 0 12 22Z" fill="#34A853"/><path d="M6.4 13.9a6 6 0 0 1 0-3.8V7.52H3.07a10 10 0 0 0 0 8.96L6.4 13.9Z" fill="#FBBC04"/><path d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.52L6.4 10.1C7.19 7.74 9.4 5.98 12 5.98Z" fill="#EA4335"/>'),
  school: svg('0 0 24 24', '<path d="M12 3 1 9l11 6 9-4.91V17h2V9L12 3Zm-6.82 9.88v4L12 20.6l6.82-3.72v-4L12 16.6l-6.82-3.72Z"/>', ' fill="currentColor"'),
  login: svg('0 0 24 24', '<path d="M11 7 9.6 8.4l2.6 2.6H2v2h10.2l-2.6 2.6L11 17l5-5-5-5Zm9 12h-8v2h8a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-8v2h8v14Z"/>', ' fill="currentColor"'),
};


const COPY_ICON = svg('0 0 24 24', '<path d="M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1Zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm0 16H8V7h11v14Z"/>', ' class="copy-icon" fill="currentColor"');

/** Kopieren-Knopf der MCP-Seite. Ohne Zwischenablage-API markiert er die Adresse und kopiert per `execCommand`. */
const COPY_SCRIPT = "(function(){var address=document.getElementById('mcp-url');var button=document.getElementById('copy');function done(){button.lastChild.textContent=button.getAttribute('data-copied')}function fallback(){var range=document.createRange();range.selectNodeContents(address);var selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);try{document.execCommand('copy');done()}catch(e){}}button.addEventListener('click',function(){if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(address.textContent).then(done,fallback)}else{fallback()}})})();";

const PASTE_ICON = svg('0 0 24 24', '<path d="M19 2h-4.18C14.4.84 13.3 0 12 0S9.6.84 9.18 2H5a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Zm-7 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm7 18H5V4h2v3h10V4h2v16Z"/>', ' class="copy-icon" fill="currentColor"');

/** Einfügen-Knopf für den Einmal-Code. Er erscheint nur, wenn der Browser die Zwischenablage lesen kann. Ein ganzer Code wird gleich abgeschickt. */
const PASTE_SCRIPT = "(function(){var input=document.getElementById('app-code');var button=document.getElementById('paste-code');if(!input||!button||!navigator.clipboard||!navigator.clipboard.readText)return;button.hidden=false;button.addEventListener('click',function(){navigator.clipboard.readText().then(function(text){var digits=String(text||'').replace(/\\D/g,'').slice(0,8);if(!digits)return;input.value=digits;if(digits.length===8&&input.form){input.form.submit()}}).catch(function(){input.focus()})})})();";

const CHECK_ICON = svg('0 0 24 24', '<path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z"/>', ' class="check" fill="currentColor"');
const WARNING_ICON = svg('0 0 24 24', '<path d="M1 21h22L12 2 1 21Zm12-3h-2v-2h2v2Zm0-4h-2v-4h2v4Z"/>', ' class="warning-icon" fill="currentColor"');

const STYLES = [':root{color-scheme:light dark;--bg:#f4f4f5;--card:#fff;--text:#18181b;--muted:#52525b;--accent:#d14610;--accent-text:#fff;--border:#d4d4d8;--field:#fff;--subtle:#f4f4f5;--check:#15803d;--warning-bg:#fef3c7;--warning-text:#78350f;--error:#b91c1c;--project:#d14610}', '@media (prefers-color-scheme:dark){:root{--bg:#18181b;--card:#27272a;--text:#fafafa;--muted:#a1a1aa;--border:#3f3f46;--field:#18181b;--subtle:#1f1f23;--check:#4ade80;--warning-bg:#422006;--warning-text:#fde68a;--error:#f87171}}', '*{box-sizing:border-box}', 'body{margin:0;min-height:100vh;display:flex;align-items:flex-start;justify-content:center;padding:12px;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}', '.card{width:100%;max-width:420px;background:var(--card);border-radius:16px;padding:20px 18px;box-shadow:0 4px 24px rgba(0,0,0,.08)}', '.logos{display:flex;align-items:center;justify-content:center;gap:10px;margin:0 0 14px}', '.logo{width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;overflow:hidden;border:1px solid var(--border);background:var(--subtle)}', '.logo svg{width:28px;height:28px}', '.logo img{width:100%;height:100%;object-fit:contain}', '.logo.project{background:var(--project);border-color:var(--project)}', '.logo.project.image{background:transparent;border:0;border-radius:25%}', '.letter{font-size:22px;font-weight:700}', '.logo.project .letter{color:#fff}', '.dots{display:flex;gap:4px}', '.dots span{width:5px;height:5px;border-radius:50%;background:var(--muted);opacity:.5}', 'h1{font-size:18px;line-height:1.3;margin:0 0 6px;text-align:center;font-weight:600}', 'h1 strong{font-weight:800}', 'p{margin:0 0 10px}', '.center{text-align:center}', '.muted{color:var(--muted)}', '.hint{color:var(--muted);font-size:12px}', '.scopes{list-style:none;margin:0 0 10px;padding:0;display:flex;flex-direction:column;gap:4px}', '.scopes li{display:flex;gap:8px;align-items:flex-start}', '.check{width:18px;height:18px;flex:none;color:var(--check);margin-top:1px}', '.warning{display:flex;gap:8px;align-items:flex-start;padding:8px 12px;border-radius:10px;background:var(--warning-bg);color:var(--warning-text);font-weight:600;font-size:13px}', '.warning-icon{width:18px;height:18px;flex:none;margin-top:0}', '.redirect{border:1px solid var(--border);border-radius:10px;padding:8px 12px;margin:0 0 12px;display:flex;flex-direction:column;gap:0;font-size:12px}', '.redirect code{font:inherit;font-weight:600;overflow-wrap:anywhere}', '.error{padding:8px 12px;border-radius:10px;border:1px solid var(--error);color:var(--error);font-size:13px}', '.login{display:flex;flex-direction:column;gap:10px;margin:10px 0 0}', 'label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600}', 'input{font:inherit;font-size:16px;font-weight:400;padding:9px 12px;border-radius:10px;border:1px solid var(--border);background:var(--field);color:var(--text)}', 'input:focus{outline:2px solid var(--accent);outline-offset:1px;border-color:var(--accent)}', '.actions{display:flex;flex-direction:column;gap:8px;margin:12px 0 10px}', '.actions.row{flex-direction:row}', '.actions.row form{flex:1}', '.button{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;text-align:center;padding:10px 14px;border-radius:10px;border:1px solid var(--border);background:transparent;color:var(--text);font:inherit;font-weight:600;text-decoration:none;cursor:pointer}', '.button.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}', '.button.sso{justify-content:flex-start;background:var(--subtle)}', '.sso-icon{display:flex;width:20px;height:20px}', '.sso-icon svg{width:20px;height:20px}', 'summary{list-style:none}', 'summary::-webkit-details-marker{display:none}', '.staff[open] summary{color:var(--muted)}', '.copy-icon{width:18px;height:18px}', '.app-code{border-top:1px solid var(--border);margin:6px 0 0;padding:14px 0 0}', '.app-code h2{font-size:15px;margin:0 0 6px;text-align:center}', '.code-row{display:flex;gap:8px}', '.code-row input{flex:1;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:2px}', '.button.paste{width:auto;flex:none;padding:9px 12px}', '.button[hidden]{display:none}', '.copy{display:flex;flex-direction:column;gap:8px;margin:0 0 12px}', '.address{display:block;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--field);font:14px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all}', '.signed-in{display:flex;flex-direction:column;align-items:center;margin:0 0 10px}', '.signed-in p{margin:0}', '.link{background:none;border:0;padding:6px 10px;color:var(--accent);font:inherit;font-size:13px;font-weight:600;text-decoration:underline;cursor:pointer}'].join('');
