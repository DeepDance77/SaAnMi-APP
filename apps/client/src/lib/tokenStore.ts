import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Ablage des Refresh-Tokens.
 * - iOS/Android: verschlüsselt im Keychain bzw. Android Keystore (expo-secure-store)
 * - Web: gar nicht im JavaScript – dort liegt es als HttpOnly-Cookie beim Browser
 */
const KEY = 'saanmi.refresh_token';

export const tokenStore = {
  async getRefresh(): Promise<string | null> {
    if (Platform.OS === 'web') return null;
    return SecureStore.getItemAsync(KEY);
  },
  async setRefresh(token: string | null): Promise<void> {
    if (Platform.OS === 'web') return;
    if (token) await SecureStore.setItemAsync(KEY, token);
    else await SecureStore.deleteItemAsync(KEY);
  },
};
