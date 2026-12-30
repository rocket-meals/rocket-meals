import type { SyncLocalList, SyncRecord } from 'repo-depkit-common';
import { createDriveSync } from 'repo-depkit-common-ui';
import type { DriveSyncController } from 'repo-depkit-common-ui';
import { GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID } from '../config';
import { loadPersistedState, loadWalkedEdgesRedLineState, loadWalkedEdgesState } from '../store/hexTileSlice';
import { store } from '../store/store';
import { applyRouteBenches, rebuildMapFromActivities } from './ActivityMapRebuildHelper';
import { activityStorage, loadActivities } from './ActivityStorage';
import type { SavedActivity } from './ActivityStorage';
import { isAvailable as isH3Available } from './H3Helper';
import { loadHexTileFeatureCache } from './HexTileFeatureStorage';
import { saveHexTileState, saveWalkedEdges, saveWalkedEdgesRedLine } from './HexTileStorage';
import { mergeRebuiltTiles } from './MapMergeHelper';
import { isRecordingActive } from './RecordingActivityTracker';
import { isValidRoute, loadRoutes, routeStorage } from './RouteStorage';
import { geonexiaSyncMarks, isDriveSyncAvailable, PendingMapActivities } from './SyncedItemStorage';
import { SyncRevision } from './SyncRevision';

function isValidActivity(value: SyncRecord): boolean {
	return typeof value.startedAt === 'number' && typeof value.endedAt === 'number' && Array.isArray(value.routePoints) && typeof value.stats === 'object' && value.stats !== null;
}

/** Exported for the tests. */
export const GEONEXIA_SYNC_LISTS: readonly SyncLocalList[] = [
	activityStorage.toSyncList({
		// The recording itself and everything calculated from it belong together. What the user
		// adds afterwards can be changed on two devices without getting in each other's way.
		rules: { independentFields: ['rating', 'weatherType', 'weatherTemperature', 'routeId'] },
		isValid: isValidActivity,
		onNewItem: async (id) => [await PendingMapActivities.entryWith(id)],
	}),
	routeStorage.toSyncList({
		rules: { independentFields: ['name', 'sportType'], setFields: ['activityIds'] },
		isValid: isValidRoute,
	}),
];

/** The real map is loaded and nobody is recording on it. */
function canTouchMap(): boolean {
	const { isDevMode, resetToken } = store.getState().hexTiles;
	return resetToken > 0 && !isDevMode && !isRecordingActive();
}

/**
 * Draws activities from other devices on the hex map. The map itself is not synced, every
 * device builds it from the activities. Everything already on it stays.
 */
export async function drawPendingActivitiesOnMap(): Promise<void> {
	const pending = await PendingMapActivities.load();
	if (pending.length === 0 || !canTouchMap() || !isH3Available()) return;
	const [activities, routes, featureCache] = await Promise.all([loadActivities(), loadRoutes(), loadHexTileFeatureCache()]);
	const { homeHexTile } = store.getState().playerInformation;
	const rebuild = (list: SavedActivity[]) => {
		const sorted = [...list].sort((a, b) => a.startedAt - b.startedAt);
		const map = rebuildMapFromActivities(sorted, featureCache, homeHexTile);
		applyRouteBenches(map.records, sorted, routes);
		return map;
	};
	const before = rebuild(activities.filter((activity) => !pending.includes(activity.id)));
	const after = rebuild(activities);
	// A recording may have started while the activities were loading.
	if (!canTouchMap()) return;
	const { records, walkedEdges, walkedEdgesRedLine } = store.getState().hexTiles;
	const tiles = mergeRebuiltTiles(records, before.records, after.records);
	const edges = [...new Set([...walkedEdges, ...after.walkedEdges])];
	const redLineEdges = [...new Set([...walkedEdgesRedLine, ...after.walkedEdgesRedLine])];
	store.dispatch(loadPersistedState(tiles));
	store.dispatch(loadWalkedEdgesState(edges));
	store.dispatch(loadWalkedEdgesRedLineState(redLineEdges));
	await Promise.all([saveHexTileState(tiles), saveWalkedEdges(edges), saveWalkedEdgesRedLine(redLineEdges)]);
	await PendingMapActivities.done(pending);
}

/**
 * Sync of recorded activities and routes over the user's own Google Drive. The hex map is
 * rebuilt from them, settings stay on the device. The native modules are required lazily,
 * so other platforms never evaluate them.
 */
function createGeonexiaDriveSync(): DriveSyncController | null {
	if (!isDriveSyncAvailable()) return null;
	const { uuid } = require('expo') as typeof import('expo');
	const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
	const secureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
	return createDriveSync({
		app: 'geonexia',
		clientId: GOOGLE_DRIVE_SYNC_IOS_CLIENT_ID,
		lists: GEONEXIA_SYNC_LISTS,
		marks: geonexiaSyncMarks,
		canSync: canTouchMap,
		onLocalDataChanged: async () => {
			SyncRevision.bump();
			// The activities are safe already, a problem with the map must not end the sync.
			await drawPendingActivitiesOnMap().catch((err) => console.warn('[DriveSync] Failed to update the map:', err));
		},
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
export const geonexiaDriveSync = createGeonexiaDriveSync();
