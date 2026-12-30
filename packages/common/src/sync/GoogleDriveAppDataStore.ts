import type { SyncFetch } from './GoogleOAuthHelper';
import type { SyncRemoteFile, SyncRemoteStore } from './SyncEngine';
import { SyncError } from './SyncError';

const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FILE_FIELDS = 'id,name,createdTime,modifiedTime';
const RETRY_DELAYS_MS = [1000, 3000, 8000];

export interface SyncAccessTokenProvider {
	/** Valid access token. Throws SyncError('login') when the user has to sign in again. */
	getAccessToken(): Promise<string>;
	/** Google refused this token: do not hand it out again. */
	invalidate(token: string): void;
}

export interface GoogleDriveAppDataStoreOptions {
	tokens: SyncAccessTokenProvider;
	fetcher: SyncFetch;
	wait?: (ms: number) => Promise<void>;
}

/**
 * Files in the hidden app folder of the user's Google Drive. All clients of one Google
 * project share that folder, so callers have to keep to their own file names.
 */
export class GoogleDriveAppDataStore implements SyncRemoteStore {
	private readonly wait: (ms: number) => Promise<void>;

	constructor(private readonly options: GoogleDriveAppDataStoreOptions) {
		this.wait = options.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
	}

	async list(): Promise<SyncRemoteFile[]> {
		const state: { files: SyncRemoteFile[]; pageToken: string | null } = { files: [], pageToken: '' };
		while (state.pageToken !== null) {
			const page = state.pageToken ? `&pageToken=${encodeURIComponent(state.pageToken)}` : '';
			const query = `spaces=appDataFolder&pageSize=1000&orderBy=createdTime&q=${encodeURIComponent('trashed = false')}&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}${page}`;
			const answer = JSON.parse(await this.request(`${FILES_URL}?${query}`)) as { files?: SyncRemoteFile[]; nextPageToken?: string };
			// An answer without files would look like an empty store.
			if (!Array.isArray(answer.files)) throw new SyncError('google', 'list');
			state.files.push(...answer.files);
			state.pageToken = answer.nextPageToken ?? null;
		}
		return state.files;
	}

	read(id: string): Promise<string> {
		return this.request(`${FILES_URL}/${encodeURIComponent(id)}?alt=media`);
	}

	async create(name: string, text: string): Promise<SyncRemoteFile> {
		// The boundary must not occur in the data. JSON text never contains a line break, and a
		// boundary only counts at the start of a line.
		const boundary = 'baumgartner-sync-boundary';
		const head = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' });
		const body = [`--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', head, `--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', text, `--${boundary}--`].join('\r\n');
		return JSON.parse(
			await this.request(`${UPLOAD_URL}?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`, {
				method: 'POST',
				headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
				body,
			})
		) as SyncRemoteFile;
	}

	async update(id: string, text: string): Promise<void> {
		await this.request(`${UPLOAD_URL}/${encodeURIComponent(id)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: text });
	}

	async remove(id: string): Promise<void> {
		await this.request(`${FILES_URL}/${encodeURIComponent(id)}`, { method: 'DELETE' });
	}

	private async request(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<string> {
		const state = { hasNewToken: false };
		for (const delay of [...RETRY_DELAYS_MS, null]) {
			const token = await this.options.tokens.getAccessToken();
			const response = await this.options.fetcher(url, { ...init, headers: { ...init.headers, 'Cache-Control': 'no-store', Authorization: `Bearer ${token}` } }).catch(() => {
				throw new SyncError('offline');
			});
			const text = await response.text().catch(() => {
				throw new SyncError('offline');
			});
			if (response.ok) return text;
			if (response.status === 401) {
				this.options.tokens.invalidate(token);
				if (state.hasNewToken) throw new SyncError('login');
				state.hasNewToken = true;
				continue;
			}
			const canRetry = response.status === 429 || response.status >= 500 || (response.status === 403 && /rateLimitExceeded/i.test(text));
			if (!canRetry || delay === null) throw GoogleDriveAppDataStore.toError(response.status, text);
			await this.wait(delay);
		}
		throw new SyncError('google', 'retries');
	}

	private static toError(status: number, text: string): SyncError {
		if (status === 403 && text.includes('storageQuotaExceeded')) return new SyncError('quota');
		if (status === 403 && /insufficient/i.test(text)) return new SyncError('denied');
		return new SyncError('google', String(status));
	}
}
