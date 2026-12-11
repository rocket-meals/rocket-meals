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
	 * Anmeldecode für die Anmeldeseite des Assistenten. Geht in jedem Browser und auf jedem Gerät, auch wenn
	 * das Anmeldefenster des Assistenten die Anmeldung aus dem System-Browser nicht kennt.
	 */
	static async requestLoginCode(): Promise<{ code: string; expiresInSeconds: number }> {
		const response = await authorizedFetch(AiConnectHelper.buildBaseUrl('') + AiConnectHelper.APP_CODE_SUB_PATH, { method: 'POST' });
		if (!response.ok) {
			throw new Error('AI connect login code failed with status ' + response.status);
		}
		const json = (await response.json()) as { data?: { code?: unknown; expires_in?: unknown } };
		const code = json?.data?.code;
		if (typeof code !== 'string' || code.length === 0) {
			throw new Error('AI connect login code missing in the answer');
		}
		const expiresIn = json?.data?.expires_in;
		return { code, expiresInSeconds: typeof expiresIn === 'number' ? expiresIn : 300 };
	}

	/** `12345678` → `1234 5678`, leichter abzulesen. Die Anmeldeseite ignoriert Leerzeichen. */
	static formatLoginCode(code: string): string {
		return code.match(/.{1,4}/g)?.join(' ') ?? code;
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
