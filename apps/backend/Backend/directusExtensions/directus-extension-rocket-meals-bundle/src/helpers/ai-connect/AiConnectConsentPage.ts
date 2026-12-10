import { AiConnectHelper, normalizeTranslationLanguage, StringHelper, TranslationLanguage } from 'repo-depkit-common';
import { HtmlEscapeHelper } from '../html/HtmlEscapeHelper';
import { BACKEND_DEFAULT_TRANSLATION_LANGUAGE, BackendTranslator } from '../translations/BackendTranslator';
import { BackendTranslationKeys } from '../translations/BackendTranslationKeys';
import { AiConnectRequestInfo } from './AiConnectOAuthService';

/**
 * Die Zustimmungsseite von `ai-connect`, vom Backend selbst als HTML ausgeliefert.
 *
 * Sie liegt auf dem Host des Backends, damit die Anmeldung per SSO (Uni, Apple, Google) von Directus
 * im Sitzungsmodus direkt hierher zurückleiten darf: Directus erlaubt Rücksprünge auf den Host von
 * `PUBLIC_URL` immer, ohne eigene Env. Die Seite braucht kein JavaScript, Zustimmen und Ablehnen
 * sind normale Formulare mit einem Einmal-Token gegen untergeschobene Zustimmung.
 */

export type AiConnectLoginLink = { label: string; url: string };

export type AiConnectConsentPageState = { kind: 'login'; request: AiConnectRequestInfo; loginLinks: AiConnectLoginLink[] } | { kind: 'consent'; request: AiConnectRequestInfo; requestId: string; consentToken: string; consentUrl: string; denyUrl: string } | { kind: 'expired' } | { kind: 'error' };

export type AiConnectConsentPageResult = { status: number; html: string; contentSecurityPolicy: string };

/** Nur diese Treiber melden über eine Weiterleitung an. `local` und `ldap` bräuchten ein Passwortfeld. */
const REDIRECT_LOGIN_DRIVERS = ['openid', 'oauth2', 'saml'];
const CLIENT_MARKER = '\u0000client\u0000';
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
        return {
          label: typeof label === 'string' && label.length > 0 ? label : provider,
          url: AiConnectHelper.normalizeBackendUrl(publicUrl) + '/auth/login/' + encodeURIComponent(provider) + '?redirect=' + encodeURIComponent(returnUrl),
        };
      });
  }

  static render(state: AiConnectConsentPageState, language: TranslationLanguage): AiConnectConsentPageResult {
    const translate = BackendTranslator.getTranslator(language);
    const text = (key: BackendTranslationKeys, params?: Record<string, string>) => HtmlEscapeHelper.escapeHtml(translate(key, params));
    const formActions = state.kind === 'consent' ? " 'self' " + state.request.redirectOrigin : " 'self'";
    const contentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action" + formActions + "; frame-ancestors 'none'; base-uri 'none'";
    const body = AiConnectConsentPage.renderBody(state, text);
    const status = state.kind === 'expired' ? 410 : state.kind === 'error' ? 500 : 200;
    const direction = RTL_LANGUAGES.includes(language) ? 'rtl' : 'ltr';
    const html = '<!DOCTYPE html><html lang="' + language + '" dir="' + direction + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + text(BackendTranslationKeys.ai_connect_title) + '</title><style>' + STYLES + '</style></head><body><main class="card"><h1>' + text(BackendTranslationKeys.ai_connect_title) + '</h1>' + body + '</main></body></html>';
    return { status, html, contentSecurityPolicy };
  }

  private static renderBody(state: AiConnectConsentPageState, text: (key: BackendTranslationKeys, params?: Record<string, string>) => string): string {
    if (state.kind === 'expired') {
      return '<p>' + text(BackendTranslationKeys.ai_connect_request_expired) + '</p>';
    }
    if (state.kind === 'error') {
      return '<p>' + text(BackendTranslationKeys.ai_connect_error) + '</p>';
    }
    const intro = StringHelper.replaceAllLiteralWithOptions({
      str: text(BackendTranslationKeys.ai_connect_request_intro, { client: CLIENT_MARKER }),
      find: CLIENT_MARKER,
      replace: '<strong>' + HtmlEscapeHelper.escapeHtml(state.request.clientName) + '</strong>',
    });
    const header = '<p class="intro">' + intro + '</p><p class="host">' + text(BackendTranslationKeys.ai_connect_redirect_host, { host: state.request.redirectHost }) + '</p>';
    if (state.kind === 'login') {
      const links = state.loginLinks.map(link => '<a class="button primary" href="' + HtmlEscapeHelper.escapeHtml(link.url) + '">' + text(BackendTranslationKeys.ai_connect_login_with, { provider: link.label }) + '</a>').join('');
      return header + '<p>' + text(BackendTranslationKeys.ai_connect_login_required) + '</p><div class="actions">' + links + '</div><p class="hint">' + text(BackendTranslationKeys.ai_connect_guest_hint) + '</p>';
    }
    const hiddenFields = '<input type="hidden" name="' + AiConnectHelper.CONSENT_REQUEST_PARAM + '" value="' + HtmlEscapeHelper.escapeHtml(state.requestId) + '"><input type="hidden" name="' + AiConnectHelper.CONSENT_TOKEN_PARAM + '" value="' + HtmlEscapeHelper.escapeHtml(state.consentToken) + '">';
    return header + '<p>' + text(BackendTranslationKeys.ai_connect_shared_data) + '</p><p>' + text(BackendTranslationKeys.ai_connect_not_shared) + '</p><p class="hint">' + text(BackendTranslationKeys.ai_connect_privacy_hint) + '</p><div class="actions row"><form method="post" action="' + HtmlEscapeHelper.escapeHtml(state.denyUrl) + '">' + hiddenFields + '<button type="submit" class="button">' + text(BackendTranslationKeys.ai_connect_deny) + '</button></form><form method="post" action="' + HtmlEscapeHelper.escapeHtml(state.consentUrl) + '">' + hiddenFields + '<button type="submit" class="button primary">' + text(BackendTranslationKeys.ai_connect_allow) + '</button></form></div>';
  }
}

const STYLES = [':root{color-scheme:light dark;--bg:#f4f4f5;--card:#fff;--text:#18181b;--muted:#52525b;--accent:#d14610;--accent-text:#fff;--border:#d4d4d8}', '@media (prefers-color-scheme:dark){:root{--bg:#18181b;--card:#27272a;--text:#fafafa;--muted:#a1a1aa;--border:#3f3f46}}', '*{box-sizing:border-box}', 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}', '.card{width:100%;max-width:480px;background:var(--card);border-radius:16px;padding:28px;box-shadow:0 4px 24px rgba(0,0,0,.08)}', 'h1{font-size:22px;margin:0 0 16px}', 'p{margin:0 0 14px}', '.intro{font-size:18px}', '.host{color:var(--muted);font-size:14px}', '.hint{color:var(--muted);font-size:13px}', '.actions{display:flex;flex-direction:column;gap:10px;margin:20px 0 14px}', '.actions.row{flex-direction:row}', '.actions.row form{flex:1}', '.button{display:block;width:100%;text-align:center;padding:12px 16px;border-radius:10px;border:1px solid var(--border);background:transparent;color:var(--text);font:inherit;font-weight:600;text-decoration:none;cursor:pointer}', '.button.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}'].join('');
