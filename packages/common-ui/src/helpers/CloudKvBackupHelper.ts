import { CommonTranslationKeys } from 'repo-depkit-common';
import type { SettingsListCloudKvBackupTexts } from '../components/SettingsListCloudKvBackup/SettingsListCloudKvBackup';
import { DEFAULT_DB_NAME, getAllStorageEntries } from './SqliteKeyValueStorage';
import { KV_BACKUP_FILE_TYPE, KV_BACKUP_FILE_VERSION, parseKvBackupJson } from './KvBackupHelper';
import type { KvBackupFile } from './KvBackupHelper';

// Automatic backup of the shared kv storage (SqliteKeyValueStorage) into the user's own
// cloud (iCloud Drive on iOS), so a fresh install can offer to bring the data back without
// the user ever exporting a file by hand. The file format is the same one the manual
// export (SettingsListSqliteBackup) writes, so both restore paths share parseKvBackupJson.
//
// common-ui does not import a cloud library itself: an app that wants the auto backup
// passes a CloudKvBackupStorage adapter (e.g. around react-native-cloud-storage). Apps
// without the native module simply pass nothing and never pull it into their bundle.

/** Minimal file API the auto backup needs from a cloud provider. */
export interface CloudKvBackupStorage {
  /** True when the user is signed in to the cloud and the app may use its container. */
  isAvailable(): Promise<boolean>;
  exists(path: string): Promise<boolean>;
  /** Reads a UTF-8 text file. May wait until the cloud copy is downloaded. */
  readFile(path: string): Promise<string>;
  /** Creates or overwrites a UTF-8 text file. */
  writeFile(path: string, data: string): Promise<void>;
  /** Last modification time of the file, or null when it does not exist. */
  getModifiedAt(path: string): Promise<Date | null>;
}

export type CloudKvBackupWriteResult = 'written' | 'unchanged' | 'unavailable';

export interface CloudKvBackupOptions {
  /** App identifier, used as file name base: 'geonexia' -> /geonexia-auto-backup.json */
  app: string;
  dbName?: string;
}

/** Path of the auto backup file inside the app's private cloud container. */
export function getCloudKvBackupPath(app: string): string {
  return `/${app}-auto-backup.json`;
}

/**
 * Cheap content fingerprint of all kv entries (djb2 over the sorted JSON). Used to skip
 * rewriting the cloud file when nothing changed since the last backup of this session.
 */
export function fingerprintKvEntries(entries: Record<string, string>): string {
  const sortedKeys = Object.keys(entries).sort((a, b) => a.localeCompare(b));
  const serialized = JSON.stringify(sortedKeys.map(key => [key, entries[key]]));
  const state = { hash: 5381 };
  for (const character of serialized) {
    state.hash = ((state.hash * 33) ^ (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return `${serialized.length}:${state.hash.toString(16)}`;
}

/** Builds the backup file object from already loaded entries. */
export function buildKvBackupFile(entries: Record<string, string>, options: CloudKvBackupOptions & { exportedAt?: Date }): KvBackupFile {
  return {
    type: KV_BACKUP_FILE_TYPE,
    version: KV_BACKUP_FILE_VERSION,
    app: options.app,
    dbName: options.dbName ?? DEFAULT_DB_NAME,
    exportedAt: (options.exportedAt ?? new Date()).toISOString(),
    entries,
  };
}

// Module level state lives in a class with static fields (AGENTS.md: no `let`).
class CloudKvBackupState {
  /** Fingerprint of the last successfully written backup, per cloud path. */
  static readonly lastWrittenFingerprint = new Map<string, string>();
  /** Running write per cloud path, so overlapping triggers share one write. */
  static readonly writesInFlight = new Map<string, Promise<CloudKvBackupWriteResult>>();
}

/** Test hook: forget which backups were written in this session. */
export function resetCloudKvBackupState(): void {
  CloudKvBackupState.lastWrittenFingerprint.clear();
  CloudKvBackupState.writesInFlight.clear();
}

async function performCloudKvBackupWrite(storage: CloudKvBackupStorage, options: CloudKvBackupOptions & { force?: boolean; loadEntries?: (dbName: string) => Promise<Record<string, string>> }): Promise<CloudKvBackupWriteResult> {
  if (!(await storage.isAvailable())) {
    return 'unavailable';
  }
  const dbName = options.dbName ?? DEFAULT_DB_NAME;
  const path = getCloudKvBackupPath(options.app);
  const entries = await (options.loadEntries ?? getAllStorageEntries)(dbName);
  const fingerprint = fingerprintKvEntries(entries);
  if (!options.force && CloudKvBackupState.lastWrittenFingerprint.get(path) === fingerprint) {
    return 'unchanged';
  }
  const backup = buildKvBackupFile(entries, { app: options.app, dbName });
  await storage.writeFile(path, JSON.stringify(backup));
  CloudKvBackupState.lastWrittenFingerprint.set(path, fingerprint);
  return 'written';
}

/**
 * Writes the complete kv storage into the cloud backup file. Skips the write when the
 * content is unchanged since the last write of this session, unless `force` is set.
 *
 * Callers must make sure the local storage really holds the user's data before calling
 * this: writing an empty database would overwrite the only copy a fresh install could
 * restore from.
 */
export function writeCloudKvBackup(storage: CloudKvBackupStorage, options: CloudKvBackupOptions & { force?: boolean; loadEntries?: (dbName: string) => Promise<Record<string, string>> }): Promise<CloudKvBackupWriteResult> {
  const path = getCloudKvBackupPath(options.app);
  const running = CloudKvBackupState.writesInFlight.get(path);
  if (running) {
    return running;
  }
  const write = performCloudKvBackupWrite(storage, options).finally(() => {
    CloudKvBackupState.writesInFlight.delete(path);
  });
  CloudKvBackupState.writesInFlight.set(path, write);
  return write;
}

/** Modification time of the cloud backup, or null when there is none or no cloud. */
export async function getCloudKvBackupModifiedAt(storage: CloudKvBackupStorage, app: string): Promise<Date | null> {
  if (!(await storage.isAvailable())) {
    return null;
  }
  return storage.getModifiedAt(getCloudKvBackupPath(app));
}

/**
 * Loads and validates the cloud backup. Returns null when there is no cloud or no backup
 * file. Throws when the file exists but is not a valid backup.
 */
export async function readCloudKvBackup(storage: CloudKvBackupStorage, app: string): Promise<KvBackupFile | null> {
  if (!(await storage.isAvailable())) {
    return null;
  }
  const path = getCloudKvBackupPath(app);
  if (!(await storage.exists(path))) {
    return null;
  }
  return parseKvBackupJson(await storage.readFile(path));
}

/**
 * Structural shape of `CloudStorage` from react-native-cloud-storage (static API). Typed
 * here instead of imported so common-ui stays free of that native dependency.
 */
export interface RnCloudStorageLike<Scope> {
  isCloudAvailable(): Promise<boolean>;
  exists(path: string, scope?: Scope): Promise<boolean>;
  readFile(path: string, scope?: Scope): Promise<string>;
  writeFile(path: string, data: string, options?: { scope?: Scope }): Promise<void>;
  stat(path: string, scope?: Scope): Promise<{ mtime: Date }>;
}

/** Wraps react-native-cloud-storage's `CloudStorage` as a CloudKvBackupStorage. */
export function createRnCloudKvBackupStorage<Scope>(cloudStorage: RnCloudStorageLike<Scope>, scope: Scope): CloudKvBackupStorage {
  return {
    isAvailable: () => cloudStorage.isCloudAvailable(),
    exists: path => cloudStorage.exists(path, scope),
    readFile: path => cloudStorage.readFile(path, scope),
    writeFile: (path, data) => cloudStorage.writeFile(path, data, { scope }),
    getModifiedAt: async path => {
      if (!(await cloudStorage.exists(path, scope))) {
        return null;
      }
      return (await cloudStorage.stat(path, scope)).mtime;
    },
  };
}

/**
 * Resolves all texts of CloudKvAutoBackup and SettingsListCloudKvBackup from the shared
 * catalogue (CommonTranslationKeys.cloud_backup_*), so every app passes the same wording.
 */
export function buildCloudKvBackupTexts(translate: (key: CommonTranslationKeys) => string): SettingsListCloudKvBackupTexts {
  return {
    label: translate(CommonTranslationKeys.cloud_backup_label),
    valueLastBackup: translate(CommonTranslationKeys.cloud_backup_last_backup),
    valueNoBackup: translate(CommonTranslationKeys.cloud_backup_none),
    valueUnavailable: translate(CommonTranslationKeys.cloud_backup_unavailable),
    valueBusy: translate(CommonTranslationKeys.cloud_backup_saving),
    valueFailed: translate(CommonTranslationKeys.cloud_backup_failed),
    restoreTitle: translate(CommonTranslationKeys.cloud_backup_restore_title),
    restoreMessage: translate(CommonTranslationKeys.cloud_backup_restore_message),
    restoreButton: translate(CommonTranslationKeys.cloud_backup_restore_button),
    restoreLater: translate(CommonTranslationKeys.cloud_backup_restore_later),
    restoreErrorTitle: translate(CommonTranslationKeys.cloud_backup_restore_error_title),
    restoreErrorMessage: translate(CommonTranslationKeys.cloud_backup_restore_error_message),
    restartManuallyTitle: translate(CommonTranslationKeys.restart_required_title),
    restartManuallyMessage: translate(CommonTranslationKeys.restart_manually_message),
    ok: translate(CommonTranslationKeys.okay),
  };
}
