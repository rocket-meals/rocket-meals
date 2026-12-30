import { commonTranslations, createTranslator, TranslationLanguage } from 'repo-depkit-common';
import type { CommonTranslationKeys, SyncLocalList, SyncRecord } from 'repo-depkit-common';
import { buildDriveSyncTexts, createDriveSync } from 'repo-depkit-common-ui';
import type { DriveSyncController, DriveSyncTexts } from 'repo-depkit-common-ui';
import { GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID } from '../config';
import { applySyncedFriend } from '../store/friendsSlice';
import { applySyncedGame } from '../store/gameHistorySlice';
import { loadMatch } from '../store/gameSlice';
import { applySyncedGameType } from '../store/gameTypesSlice';
import { store } from '../store/store';
import { isValidFriend, writeFriends } from './FriendsStorage';
import type { Friend } from './FriendsStorage';
import { writeGameHistory } from './GameHistoryStorage';
import type { GameHistoryEntry } from './GameHistoryStorage';
import { writeGameTypes } from './GameTypesStorage';
import type { GameType } from './GameTypesStorage';
import { isDriveSyncAvailable, SyncMarkTracker } from './SyncMarkTracker';

type Entry = { id: string };

function isValidGameType(value: SyncRecord): boolean {
	return typeof value.name === 'string' && typeof value.icon === 'string' && typeof value.createdAt === 'number';
}

function isValidHistoryEntry(value: SyncRecord): boolean {
	return typeof value.endedAt === 'number' && Array.isArray(value.players) && typeof value.finalScores === 'object' && value.finalScores !== null;
}

/**
 * A list of the redux store as the sync sees it. The store never changes an entry in place,
 * so the object itself tells whether an entry is still the same.
 */
function createSyncList<T extends Entry>(options: Pick<SyncLocalList, 'name' | 'rules'> & { select: () => readonly T[]; apply: (id: string, value: T | null) => void; isValid: (value: SyncRecord) => boolean; save: () => Promise<void> }): SyncLocalList {
	const find = (id: string): T | null => options.select().find((entry) => entry.id === id) ?? null;
	const applyIfUnchanged = async (id: string, value: T | null, expected: unknown): Promise<boolean> => {
		if (find(id) !== expected) return false;
		options.apply(id, value);
		return true;
	};
	return {
		name: options.name,
		rules: options.rules,
		listIds: async () => {
			// A deleted entry must already be noted as deleted when it is missing here.
			await SyncMarkTracker.flush();
			return options.select().map((entry) => entry.id);
		},
		read: async (id) => {
			const entry = find(id);
			return entry && { value: entry as unknown as SyncRecord, token: entry };
		},
		write: (id, value, expected) => applyIfUnchanged(id, value as unknown as T, expected),
		remove: (id, expected) => applyIfUnchanged(id, null, expected),
		isValid: (id, value) => value.id === id && options.isValid(value),
		// The store saves itself a moment later and only logs errors. The sync has to be sure.
		commit: options.save,
	};
}

/** Exported for the tests. */
export const SCORE_TRACKER_SYNC_LISTS: readonly SyncLocalList[] = [
	createSyncList<Friend>({
		name: 'friends',
		rules: { independentFields: ['name', 'color', 'avatarConfig'] },
		select: () => store.getState().friends.friends,
		apply: (id, value) => store.dispatch(applySyncedFriend({ id, value })),
		isValid: isValidFriend,
		save: () => writeFriends(store.getState().friends.friends),
	}),
	createSyncList<GameType>({
		name: 'gameTypes',
		rules: { independentFields: ['name', 'icon', 'imageUrl'] },
		select: () => store.getState().gameTypes.gameTypes,
		apply: (id, value) => store.dispatch(applySyncedGameType({ id, value })),
		isValid: isValidGameType,
		save: () => writeGameTypes(store.getState().gameTypes.gameTypes),
	}),
	createSyncList<GameHistoryEntry>({
		name: 'history',
		select: () => store.getState().gameHistory.entries,
		apply: (id, value) => {
			store.dispatch(applySyncedGame({ id, value }));
			// An archived match that is open for viewing would otherwise write its old content
			// back into the history with the next edit.
			const { status, matchId } = store.getState().game;
			if (value && status === 'finished' && matchId === id) store.dispatch(loadMatch(value));
		},
		isValid: isValidHistoryEntry,
		save: () => writeGameHistory(store.getState().gameHistory.entries),
	}),
];

/**
 * Sync of friends, games and archived matches over the user's own Google Drive. The running
 * match, the dice history and the settings stay on the device. The native modules are
 * required lazily, so other platforms never evaluate them.
 */
function createScoreTrackerDriveSync(): DriveSyncController | null {
	if (!isDriveSyncAvailable()) return null;
	const { uuid } = require('expo') as typeof import('expo');
	const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
	const secureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
	return createDriveSync({
		app: 'score-tracker',
		clientId: GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID,
		lists: SCORE_TRACKER_SYNC_LISTS,
		marks: SyncMarkTracker.marks,
		canSync: () => SyncMarkTracker.isEverythingLoaded,
		fullScanOnStart: true,
		browser: require('expo-web-browser') as typeof import('expo-web-browser'),
		secureStore: {
			getItem: (key) => SecureStore.getItemAsync(key, secureStoreOptions),
			setItem: (key, value) => SecureStore.setItemAsync(key, value, secureStoreOptions),
			deleteItem: (key) => SecureStore.deleteItemAsync(key, secureStoreOptions),
		},
		createUuid: () => uuid.v4(),
	});
}

/** Null as long as there is no client id in config.ts, and on Android and web. */
export const scoreTrackerDriveSync = createScoreTrackerDriveSync();

/** German like the whole interface of Punktlandung, the texts come from the shared catalogue. */
export const scoreTrackerDriveSyncTexts: DriveSyncTexts = buildDriveSyncTexts(createTranslator<CommonTranslationKeys>({ resources: commonTranslations, language: TranslationLanguage.DE }));

export function formatDriveSyncDate(date: Date): string {
	return date.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
