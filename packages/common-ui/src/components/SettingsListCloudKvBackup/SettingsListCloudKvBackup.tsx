import { interpolateTranslation } from 'repo-depkit-common';
import React, { useCallback, useEffect, useState } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import SettingsList from '../SettingsList';
import { DEFAULT_DB_NAME } from '../../helpers/SqliteKeyValueStorage';
import { getCloudKvBackupModifiedAt, writeCloudKvBackup } from '../../helpers/CloudKvBackupHelper';
import { useCloudKvRestorePrompt } from '../CloudKvAutoBackup/CloudKvAutoBackup';
import type { CloudKvBackupTexts, CloudKvRestorePromptOptions } from '../CloudKvAutoBackup/CloudKvAutoBackup';

export type SettingsListCloudKvBackupTexts = CloudKvBackupTexts & {
  label: string;
  /** `{{date}}` is replaced with the date of the last cloud backup. */
  valueLastBackup: string;
  valueNoBackup: string;
  valueUnavailable: string;
  valueBusy: string;
  valueFailed: string;
};

/** English fallback for playbooks and prototypes. Apps pass translated texts. */
export const SETTINGS_LIST_CLOUD_KV_BACKUP_FALLBACK_TEXTS: Omit<SettingsListCloudKvBackupTexts, keyof CloudKvBackupTexts> = {
  label: 'iCloud backup',
  valueLastBackup: 'Last backup: {{date}}',
  valueNoBackup: 'No backup yet',
  valueUnavailable: 'iCloud not available',
  valueBusy: 'Saving...',
  valueFailed: 'Backup failed',
};

type BackupStatus = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'none' } | { kind: 'busy' } | { kind: 'failed' } | { kind: 'saved'; date: Date };

export interface SettingsListCloudKvBackupProps extends Omit<CloudKvRestorePromptOptions, 'texts' | 'accentColor' | 'textColor'> {
  hasLocalData: () => Promise<boolean>;
  texts?: Partial<SettingsListCloudKvBackupTexts>;
  iconBgColor: string;
  iconColor: string;
  textColor: string;
  groupPosition?: 'top' | 'middle' | 'bottom' | 'single';
  nativeID?: string;
}

/**
 * Settings row for the automatic cloud backup (see CloudKvAutoBackup): shows when the
 * last backup was saved and saves one right away on tap. On a device without data a tap
 * offers to restore the cloud backup instead, so it is never overwritten with nothing.
 */
const SettingsListCloudKvBackup: React.FC<SettingsListCloudKvBackupProps> = ({ storage, app, dbName = DEFAULT_DB_NAME, hasLocalData, texts: textsOverride, iconBgColor, iconColor, textColor, formatDate = (date: Date) => date.toLocaleString(), groupPosition = 'single', nativeID }) => {
  const texts = { ...SETTINGS_LIST_CLOUD_KV_BACKUP_FALLBACK_TEXTS, ...textsOverride };
  const [status, setStatus] = useState<BackupStatus>({ kind: 'loading' });
  const askRestore = useCloudKvRestorePrompt({ storage, app, dbName, texts: textsOverride, accentColor: iconBgColor, textColor, formatDate });

  const refresh = useCallback(async () => {
    if (!storage || !(await storage.isAvailable())) {
      setStatus({ kind: 'unavailable' });
      return;
    }
    const date = await getCloudKvBackupModifiedAt(storage, app);
    setStatus(date ? { kind: 'saved', date } : { kind: 'none' });
  }, [storage, app]);

  useEffect(() => {
    refresh().catch(() => setStatus({ kind: 'failed' }));
  }, [refresh]);

  const handlePress = useCallback(async () => {
    if (!storage || status.kind === 'busy' || status.kind === 'unavailable') return;
    if (!(await hasLocalData())) {
      if (status.kind === 'saved') {
        askRestore(status.date);
      }
      return;
    }
    setStatus({ kind: 'busy' });
    try {
      await writeCloudKvBackup(storage, { app, dbName, force: true });
      await refresh();
    } catch (error) {
      console.warn('[SettingsListCloudKvBackup] Backup failed:', error);
      setStatus({ kind: 'failed' });
    }
  }, [storage, status, hasLocalData, askRestore, app, dbName, refresh]);

  const valueByKind: Record<BackupStatus['kind'], string> = {
    loading: '...',
    unavailable: texts.valueUnavailable,
    none: texts.valueNoBackup,
    busy: texts.valueBusy,
    failed: texts.valueFailed,
    saved: status.kind === 'saved' ? interpolateTranslation(texts.valueLastBackup, { date: formatDate(status.date) }) : '',
  };

  return <SettingsList nativeID={nativeID} iconBgColor={iconBgColor} leftIcon={<MaterialCommunityIcons name="cloud-upload-outline" size={24} color={iconColor} />} label={texts.label} value={valueByKind[status.kind]} handleFunction={handlePress} groupPosition={groupPosition} />;
};

export default SettingsListCloudKvBackup;
