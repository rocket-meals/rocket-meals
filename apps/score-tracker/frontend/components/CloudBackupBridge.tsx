import React from 'react';
import { CloudKvAutoBackup, useTheme } from 'repo-depkit-common-ui';
import { SCORE_TRACKER_CLOUD_BACKUP_APP, hasScoreTrackerLocalData, scoreTrackerCloudBackupStorage, scoreTrackerCloudBackupTexts } from '../helpers/CloudBackupStorage';

const PRIMARY_COLOR = '#2563eb';

/**
 * Keeps the automatic iCloud backup of all Punktlandung data up to date and, on a fresh
 * install without data, asks once whether the backup should be restored. Renders nothing.
 * Must sit inside the ModalProvider. Does nothing where there is no cloud adapter (Android, web).
 */
export default function CloudBackupBridge() {
  const { theme } = useTheme();
  return <CloudKvAutoBackup storage={scoreTrackerCloudBackupStorage} app={SCORE_TRACKER_CLOUD_BACKUP_APP} hasLocalData={hasScoreTrackerLocalData} texts={scoreTrackerCloudBackupTexts} accentColor={PRIMARY_COLOR} textColor={theme.screen.text} />;
}
