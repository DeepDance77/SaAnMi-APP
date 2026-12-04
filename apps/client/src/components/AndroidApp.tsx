import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, ErrorBanner, Muted } from '@/components/ui';
import type { AndroidRelease } from '@/lib/appUpdate';
import {
  downloadAndroidApp,
  fetchAndroidRelease,
  installedVersion,
  isUpdateAvailable,
} from '@/lib/appUpdate';
import { formatSize } from '@/lib/files';
import { formatDateTime } from '@/lib/format';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Aktuelle Android-App vom Server, beim Öffnen und beim Zurückkehren in die App (höchstens alle 6 h). */
function useAndroidRelease(throttle: boolean) {
  const [release, setRelease] = useState<AndroidRelease | null | undefined>(undefined);
  const last = useRef(0);
  const check = useCallback(() => {
    if (throttle && Date.now() - last.current < CHECK_EVERY_MS) return;
    last.current = Date.now();
    fetchAndroidRelease()
      .then(setRelease)
      .catch(() => setRelease((r) => r ?? null));
  }, [throttle]);
  useEffect(() => {
    check();
    if (!throttle) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, [check, throttle]);
  return release;
}

/** Hinweis in der Android-App, wenn auf dem Server eine neuere Version liegt. */
export function AppUpdateBanner() {
  if (Platform.OS !== 'android') return null;
  return <AppUpdateBannerInner />;
}

function AppUpdateBannerInner() {
  const release = useAndroidRelease(true);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!release || !isUpdateAvailable(release, installedVersion()) || dismissed === release.version_code) {
    return null;
  }
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadAndroidApp();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View
      accessibilityRole="alert"
      testID="app-update-banner"
      className="gap-2 rounded-lg border border-light-primary bg-light-surface p-4 dark:border-dark-primary dark:bg-dark-surface"
    >
      <Text className="text-base font-semibold text-light-text dark:text-dark-text">
        Neue App-Version {release.version} verfügbar
      </Text>
      <Muted>
        {`Du hast Version ${installedVersion() ?? '?'}. Nach dem Herunterladen die Datei öffnen und „Installieren“ ` +
          'tippen – deine Daten und die Anmeldung bleiben erhalten.'}
      </Muted>
      <ErrorBanner message={error} />
      <View className="flex-row flex-wrap gap-2">
        <Button label="Jetzt herunterladen" loading={busy} onPress={download} />
        <Button label="Später" variant="secondary" onPress={() => setDismissed(release.version_code)} />
      </View>
    </View>
  );
}

/** Einstellungen: Android-App herunterladen (Browser und Android); Admin: neue Version hochladen. */
export function AndroidAppCard() {
  const { user } = useAuth();
  const release = useAndroidRelease(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (Platform.OS === 'ios') return null; // iPhone/iPad: Web-App auf dem Home-Bildschirm
  const isAdmin = user?.role === 'admin';
  const own = Platform.OS === 'android' ? installedVersion() : null;

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadAndroidApp();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      {release === undefined ? <Muted>Wird geprüft …</Muted> : null}
      {release === null ? <Muted>Es ist noch keine Android-App hinterlegt.</Muted> : null}
      {release ? (
        <>
          <Muted testID="android-release">
            {`Aktuelle Version ${release.version} (${formatSize(release.size_bytes)}), ` +
              `bereitgestellt am ${formatDateTime(release.uploaded_at)}.`}
            {own ? ` Installiert: ${own}.` : ''}
          </Muted>
          {Platform.OS === 'web' ? (
            <Muted>
              Für Android-Handys: hier herunterladen, die Datei öffnen und „Installieren“ tippen. Beim ersten Mal
              fragt Android, ob der Browser Apps installieren darf.
            </Muted>
          ) : null}
          <Button label="Android-App herunterladen" variant="secondary" loading={busy} onPress={download} />
        </>
      ) : null}
      {isAdmin ? (
        <Button label="Neue Version hochladen" variant="secondary" onPress={() => router.push('/admin/android')} />
      ) : null}
      <ErrorBanner message={error} />
    </Card>
  );
}
