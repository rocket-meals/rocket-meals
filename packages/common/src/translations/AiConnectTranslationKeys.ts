/**
 * AiConnectTranslationKeys.ts – the texts of "connect an AI assistant to my account" (OAuth for the MCP server).
 *
 * The consent is shown in two places: on the page the backend renders itself (`ai-connect` endpoint)
 * and on the app screen. Both build their content with `AiConnectConsentContent` from these keys, so
 * title, permissions, warning and hints are written once. Spread into {@link CommonTranslationKeys},
 * the texts into `commonTranslations`.
 */

export const AiConnectTranslationKeys = {
	ai_connect_title: 'ai_connect_title',
	ai_connect_connect_title: 'ai_connect_connect_title',
	ai_connect_client_identifies: 'ai_connect_client_identifies',
	ai_connect_scope_intro: 'ai_connect_scope_intro',
	ai_connect_scope_menu: 'ai_connect_scope_menu',
	ai_connect_scope_profile: 'ai_connect_scope_profile',
	ai_connect_scope_feedback: 'ai_connect_scope_feedback',
	ai_connect_scope_all: 'ai_connect_scope_all',
	ai_connect_all_data_warning: 'ai_connect_all_data_warning',
	ai_connect_privacy_hint: 'ai_connect_privacy_hint',
	ai_connect_redirects_to: 'ai_connect_redirects_to',
	ai_connect_allow: 'ai_connect_allow',
	ai_connect_deny: 'ai_connect_deny',
	ai_connect_signed_in_as: 'ai_connect_signed_in_as',
	ai_connect_request_expired: 'ai_connect_request_expired',
	ai_connect_error: 'ai_connect_error',
	ai_connect_with_mcp: 'ai_connect_with_mcp',
	ai_connect_app_code_login: 'ai_connect_app_code_login',
	ai_connect_app_code_label: 'ai_connect_app_code_label',
	ai_connect_app_code_page_hint: 'ai_connect_app_code_page_hint',
	ai_connect_app_code_invalid: 'ai_connect_app_code_invalid',
	ai_connect_app_code_no_attempts: 'ai_connect_app_code_no_attempts',
	ai_connect_app_code_app_hint: 'ai_connect_app_code_app_hint',
	ai_connect_app_code_new: 'ai_connect_app_code_new',
	ai_connect_app_code_expired: 'ai_connect_app_code_expired',
	ai_connect_mcp_address: 'ai_connect_mcp_address',
	ai_connect_where_to_enter: 'ai_connect_where_to_enter',
	ai_connect_mcp_button: 'ai_connect_mcp_button',
	ai_connect_mcp_page_intro: 'ai_connect_mcp_page_intro',
	ai_connect_mcp_page_signed_in_hint: 'ai_connect_mcp_page_signed_in_hint',
	ai_connect_mcp_page_login_hint: 'ai_connect_mcp_page_login_hint',
	ai_connect_handoff_expired: 'ai_connect_handoff_expired',
	ai_connect_browser_login: 'ai_connect_browser_login',
	ai_connect_browser_login_hint: 'ai_connect_browser_login_hint',
} as const;

export type AiConnectTranslationKeys = (typeof AiConnectTranslationKeys)[keyof typeof AiConnectTranslationKeys];
