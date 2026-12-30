import { SyncEngine, SyncError } from 'repo-depkit-common';
import type { SyncErrorCode, SyncLocalList, SyncMarkStore, SyncRemoteStore, SyncStateStore } from 'repo-depkit-common';

export interface DriveSyncStatus {
	/** False until the stored connection was read. */
	isReady: boolean;
	/** The user switched the sync on for this device. */
	isConnected: boolean;
	isRunning: boolean;
	lastSyncAt: number | null;
	error: SyncErrorCode | null;
	/** Entries of the last sync that could not be fetched. */
	skipped: number;
	/** The user changed something that is not in the store yet. */
	hasPendingChanges: boolean;
}

export interface DriveSyncConnection {
	isConnected: boolean;
	lastSyncAt: number | null;
}

/** Whether the user switched the sync on. Belongs to the app's data, not to the keychain. */
export interface DriveSyncConnectionStore {
	load(): Promise<DriveSyncConnection>;
	save(connection: DriveSyncConnection): Promise<void>;
}

export interface DriveSyncLogin {
	signIn(): Promise<void>;
	signOut(): Promise<void>;
}

export interface DriveSyncControllerOptions {
	app: string;
	lists: readonly SyncLocalList[];
	marks: SyncMarkStore & { subscribe(listener: () => void): () => void };
	state: SyncStateStore;
	connection: DriveSyncConnectionStore;
	login: DriveSyncLogin;
	remote: SyncRemoteStore;
	createStoreId: () => string;
	/** False while the app must not be disturbed or has not loaded its data yet. */
	canSync: () => boolean;
	/** Compare every entry once after each app start (cheap for small lists only). */
	fullScanOnStart?: boolean;
	/** Called when a run changed local data, also when it ended with an error. */
	onLocalDataChanged?: () => Promise<void> | void;
	/** Time after the last change of the user until it is synced. */
	changeDelayMs?: number;
}

const CHANGE_DELAY_MS = 10_000;
/** Runs in a row while the user keeps changing data. The next trigger continues after that. */
const MAX_RUNS_IN_A_ROW = 3;

/** Runs the sync of an app and tells the user interface about it. One instance per app. */
export class DriveSyncController {
	private status: DriveSyncStatus = { isReady: false, isConnected: false, isRunning: false, lastSyncAt: null, error: null, skipped: 0, hasPendingChanges: false };
	private readonly listeners = new Set<() => void>();
	private readonly engine: SyncEngine;
	private initializing: Promise<void> | null = null;
	private running: Promise<void> | null = null;
	private changeTimer: ReturnType<typeof setTimeout> | null = null;
	private needsFullScan: boolean;

	constructor(private readonly options: DriveSyncControllerOptions) {
		this.needsFullScan = options.fullScanOnStart ?? false;
		this.engine = new SyncEngine({ ...options, shouldStop: () => !this.status.isConnected || !options.canSync() });
	}

	// ─── For useSyncExternalStore ─────────────────────────────────────────────

	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	readonly getStatus = (): DriveSyncStatus => this.status;

	private update(change: Partial<DriveSyncStatus>): void {
		this.status = { ...this.status, ...change };
		this.listeners.forEach(listener => listener());
	}

	// ─── Actions ──────────────────────────────────────────────────────────────

	/** Reads the stored connection once and from then on syncs changes of the user. */
	initialize(): Promise<void> {
		this.initializing ??= (async () => {
			this.update({ ...(await this.options.connection.load()), isReady: true });
			this.options.marks.subscribe(() => {
				void this.checkPendingChanges();
				this.syncSoon();
			});
			await this.checkPendingChanges();
		})();
		return this.initializing;
	}

	async connect(): Promise<void> {
		await this.initialize();
		try {
			await this.options.login.signIn();
		} catch (error) {
			const code = SyncError.codeOf(error);
			// Closing the window is a decision, not an error.
			this.update({ error: code === 'closed' ? this.status.error : code });
			return;
		}
		this.update({ isConnected: true, error: null });
		await this.options.connection.save({ isConnected: true, lastSyncAt: this.status.lastSyncAt });
		this.needsFullScan = true;
		await this.sync();
	}

	/** Ends the sync on this device. Resolves when no run is active any more. All data stays. */
	async disconnect(): Promise<void> {
		await this.initialize();
		this.update({ isConnected: false, error: null, skipped: 0 });
		await this.options.connection.save({ isConnected: false, lastSyncAt: this.status.lastSyncAt });
		await this.running;
		await this.options.login.signOut();
	}

	/** Syncs now. Never throws, the result is part of the status. */
	async sync(): Promise<void> {
		await this.initialize();
		if (!this.status.isConnected || !this.options.canSync()) return;
		this.running ??= this.runUntilDone().finally(() => {
			this.running = null;
		});
		await this.running;
	}

	private async checkPendingChanges(): Promise<void> {
		try {
			const hasPendingChanges = (await this.options.marks.load()).length > 0;
			if (hasPendingChanges !== this.status.hasPendingChanges) this.update({ hasPendingChanges });
		} catch {
			// Only for display, the sync itself reads the marks again.
		}
	}

	private syncSoon(): void {
		if (!this.status.isConnected) return;
		if (this.changeTimer) clearTimeout(this.changeTimer);
		this.changeTimer = setTimeout(() => {
			this.changeTimer = null;
			void this.sync();
		}, this.options.changeDelayMs ?? CHANGE_DELAY_MS);
	}

	private async runUntilDone(): Promise<void> {
		this.update({ isRunning: true });
		try {
			for (const _run of Array.from({ length: MAX_RUNS_IN_A_ROW })) {
				const summary = await this.engine.run({ fullScan: this.needsFullScan });
				this.needsFullScan = false;
				this.update({ skipped: summary.skipped });
				if (!summary.again) break;
			}
			await this.checkPendingChanges();
			const lastSyncAt = Date.now();
			this.update({ isRunning: false, error: null, lastSyncAt });
			await this.options.connection.save({ isConnected: this.status.isConnected, lastSyncAt });
		} catch (error) {
			const code = SyncError.codeOf(error);
			// The message of a SyncError never contains a token.
			if (code !== 'stopped') console.warn('[DriveSync] Sync failed:', error instanceof Error ? error.message : code);
			this.update({ isRunning: false, error: code === 'stopped' ? this.status.error : code });
		}
	}
}
