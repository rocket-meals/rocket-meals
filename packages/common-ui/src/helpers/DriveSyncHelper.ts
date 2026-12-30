import { CommonTranslationKeys, GoogleDriveAppDataStore, GoogleOAuthHelper, interpolateTranslation } from 'repo-depkit-common';
import type { SyncErrorCode, SyncFetch } from 'repo-depkit-common';
import { DriveSyncController } from './DriveSyncController';
import type { DriveSyncControllerOptions, DriveSyncStatus } from './DriveSyncController';
import { GoogleDriveLogin } from './GoogleDriveLogin';
import type { GoogleDriveLoginOptions } from './GoogleDriveLogin';
import { KvSyncConnectionStore, KvSyncStateStore } from './KvSyncStorage';

export type DriveSyncTexts = {
	label: string;
	button: string;
	description: string;
	deleteHint: string;
	connect: string;
	syncNow: string;
	disconnect: string;
	disconnectHint: string;
	synced: string;
	off: string;
	connected: string;
	running: string;
	/** `{{date}}` is replaced with the time of the last sync. */
	last: string;
	/** `{{count}}` is replaced with the number of entries. */
	skipped: string;
	errorLogin: string;
	errorDenied: string;
	errorOffline: string;
	errorNewer: string;
	errorQuota: string;
	errorOther: string;
};

/** Resolves all texts of the sync from the shared catalogue (CommonTranslationKeys.drive_sync_*). */
export function buildDriveSyncTexts(translate: (key: CommonTranslationKeys) => string): DriveSyncTexts {
	return {
		label: translate(CommonTranslationKeys.drive_sync_label),
		button: translate(CommonTranslationKeys.drive_sync_button),
		description: translate(CommonTranslationKeys.drive_sync_description),
		deleteHint: translate(CommonTranslationKeys.drive_sync_delete_hint),
		connect: translate(CommonTranslationKeys.drive_sync_connect),
		syncNow: translate(CommonTranslationKeys.drive_sync_now),
		disconnect: translate(CommonTranslationKeys.drive_sync_disconnect),
		disconnectHint: translate(CommonTranslationKeys.drive_sync_disconnect_hint),
		synced: translate(CommonTranslationKeys.drive_sync_synced),
		off: translate(CommonTranslationKeys.drive_sync_off),
		connected: translate(CommonTranslationKeys.drive_sync_connected),
		running: translate(CommonTranslationKeys.drive_sync_running),
		last: translate(CommonTranslationKeys.drive_sync_last),
		skipped: translate(CommonTranslationKeys.drive_sync_skipped),
		errorLogin: translate(CommonTranslationKeys.drive_sync_error_login),
		errorDenied: translate(CommonTranslationKeys.drive_sync_error_denied),
		errorOffline: translate(CommonTranslationKeys.drive_sync_error_offline),
		errorNewer: translate(CommonTranslationKeys.drive_sync_error_newer),
		errorQuota: translate(CommonTranslationKeys.drive_sync_error_quota),
		errorOther: translate(CommonTranslationKeys.drive_sync_error_other),
	};
}

function getErrorText(error: SyncErrorCode, texts: DriveSyncTexts): string {
	const byCode: Partial<Record<SyncErrorCode, string>> = {
		login: texts.errorLogin,
		denied: texts.errorDenied,
		offline: texts.errorOffline,
		newer: texts.errorNewer,
		quota: texts.errorQuota,
	};
	return byCode[error] ?? texts.errorOther;
}

/** One line that says how the sync is doing. */
export function getDriveSyncStatusText(status: DriveSyncStatus, texts: DriveSyncTexts, formatDate: (date: Date) => string): string {
	if (status.isRunning) return texts.running;
	if (status.error) return getErrorText(status.error, texts);
	if (!status.isConnected) return texts.off;
	if (status.skipped > 0) return interpolateTranslation(texts.skipped, { count: status.skipped });
	return status.lastSyncAt === null ? texts.connected : interpolateTranslation(texts.last, { date: formatDate(new Date(status.lastSyncAt)) });
}

/** Connected, everything arrived and nothing changed since. */
export function isDriveSynced(status: DriveSyncStatus): boolean {
	return status.isConnected && !status.isRunning && !status.error && status.skipped === 0 && !status.hasPendingChanges && status.lastSyncAt !== null;
}

/** Short text for the button on the start screen, which is always visible there. */
export function getDriveSyncButtonText(status: DriveSyncStatus, texts: DriveSyncTexts): string {
	if (status.isRunning) return texts.running;
	return isDriveSynced(status) ? texts.synced : texts.button;
}

export type DriveSyncIconName = 'cloud-sync-outline' | 'cloud-refresh-outline' | 'cloud-alert-outline' | 'cloud-check-outline';

/** Icon of MaterialCommunityIcons for the state of the sync. */
export function getDriveSyncIconName(status: DriveSyncStatus): DriveSyncIconName {
	if (status.isRunning) return 'cloud-refresh-outline';
	if (status.error || status.skipped > 0) return 'cloud-alert-outline';
	return isDriveSynced(status) ? 'cloud-check-outline' : 'cloud-sync-outline';
}

const REQUEST_TIMEOUT_MS = 120_000;

/** A request that hangs (e.g. after the app was paused) must not block the sync forever. */
const fetchWithTimeout: SyncFetch = async (url, init) => {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
	try {
		const response = await fetch(url, { ...init, signal: controller.signal });
		const text = await response.text();
		return { ok: response.ok, status: response.status, text: async () => text };
	} finally {
		clearTimeout(timer);
	}
};

export type CreateDriveSyncOptions = Pick<DriveSyncControllerOptions, 'app' | 'lists' | 'marks' | 'canSync' | 'fullScanOnStart' | 'onLocalDataChanged'> & Pick<GoogleDriveLoginOptions, 'clientId' | 'browser' | 'secureStore' | 'createUuid'>;

/**
 * Sync of an app over the user's Google Drive. Null as long as the app has no OAuth client
 * id: then nothing is synced and no button is shown.
 */
export function createDriveSync({ clientId, browser, secureStore, createUuid, ...options }: CreateDriveSyncOptions): DriveSyncController | null {
	if (!GoogleOAuthHelper.isClientId(clientId)) return null;
	const login = new GoogleDriveLogin({ clientId, browser, secureStore, createUuid, fetcher: fetchWithTimeout });
	return new DriveSyncController({
		...options,
		login,
		state: new KvSyncStateStore(options.app),
		connection: new KvSyncConnectionStore(options.app),
		remote: new GoogleDriveAppDataStore({ tokens: login, fetcher: fetchWithTimeout }),
		createStoreId: createUuid,
	});
}
