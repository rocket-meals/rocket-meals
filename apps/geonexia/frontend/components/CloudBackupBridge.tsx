import React, { useMemo } from 'react';
import { buildCloudKvBackupTexts, CloudKvAutoBackup, useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../hooks/useTranslation';
import { GEONEXIA_CLOUD_BACKUP_APP, geonexiaCloudBackupStorage, hasGeonexiaLocalData } from '../helpers/CloudBackupStorage';

const PRIMARY_COLOR = '#2563eb';

/**
 * Keeps the automatic iCloud backup of all Geonexia data up to date and, on a fresh
 * install without data, asks once whether the backup should be restored. Renders nothing.
 * Must sit inside the ModalProvider. Does nothing where there is no cloud adapter (Android, web).
 */
export default function CloudBackupBridge() {
  const { translate } = useTranslation();
  const { theme } = useTheme();
  const texts = useMemo(() => buildCloudKvBackupTexts(translate), [translate]);

  return <CloudKvAutoBackup storage={geonexiaCloudBackupStorage} app={GEONEXIA_CLOUD_BACKUP_APP} hasLocalData={hasGeonexiaLocalData} texts={texts} accentColor={PRIMARY_COLOR} textColor={theme.screen.text} />;
}
