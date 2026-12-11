import { Platform } from 'react-native';
import { createRnCloudKvBackupStorage } from 'repo-depkit-common-ui';
import type { CloudKvBackupStorage } from 'repo-depkit-common-ui';
import { getActivityIds } from './ActivityStorage';
import { getRouteIds } from './RouteStorage';

/** File name base of the automatic iCloud backup: /geonexia-auto-backup.json */
export const GEONEXIA_CLOUD_BACKUP_APP = 'geonexia';

/**
 * iCloud Drive adapter for the automatic backup (CloudKvAutoBackup from common-ui).
 * Only iOS gets one: Android backs the app's database up through Android Auto Backup
 * (allowBackup) and restores it before the first start, web keeps no cloud copy.
 * The native module is required lazily so other platforms never evaluate it.
 */
function createGeonexiaCloudBackupStorage(): CloudKvBackupStorage | null {
  if (Platform.OS !== 'ios') {
    return null;
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { CloudStorage, CloudStorageScope } = require('react-native-cloud-storage') as typeof import('react-native-cloud-storage');
  return createRnCloudKvBackupStorage(CloudStorage, CloudStorageScope.AppData);
}

export const geonexiaCloudBackupStorage = createGeonexiaCloudBackupStorage();

/**
 * True when the device holds recorded activities or routes. Only then the cloud backup
 * is written, and only without them the app offers to restore one. Settings alone do not
 * count: they are written with defaults on every fresh start.
 */
export async function hasGeonexiaLocalData(): Promise<boolean> {
  const [activityIds, routeIds] = await Promise.all([getActivityIds(), getRouteIds()]);
  return activityIds.length > 0 || routeIds.length > 0;
}
