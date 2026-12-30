import { interpolateTranslation } from 'repo-depkit-common';
import React, { useCallback, useEffect, useRef } from 'react';
import { AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { AppStateStatus } from 'react-native';
import { useMyScrollViewModal } from '../GlobalModal/useMyScrollViewModal';
import { DEFAULT_DB_NAME } from '../../helpers/SqliteKeyValueStorage';
import { restoreKvBackup } from '../../helpers/KvBackupHelper';
import { reloadApp } from '../../helpers/AppReloadHelper';
import { getCloudKvBackupModifiedAt, readCloudKvBackup, writeCloudKvBackup } from '../../helpers/CloudKvBackupHelper';
import type { CloudKvBackupStorage } from '../../helpers/CloudKvBackupHelper';

export type CloudKvBackupTexts = {
  restoreTitle: string;
  /** `{{date}}` is replaced with the date of the cloud backup. */
  restoreMessage: string;
  restoreButton: string;
  restoreLater: string;
  restoreErrorTitle: string;
  restoreErrorMessage: string;
  restartManuallyTitle: string;
  restartManuallyMessage: string;
  ok: string;
};

/** English fallback for playbooks and prototypes. Apps pass translated texts. */
export const CLOUD_KV_BACKUP_FALLBACK_TEXTS: CloudKvBackupTexts = {
  restoreTitle: 'Restore backup?',
  restoreMessage: 'There is no data on this device, but a backup from {{date}} was found in your iCloud. Do you want to restore it? If you continue without it, the backup will later be replaced by your new data.',
  restoreButton: 'Restore backup',
  restoreLater: 'Not now',
  restoreErrorTitle: 'Restore failed',
  restoreErrorMessage: 'The backup could not be restored.',
  restartManuallyTitle: 'Restart required',
  restartManuallyMessage: 'Please close the app completely and open it again.',
  ok: 'OK',
};

export interface CloudKvRestorePromptOptions {
  storage: CloudKvBackupStorage | null;
  app: string;
  dbName?: string;
  texts?: Partial<CloudKvBackupTexts>;
  accentColor: string;
  textColor: string;
  formatDate?: (date: Date) => string;
}

// Module level state lives in a class with static fields (AGENTS.md: no `let`).
class CloudKvAutoBackupSession {
  /** The restore question is asked at most once per app start, also when declined. */
  static restorePromptShown = false;
}

const defaultFormatDate = (date: Date): string => date.toLocaleString();

export function ModalButton({ label, color, backgroundColor, onPress }: Readonly<{ label: string; color: string; backgroundColor?: string; onPress: () => void }>) {
  return (
    <TouchableOpacity style={[styles.modalButton, backgroundColor ? { backgroundColor } : styles.modalButtonPlain]} onPress={onPress} activeOpacity={0.8}>
      <Text style={[styles.modalButtonText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

/**
 * Returns a function that asks the user whether the cloud backup should be restored and,
 * if so, replaces the local storage with it and restarts the app.
 */
export function useCloudKvRestorePrompt({ storage, app, dbName = DEFAULT_DB_NAME, texts: textsOverride, accentColor, textColor, formatDate = defaultFormatDate }: CloudKvRestorePromptOptions): (backupDate: Date) => void {
  const texts = { ...CLOUD_KV_BACKUP_FALLBACK_TEXTS, ...textsOverride };
  const { show, close } = useMyScrollViewModal();

  const showMessage = useCallback(
    (title: string, message: string) => {
      show({
        title,
        children: (
          <View style={styles.modalContent}>
            <Text style={[styles.modalText, { color: textColor }]}>{message}</Text>
            <ModalButton label={texts.ok} color="#ffffff" backgroundColor={accentColor} onPress={close} />
          </View>
        ),
      });
    },
    [show, close, textColor, accentColor, texts.ok]
  );

  const restore = useCallback(async () => {
    close();
    try {
      const backup = await readCloudKvBackup(storage as CloudKvBackupStorage, app);
      if (!backup) {
        throw new Error('Cloud backup disappeared before it could be restored');
      }
      await restoreKvBackup(backup, dbName);
      if (!(await reloadApp())) {
        setTimeout(() => showMessage(texts.restartManuallyTitle, texts.restartManuallyMessage), 300);
      }
    } catch (error) {
      console.error('[CloudKvAutoBackup] Restore failed:', error);
      setTimeout(() => showMessage(texts.restoreErrorTitle, texts.restoreErrorMessage), 300);
    }
  }, [close, storage, app, dbName, showMessage, texts]);

  return useCallback(
    (backupDate: Date) => {
      if (!storage) return;
      show({
        title: texts.restoreTitle,
        children: (
          <View style={styles.modalContent}>
            <Text style={[styles.modalText, { color: textColor }]}>{interpolateTranslation(texts.restoreMessage, { date: formatDate(backupDate) })}</Text>
            <ModalButton label={texts.restoreButton} color="#ffffff" backgroundColor={accentColor} onPress={restore} />
            <ModalButton label={texts.restoreLater} color={textColor} onPress={close} />
          </View>
        ),
      });
    },
    [storage, show, close, restore, textColor, accentColor, formatDate, texts.restoreTitle, texts.restoreMessage, texts.restoreButton, texts.restoreLater]
  );
}

export interface CloudKvAutoBackupProps extends CloudKvRestorePromptOptions {
  /**
   * Whether the local storage holds user data worth backing up. While it returns false
   * the cloud backup is never overwritten, and the app offers to restore it instead.
   */
  hasLocalData: () => Promise<boolean>;
}

/**
 * Delays after app start at which the restore check runs. iCloud may not know about the
 * backup file in the first seconds after a fresh install, so it looks again a bit later.
 */
const RESTORE_CHECK_DELAYS_MS = [0, 5000, 20000];

/**
 * Invisible component that keeps an automatic cloud copy of the shared kv storage:
 *
 * - Whenever the app goes to the background (and once at start) the complete storage is
 *   written to the cloud, if anything changed and the device holds data.
 * - When the app starts without data but a cloud backup exists, the user is asked once
 *   whether to restore it.
 *
 * Render it once inside the ModalProvider. With `storage` null it does nothing, so the
 * same code runs on platforms without a cloud adapter (Android relies on Auto Backup).
 */
const CloudKvAutoBackup: React.FC<CloudKvAutoBackupProps> = props => {
  const { storage, app, dbName = DEFAULT_DB_NAME, hasLocalData } = props;
  const askRestore = useCloudKvRestorePrompt(props);
  const askRestoreRef = useRef(askRestore);
  askRestoreRef.current = askRestore;

  const backupIfHasData = useCallback(async () => {
    if (!storage || !(await hasLocalData())) {
      return;
    }
    await writeCloudKvBackup(storage, { app, dbName });
  }, [storage, app, dbName, hasLocalData]);

  const checkForRestore = useCallback(async (): Promise<boolean> => {
    if (!storage || CloudKvAutoBackupSession.restorePromptShown) {
      return true;
    }
    if (await hasLocalData()) {
      await writeCloudKvBackup(storage, { app, dbName });
      return true;
    }
    const backupDate = await getCloudKvBackupModifiedAt(storage, app);
    if (!backupDate) {
      return false;
    }
    CloudKvAutoBackupSession.restorePromptShown = true;
    askRestoreRef.current(backupDate);
    return true;
  }, [storage, app, dbName, hasLocalData]);

  useEffect(() => {
    if (!storage) return undefined;
    const state = { done: false, timers: [] as ReturnType<typeof setTimeout>[] };
    for (const delay of RESTORE_CHECK_DELAYS_MS) {
      state.timers.push(
        setTimeout(() => {
          if (state.done) return;
          checkForRestore()
            .then(finished => {
              state.done = state.done || finished;
            })
            .catch(error => console.warn('[CloudKvAutoBackup] Restore check failed:', error));
        }, delay)
      );
    }
    return () => {
      state.done = true;
      state.timers.forEach(clearTimeout);
    };
  }, [storage, checkForRestore]);

  useEffect(() => {
    if (!storage) return undefined;
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        backupIfHasData().catch(error => console.warn('[CloudKvAutoBackup] Backup failed:', error));
      }
    });
    return () => subscription.remove();
  }, [storage, backupIfHasData]);

  return null;
};

const styles = StyleSheet.create({
  modalContent: {
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
  },
  modalText: {
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 8,
  },
  modalButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
  },
  modalButtonPlain: {
    backgroundColor: 'transparent',
  },
  modalButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
});

export default CloudKvAutoBackup;
