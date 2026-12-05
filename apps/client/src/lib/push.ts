import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from './api';

/**
 * Push-Registrierung (nur iOS/Android).
 * Ablauf: Erlaubnis erfragen -> Expo-Push-Token holen -> beim Backend registrieren.
 * Voraussetzungen (siehe docs/DEPLOYMENT.md, Abschnitt Push):
 *  - EAS-Projekt-ID in app.json (extra.eas.projectId)
 *  - Android: kostenloses Firebase-Projekt (google-services.json, nicht im Repository)
 *  - iOS: Apple Developer Program (kostenpflichtig, nur nach Zustimmung)
 */

export type PushState =
  | { status: 'unsupported'; reason: string }
  | { status: 'not_configured'; reason: string }
  | { status: 'denied'; reason: string }
  | { status: 'active'; token: string }
  | { status: 'error'; reason: string };

let currentToken: string | null = null;

let handlerSet = false;

/** Meldungen auch anzeigen, wenn die App gerade geöffnet ist (einmalig, nur nativ). */
function ensureHandler() {
  if (handlerSet) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
  handlerSet = true;
}

function projectId(): string | undefined {
  const extra = (Constants.expoConfig?.extra ?? {}) as { eas?: { projectId?: string } };
  return extra.eas?.projectId ?? Constants.easConfig?.projectId;
}

export async function registerForPush(): Promise<PushState> {
  if (Platform.OS === 'web') {
    return { status: 'unsupported', reason: 'Im Browser gibt es keine Push-Nachrichten – der Verlauf in der App zeigt alle Meldungen.' };
  }
  if (!Device.isDevice) {
    return { status: 'unsupported', reason: 'Push funktioniert nur auf echten Geräten, nicht im Simulator.' };
  }
  const pid = projectId();
  if (!pid) {
    return {
      status: 'not_configured',
      reason: 'Push ist für diese App-Version noch nicht eingerichtet (Expo-Projekt fehlt beim Bau). Neuere Version installieren.',
    };
  }
  try {
    ensureHandler();
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Nachrichten und Erinnerungen',
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#3B5BDB',
      });
    }
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) {
      return { status: 'denied', reason: 'Benachrichtigungen sind in den Systemeinstellungen nicht erlaubt.' };
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: pid });
    await api('/devices', {
      method: 'POST',
      json: {
        platform: Platform.OS,
        push_token: token,
        device_name: Device.deviceName ?? Device.modelName ?? null,
      },
    });
    currentToken = token;
    return { status: 'active', token };
  } catch (e) {
    return { status: 'error', reason: (e as Error).message };
  }
}

/** Beim Abmelden: Dieses Gerät soll keine Meldungen mehr für den Benutzer erhalten. */
export async function unregisterPush(): Promise<void> {
  if (!currentToken) return;
  try {
    await api('/devices/unregister', { method: 'POST', json: { push_token: currentToken } });
  } catch {
    // Wenn der Server nicht erreichbar ist, deaktiviert ihn spätestens die Quittung von Expo
  }
  currentToken = null;
}
