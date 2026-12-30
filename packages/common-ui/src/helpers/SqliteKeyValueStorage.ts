import * as SQLite from 'expo-sqlite';
import { getUtf8ByteLength } from './ByteSizeHelper';

// Shared key-value storage backend for apps in this monorepo that persist simple
// JSON blobs per key (previously done ad hoc per-app via expo-file-system JSON files).
// This is the native/default implementation on purpose: expo-sqlite's web build pulls in
// a wasm module that Metro can't resolve without extra bundler/server config, so it must
// never be imported into the web bundle - see SqliteKeyValueStorage.web.ts, which Metro
// picks instead for web builds (same pattern as apps/frontend/app/redux/storage/sqliteStorage.ts).

export const DEFAULT_DB_NAME = 'app_storage.db';

export type SqliteStorageKeyUsage = { key: string; bytes: number };

const dbPromises = new Map<string, Promise<SQLite.SQLiteDatabase>>();

// Exported (not just used internally) so apps that need direct SQL access beyond the
// get/set/remove helpers below - e.g. rocket-meals' AsyncStorage-to-sqlite migration, which
// needs transactions - can share this same connection/table-creation boilerplate instead of
// importing expo-sqlite and duplicating it themselves.
export function getKvDatabase(dbName: string = DEFAULT_DB_NAME): Promise<SQLite.SQLiteDatabase> {
	const existing = dbPromises.get(dbName);
	if (existing) {
		return existing;
	}
	const dbPromise = SQLite.openDatabaseAsync(dbName).then(async (db: SQLite.SQLiteDatabase) => {
		await db.execAsync('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT)');
		return db;
	});
	dbPromises.set(dbName, dbPromise);
	return dbPromise;
}

export async function getStorageItem(key: string, dbName: string = DEFAULT_DB_NAME): Promise<string | null> {
	const db = await getKvDatabase(dbName);
	const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
	return row ? row.value : null;
}

export async function setStorageItem(key: string, value: string, dbName: string = DEFAULT_DB_NAME): Promise<void> {
	const db = await getKvDatabase(dbName);
	await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, value);
}

export async function removeStorageItem(key: string, dbName: string = DEFAULT_DB_NAME): Promise<void> {
	const db = await getKvDatabase(dbName);
	await db.runAsync('DELETE FROM kv WHERE key = ?', key);
}

// Powers the debug "storage usage" settings list (see SettingsListSqliteStorage) - lists
// every key in the kv table with its approximate size. Skips internal sentinel keys wrapped
// in double underscores (e.g. rocket-meals' AsyncStorage-migration marker), matching what
// those apps' own debug screens already excluded before this moved here.
export async function getStorageUsage(
	dbName: string = DEFAULT_DB_NAME
): Promise<{ items: SqliteStorageKeyUsage[]; totalBytes: number }> {
	const db = await getKvDatabase(dbName);
	const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM kv');
	const items = rows
		.filter((row: { key: string; value: string }) => !(row.key.startsWith('__') && row.key.endsWith('__')))
		.map((row: { key: string; value: string }) => ({ key: row.key, bytes: getUtf8ByteLength(row.value ?? '') }))
		.sort((a: SqliteStorageKeyUsage, b: SqliteStorageKeyUsage) => b.bytes - a.bytes);
	const totalBytes = items.reduce((sum: number, item: SqliteStorageKeyUsage) => sum + item.bytes, 0);
	return { items, totalBytes };
}

export async function clearStorage(dbName: string = DEFAULT_DB_NAME): Promise<void> {
	const db = await getKvDatabase(dbName);
	await db.execAsync('DELETE FROM kv');
}

// Full dump of the kv table for backup/export. Unlike getStorageUsage this includes the
// internal sentinel keys (e.g. migration markers) on purpose: a restored backup should
// put the database into exactly the state it was exported in.
export async function getAllStorageEntries(dbName: string = DEFAULT_DB_NAME): Promise<Record<string, string>> {
	const db = await getKvDatabase(dbName);
	const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM kv');
	const entries: Record<string, string> = {};
	for (const row of rows) {
		entries[row.key] = row.value ?? '';
	}
	return entries;
}

// Backup restore counterpart to getAllStorageEntries: atomically replaces the whole kv
// table with the given entries so a restore never leaves a mix of old and new data.
export async function replaceAllStorageEntries(entries: Record<string, string>, dbName: string = DEFAULT_DB_NAME): Promise<void> {
	const db = await getKvDatabase(dbName);
	await db.withTransactionAsync(async () => {
		await db.execAsync('DELETE FROM kv');
		for (const [key, value] of Object.entries(entries)) {
			await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, value); // NOSONAR S9382 - sequential on purpose: statements inside one SQLite transaction on a single connection must run one after another
		}
	});
}

// ─── Building blocks for the sync between devices (see KvSyncStorage) ─────────

/**
 * Stores several entries at once. One single statement, so after a crash either all of them
 * are there or none - e.g. an item together with the note that it changed.
 */
export async function setStorageItems(entries: readonly (readonly [key: string, value: string])[], dbName: string = DEFAULT_DB_NAME): Promise<void> {
	if (entries.length === 0) return;
	const db = await getKvDatabase(dbName);
	await db.runAsync(`INSERT OR REPLACE INTO kv (key, value) VALUES ${entries.map(() => '(?, ?)').join(', ')}`, ...entries.flat());
}

/** All entries whose key starts with `prefix`. */
export async function getStorageEntriesByPrefix(prefix: string, dbName: string = DEFAULT_DB_NAME): Promise<Record<string, string>> {
	const db = await getKvDatabase(dbName);
	const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM kv WHERE substr(key, 1, ?) = ?', prefix.length, prefix);
	return Object.fromEntries(rows.map((row: { key: string; value: string }) => [row.key, row.value ?? '']));
}

/** All keys that start with `prefix`, without loading the values. */
export async function getStorageKeysByPrefix(prefix: string, dbName: string = DEFAULT_DB_NAME): Promise<string[]> {
	const db = await getKvDatabase(dbName);
	const rows = await db.getAllAsync<{ key: string }>('SELECT key FROM kv WHERE substr(key, 1, ?) = ?', prefix.length, prefix);
	return rows.map((row: { key: string }) => row.key);
}

/**
 * Changes an entry only if it still has the value `expected` (null: does not exist yet).
 * `value` null removes it. Returns whether it was changed. One single statement, so nothing
 * can slip in between the comparison and the write.
 */
export async function replaceStorageItemIfUnchanged(key: string, expected: string | null, value: string | null, dbName: string = DEFAULT_DB_NAME): Promise<boolean> {
	const db = await getKvDatabase(dbName);
	if (expected === null) {
		if (value === null) return true;
		return (await db.runAsync('INSERT OR IGNORE INTO kv (key, value) VALUES (?, ?)', key, value)).changes === 1;
	}
	if (value === null) {
		return (await db.runAsync('DELETE FROM kv WHERE key = ? AND value = ?', key, expected)).changes === 1;
	}
	return (await db.runAsync('UPDATE kv SET value = ? WHERE key = ? AND value = ?', value, key, expected)).changes === 1;
}
