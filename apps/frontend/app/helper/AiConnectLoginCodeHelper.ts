import { AiConnectHelper } from 'repo-depkit-common';
import { authorizedFetch } from '@/helper/authorizedFetch';

/**
 * Einmal-Code für "MCP mit Account verbinden": Die App holt ihn mit ihrem Token (`POST /ai-connect/app-code`),
 * der Nutzer kopiert ihn und fügt ihn auf der Anmeldeseite seines KI-Assistenten ein. Das geht in jedem
 * Browser und auf jedem Gerät. Das Token der App verlässt die App nie.
 */
export class AiConnectLoginCodeHelper {
	static async requestCode(): Promise<{ code: string; expiresAt: number }> {
		const response = await authorizedFetch(AiConnectHelper.buildBaseUrl('') + AiConnectHelper.APP_CODE_SUB_PATH, { method: 'POST' });
		if (!response.ok) {
			throw new Error('AI connect login code failed with status ' + response.status);
		}
		const json = (await response.json()) as { data?: { code?: unknown; expires_in?: unknown } };
		const code = json?.data?.code;
		if (typeof code !== 'string' || code.length === 0) {
			throw new Error('AI connect login code missing in the answer');
		}
		const expiresIn = typeof json?.data?.expires_in === 'number' ? json.data.expires_in : 600;
		return { code, expiresAt: Date.now() + expiresIn * 1000 };
	}

	/** `12345678` → `1234 5678`, leichter abzulesen. Die Anmeldeseite ignoriert Leerzeichen. */
	static format(code: string): string {
		return code.match(/.{1,4}/g)?.join(' ') ?? code;
	}
}
