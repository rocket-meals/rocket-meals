import type { Middleware } from '@reduxjs/toolkit';
import type { SyncMark } from 'repo-depkit-common';
import { KvSyncMarkStore } from 'repo-depkit-common-ui';
import { Platform } from 'react-native';
import { GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID } from '../config';

/** iOS only: Android needs its own OAuth client and another way to sign in. */
export function isDriveSyncAvailable(): boolean {
	return Platform.OS === 'ios' && GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID !== '';
}

/** The lists that are synced between devices, by the name they have in the sync. */
export type SyncedLists = Record<'friends' | 'gameTypes' | 'history', readonly { id: string }[]>;
export type SyncedListName = keyof SyncedLists;

const LIST_NAMES: readonly SyncedListName[] = ['friends', 'gameTypes', 'history'];

/** Actions that load a list from storage. The sync has to wait for all of them. */
const LOAD_ACTIONS: Readonly<Record<string, SyncedListName>> = {
	'friends/loadFriends': 'friends',
	'gameTypes/loadGameTypes': 'gameTypes',
	'gameHistory/loadGameHistory': 'history',
};

/** The only actions that mean "the user deleted this". Their payload is the id. */
const REMOVE_ACTIONS: Readonly<Record<string, SyncedListName>> = {
	'friends/removeFriend': 'friends',
	'gameTypes/removeGameType': 'gameTypes',
	'gameHistory/removeGameFromHistory': 'history',
};

/** Actions of the sync itself, they are not changes of the user. */
const SYNC_ACTIONS: readonly string[] = ['friends/applySyncedFriend', 'gameTypes/applySyncedGameType', 'gameHistory/applySyncedGame'];

/**
 * What an action changed, entry by entry. An entry that is gone without an explicit remove
 * action is not reported: the sync must never take a missing entry for a deleted one.
 */
export function collectSyncMarks(before: SyncedLists, after: SyncedLists, action: { type: string; payload?: unknown }, at: number): Omit<SyncMark, 'token'>[] {
	if (action.type in LOAD_ACTIONS || SYNC_ACTIONS.includes(action.type)) return [];
	return LIST_NAMES.filter((name) => before[name] !== after[name]).flatMap((list) => {
		const previous = new Map(before[list].map((entry) => [entry.id, entry]));
		const changed = after[list].filter((entry) => previous.get(entry.id) !== entry).map((entry) => ({ list, id: entry.id, kind: 'changed' as const, at }));
		const removedId = REMOVE_ACTIONS[action.type] === list ? action.payload : undefined;
		const isRemoved = typeof removedId === 'string' && previous.has(removedId) && !after[list].some((entry) => entry.id === removedId);
		return isRemoved ? [...changed, { list, id: removedId, kind: 'deleted' as const, at }] : changed;
	});
}

/** Notes every change of friends, games and matches for the sync between devices. */
export class SyncMarkTracker {
	static readonly marks = new KvSyncMarkStore('score-tracker');
	private static readonly loaded = new Set<SyncedListName>();
	private static pending: Promise<void> = Promise.resolve();

	static get isEverythingLoaded(): boolean {
		return LIST_NAMES.every((name) => SyncMarkTracker.loaded.has(name));
	}

	/** Resolves when all changes made so far are noted. */
	static flush(): Promise<void> {
		return SyncMarkTracker.pending;
	}

	static createMiddleware<State>(select: (state: State) => SyncedLists): Middleware<object, State> {
		return (api) => (next) => (action) => {
			const before = select(api.getState());
			const result = next(action);
			if (typeof action === 'object' && action !== null && 'type' in action && typeof action.type === 'string') {
				const loadedList = LOAD_ACTIONS[action.type];
				if (loadedList) SyncMarkTracker.loaded.add(loadedList);
				const marks = isDriveSyncAvailable() ? collectSyncMarks(before, select(api.getState()), action as { type: string; payload?: unknown }, Date.now()) : [];
				if (marks.length > 0) SyncMarkTracker.save(marks);
			}
			return result;
		};
	}

	private static save(marks: Omit<SyncMark, 'token'>[]): void {
		SyncMarkTracker.pending = SyncMarkTracker.pending
			.then(() => SyncMarkTracker.marks.markAll(marks))
			// A lost "changed" note is found by the full comparison after the next start.
			.catch((err) => console.warn('[SyncMarkTracker] Failed to note a change:', err));
	}
}
