import { Platform } from 'react-native';
import { commonTranslations, createTranslator, TranslationLanguage } from 'repo-depkit-common';
import type { CommonTranslationKeys } from 'repo-depkit-common';
import { buildCloudKvBackupTexts, createRnCloudKvBackupStorage } from 'repo-depkit-common-ui';
import type { CloudKvBackupStorage, SettingsListCloudKvBackupTexts } from 'repo-depkit-common-ui';
import { loadDiceHistory } from './DiceHistoryStorage';
import { loadFriends } from './FriendsStorage';
import { loadGameHistory } from './GameHistoryStorage';
import { loadGameState } from './GameStorage';

/** File name base of the automatic iCloud backup: /score-tracker-auto-backup.json */
export const SCORE_TRACKER_CLOUD_BACKUP_APP = 'score-tracker';

/**
 * iCloud Drive adapter for the automatic backup (CloudKvAutoBackup from common-ui).
 * Only iOS gets one: Android backs the app's database up through Android Auto Backup
 * (allowBackup) and restores it before the first start, web keeps no cloud copy.
 * The native module is required lazily so other platforms never evaluate it.
 */
function createScoreTrackerCloudBackupStorage(): CloudKvBackupStorage | null {
  if (Platform.OS !== 'ios') {
    return null;
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { CloudStorage, CloudStorageScope } = require('react-native-cloud-storage') as typeof import('react-native-cloud-storage');
  return createRnCloudKvBackupStorage(CloudStorage, CloudStorageScope.AppData);
}

export const scoreTrackerCloudBackupStorage = createScoreTrackerCloudBackupStorage();

/**
 * True when the device holds games, friends or dice rolls. Only then the cloud backup is
 * written, and only without them the app offers to restore one. Settings and the built-in
 * game types do not count: they exist on every fresh start.
 */
export async function hasScoreTrackerLocalData(): Promise<boolean> {
  const [history, friends, diceHistory, game] = await Promise.all([loadGameHistory(), loadFriends(), loadDiceHistory(), loadGameState()]);
  return history.length > 0 || friends.length > 0 || diceHistory.length > 0 || game.players.length > 0;
}

/**
 * Texts of the backup row and restore question. Punktlandung has no catalogue of its own
 * and its whole interface is German, so they come from the shared catalogue in German.
 */
export const scoreTrackerCloudBackupTexts: SettingsListCloudKvBackupTexts = buildCloudKvBackupTexts(createTranslator<CommonTranslationKeys>({ resources: commonTranslations, language: TranslationLanguage.DE }));
