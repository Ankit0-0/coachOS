import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Set when the person taps "Not now"; the app stops asking until they turn AI on in Profile. */
const KEY = 'ai-consent-declined';

export async function hasDeclinedAi(): Promise<boolean> {
  try {
    const value = Platform.OS === 'web' ? (globalThis.localStorage?.getItem(KEY) ?? null) : await SecureStore.getItemAsync(KEY);
    return value === '1';
  } catch {
    return false;
  }
}

export async function setDeclinedAi(declined: boolean): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (declined) globalThis.localStorage?.setItem(KEY, '1');
      else globalThis.localStorage?.removeItem(KEY);
    } else if (declined) {
      await SecureStore.setItemAsync(KEY, '1');
    } else {
      await SecureStore.deleteItemAsync(KEY);
    }
  } catch {
    // Not remembered; the sheet may ask once more.
  }
}
