import { Platform } from 'react-native';

/**
 * Restarts the app so every storage-backed slice re-hydrates, e.g. after a backup was
 * restored. Returns false when no programmatic reload is available (e.g. dev client without
 * expo-updates), in which case the caller asks the user to restart manually. expo-updates is
 * required lazily so common-ui does not hard-depend on it at bundle evaluation time.
 */
export async function reloadApp(): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.location.reload();
      return true;
    }
    return false;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Updates = require('expo-updates') as typeof import('expo-updates');
    await Updates.reloadAsync();
    return true;
  } catch (error) {
    console.warn('[AppReloadHelper] Programmatic reload failed:', error);
    return false;
  }
}
