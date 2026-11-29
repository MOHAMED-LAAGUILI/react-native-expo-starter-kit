import { DevSettings } from 'react-native';
import { isWeb } from '@/utils/platform';

/**
 * Restarts the JavaScript app (a full reload of the bundle, state reset).
 *
 * - Release builds: `expo-updates` `reloadAsync()` — the Expo-native restart,
 *   works in Expo Go and needs no extra native library.
 * - Development: `expo-updates` is disabled there, so use React Native's
 *   `DevSettings.reload()`.
 * - Web: reload the page.
 *
 * Replaces `react-native-restart`, removed because Expo Go doesn't ship it.
 */
export async function restartApp(): Promise<void> {
  if (isWeb) {
    globalThis.location?.reload();
    return;
  }
  if (__DEV__) {
    DevSettings.reload();
    return;
  }
  const Updates = await import('expo-updates');
  await Updates.reloadAsync();
}
