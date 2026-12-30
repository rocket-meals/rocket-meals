/**
 * What can go wrong while syncing. Same codes as the web version (baumgartner-sync.js):
 *
 * - `login`: the user has to sign in again
 * - `closed`: the sign in window was closed
 * - `denied`: the right for the app folder is missing
 * - `offline`: Google could not be reached
 * - `format`: a file in the app folder cannot be read
 * - `newer`: the file comes from a newer app version
 * - `quota`: the user's Google storage is full
 * - `busy`: other devices or the app kept changing the data, a later run finishes the job
 * - `stopped`: the app ended the run, not an error for the user
 * - `google`: any other error
 */
export type SyncErrorCode = 'login' | 'closed' | 'denied' | 'offline' | 'format' | 'newer' | 'quota' | 'busy' | 'stopped' | 'google';

/** Never put a token into `detail`: the message may end up in a log. */
export class SyncError extends Error {
	readonly code: SyncErrorCode;

	constructor(code: SyncErrorCode, detail = '') {
		super(detail ? `${code}: ${detail}` : code);
		this.name = 'SyncError';
		this.code = code;
	}

	static codeOf(error: unknown): SyncErrorCode {
		return error instanceof SyncError ? error.code : 'google';
	}
}
