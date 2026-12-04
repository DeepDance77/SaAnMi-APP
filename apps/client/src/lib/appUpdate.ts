import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

import { api, ApiError, getApiBaseUrl } from './api';

/** Auf dem Server hinterlegte Android-App (vom Administrator hochgeladen). */
export interface AndroidRelease {
  version: string;
  version_code: number;
  size_bytes: number;
  sha256: string;
  signer_sha256: string;
  uploaded_at: string;
}

/**
 * Versionsnummer wie im Android-Bau: 1.2.3 -> 10203 (siehe .github/workflows/android-apk.yml).
 * Liefert null bei unbrauchbaren Angaben.
 */
export function versionCode(version: string | null | undefined): number | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec((version ?? '').trim());
  if (!m) return null;
  const [ma, mi, pa] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mi > 99 || pa > 99) return null;
  return ma * 10000 + mi * 100 + pa;
}

/** Version dieser installierten App (nur in der Android-App sinnvoll). */
export function installedVersion(): string | null {
  return Constants.expoConfig?.version ?? null;
}

/** Gibt es eine neuere Version als die installierte? Nur in der Android-App. */
export function isUpdateAvailable(
  release: Pick<AndroidRelease, 'version_code'> | null,
  installed: string | null,
  os: string = Platform.OS,
): boolean {
  if (os !== 'android' || !release) return false;
  const own = versionCode(installed);
  return own !== null && release.version_code > own;
}

/** Aktuelle Android-App vom Server; null, wenn noch keine hinterlegt ist. */
export async function fetchAndroidRelease(): Promise<AndroidRelease | null> {
  try {
    return await api<AndroidRelease>('/app/android');
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Lädt die App über einen kurzlebigen, signierten Link: Der Browser bzw. Android lädt die Datei
 * direkt und bietet danach „Installieren“ an. Im Link steht kein Zugangstoken.
 */
export async function downloadAndroidApp(): Promise<void> {
  const { url } = await api<{ url: string }>('/app/android/link', { method: 'POST' });
  const full = `${getApiBaseUrl()}${url}`;
  if (Platform.OS === 'web') {
    window.location.href = full;
    return;
  }
  await Linking.openURL(full);
}
