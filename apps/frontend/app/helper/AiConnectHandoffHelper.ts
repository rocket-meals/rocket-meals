import { Platform } from 'react-native';
import { AiConnectHelper } from 'repo-depkit-common';
import { authorizedFetch } from '@/helper/authorizedFetch';
import { CommonSystemActionHelper } from '@/helper/SystemActionHelper';
import { TenantScope } from '@/helper/TenantScope';

/**
 * "MCP anbinden": meldet den Browser mit dem Konto der App beim Backend an und öffnet dort die Seite
 * mit der MCP-Adresse zum Kopieren.
 *
 * Die App holt sich mit ihrem Token einen Einmal-Code (`POST /ai-connect/app-handoff`, gilt zwei Minuten und
 * nur einmal) und öffnet die Adresse damit im System-Browser. Das Token der App verlässt die App nie.
 * Der System-Browser (nicht ein Browser in der App) ist Absicht: Er teilt seine Cookies mit dem
 * Anmeldefenster, das ein KI-Assistent später öffnet. So ist der Nutzer dort schon angemeldet.
 */
export class AiConnectHandoffHelper {
	static async requestHandoffUrl(): Promise<string> {
		const response = await authorizedFetch(AiConnectHelper.buildBaseUrl('') + AiConnectHelper.APP_HANDOFF_SUB_PATH, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ [AiConnectHelper.TENANT_PARAM]: TenantScope.getAlias() }),
		});
		if (!response.ok) {
			throw new Error('AI connect handoff failed with status ' + response.status);
		}
		const json = (await response.json()) as { data?: { url?: unknown } };
		const url = json?.data?.url;
		if (typeof url !== 'string' || !url.startsWith('http')) {
			throw new Error('AI connect handoff returned no url');
		}
		return url;
	}

	/**
	 * Bestätigt den Code, den die Anmeldeseite des Assistenten zeigt. Danach geht die Seite von selbst weiter,
	 * in jedem Browser und auf jedem Gerät. Ausprobieren lässt sich so nur mit Konto und wenigen Versuchen.
	 */
	static async confirmPairingCode(code: string): Promise<'ok' | 'invalid' | 'too_many_attempts'> {
		const response = await authorizedFetch(AiConnectHelper.buildBaseUrl('') + AiConnectHelper.APP_PAIR_SUB_PATH, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ [AiConnectHelper.PAIRING_CODE_PARAM]: code }),
		});
		if (response.status === 400 || response.status === 429 || response.ok) {
			const json = (await response.json()) as { data?: { result?: unknown } };
			const result = json?.data?.result;
			if (result === 'ok' || result === 'invalid' || result === 'too_many_attempts') {
				return result;
			}
		}
		throw new Error('AI connect pairing failed with status ' + response.status);
	}

	static async openMcpPageInBrowser(): Promise<void> {
		// On the web the tab is opened right in the tap, a tab opened after the request would be blocked as a popup.
		const pendingWindow = Platform.OS === 'web' && typeof window !== 'undefined' ? window.open('', '_blank') : null;
		try {
			const url = await AiConnectHandoffHelper.requestHandoffUrl();
			if (pendingWindow) {
				pendingWindow.opener = null;
				pendingWindow.location.href = url;
				return;
			}
			await CommonSystemActionHelper.openExternalURL(url, true);
		} catch (error) {
			pendingWindow?.close();
			throw error;
		}
	}
}
