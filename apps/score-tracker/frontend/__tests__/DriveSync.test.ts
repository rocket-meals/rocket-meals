import { addFriend, applySyncedFriend, importFriends, loadFriends, removeFriend, renameFriend } from '../store/friendsSlice';
import { archiveGame, loadGameHistory } from '../store/gameHistorySlice';
import { loadMatch } from '../store/gameSlice';
import { loadGameTypes } from '../store/gameTypesSlice';
import { store } from '../store/store';
import { GoogleOAuthHelper } from 'repo-depkit-common';
import { createDriveSync } from 'repo-depkit-common-ui';
import { SCORE_TRACKER_SYNC_LISTS } from '../helpers/DriveSync';
import { collectSyncMarks } from '../helpers/SyncMarkTracker';
import type { SyncedLists } from '../helpers/SyncMarkTracker';
import type { GameHistoryEntry } from '../helpers/GameHistoryStorage';

jest.mock('repo-depkit-common-ui', () => ({
	getStorageItem: jest.fn(async () => null),
	setStorageItem: jest.fn(async () => undefined),
	buildDriveSyncTexts: () => ({}),
	createDriveSync: jest.fn(() => null),
	KvSyncMarkStore: class {
		markAll = jest.fn(async () => undefined);
	},
}));

const friend = (id: string, name = id) => ({ id, name, color: '#fff', createdAt: 1 });
const [friendsList, , historyList] = SCORE_TRACKER_SYNC_LISTS;

function marksOf(action: Parameters<typeof store.dispatch>[0] & { type: string; payload?: unknown }) {
	const lists = (): SyncedLists => ({ friends: store.getState().friends.friends, gameTypes: store.getState().gameTypes.gameTypes, history: store.getState().gameHistory.entries });
	const before = lists();
	store.dispatch(action);
	return collectSyncMarks(before, lists(), action, 7).map(({ list, id, kind }) => `${list} ${id} ${kind}`);
}

beforeEach(() => {
	store.dispatch(loadFriends([friend('a'), friend('b')]));
	store.dispatch(loadGameHistory([]));
});

describe('collectSyncMarks', () => {
	it('notes only the entries the user touched', () => {
		expect(marksOf(renameFriend({ friendId: 'a', name: 'Anna' }))).toEqual(['friends a changed']);
		expect(marksOf(renameFriend({ friendId: 'a', name: 'Anna' }))).toEqual([]);
		expect(marksOf(removeFriend('b'))).toEqual(['friends b deleted']);
		expect(marksOf(removeFriend('b'))).toEqual([]);
		expect(marksOf(importFriends([friend('c')]))).toEqual(['friends c changed']);
		const added = addFriend('Neu', '#000');
		expect(marksOf(added)).toEqual([`friends ${added.payload.id} changed`]);
	});

	it('never takes loading or the sync itself for a change of the user', () => {
		expect(marksOf(loadFriends([]))).toEqual([]);
		expect(marksOf(applySyncedFriend({ id: 'a', value: friend('a') }))).toEqual([]);
		expect(marksOf(applySyncedFriend({ id: 'a', value: null }))).toEqual([]);
	});
});

describe('sync lists', () => {
	it('are used on iOS with a valid client id, once everything is loaded', () => {
		const [options] = jest.mocked(createDriveSync).mock.calls[0]!;
		expect(GoogleOAuthHelper.isClientId(options.clientId)).toBe(true);
		expect(options.canSync()).toBe(false);
		store.dispatch(loadGameTypes([]));
		expect(options.canSync()).toBe(true);
	});

	it('write only when the entry was not changed since reading', async () => {
		const read = await friendsList!.read('a');
		store.dispatch(renameFriend({ friendId: 'a', name: 'schneller' }));
		expect(await friendsList!.write('a', friend('a', 'alt'), read?.token)).toBe(false);
		expect(store.getState().friends.friends[0]?.name).toBe('schneller');
		expect(await friendsList!.write('a', friend('a', 'neu'), (await friendsList!.read('a'))?.token)).toBe(true);
		expect(await friendsList!.write('c', friend('c'), null)).toBe(true);
		expect(await friendsList!.write('c', friend('c'), null)).toBe(false);
		expect(store.getState().friends.friends.map((f) => f.name)).toEqual(['neu', 'b', 'c']);
		expect(await friendsList!.remove('b', (await friendsList!.read('b'))?.token)).toBe(true);
		expect(await friendsList!.listIds()).toEqual(['a', 'c']);
	});

	it('update a finished match that is open right now', async () => {
		const entry: GameHistoryEntry = { id: 'm', endedAt: 5, roundsCount: 1, players: [{ playerId: 'p', name: 'P', color: '#fff' }], finalScores: { p: 1 }, rounds: [{ id: 'r', scores: { p: 1 } }] };
		store.dispatch(archiveGame(entry));
		store.dispatch(loadMatch(entry));
		const token = (await historyList!.read('m'))?.token;
		await historyList!.write('m', { ...entry, finalScores: { p: 9 }, rounds: [{ id: 'r', scores: { p: 9 } }] }, token);
		expect(store.getState().game.rounds[0]?.scores.p).toBe(9);
		expect(store.getState().gameHistory.entries.map((e) => e.finalScores.p)).toEqual([9]);
	});
});
