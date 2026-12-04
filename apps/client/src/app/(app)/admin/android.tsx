import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useState } from 'react';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, ErrorBanner, Muted, Screen, SectionTitle, SuccessBanner } from '@/components/ui';
import { api } from '@/lib/api';
import type { AndroidRelease } from '@/lib/appUpdate';
import { fetchAndroidRelease } from '@/lib/appUpdate';
import { appendFile, formatSize } from '@/lib/files';
import type { PendingFile } from '@/lib/files';
import { formatDateTime } from '@/lib/format';

/**
 * Administrator: neue Android-App (APK aus GitHub Actions) hochladen. Der Server prüft Paketname,
 * Version und Signaturschlüssel; danach sehen alle Android-Nutzer den Update-Hinweis.
 */
export default function AndroidUploadScreen() {
  const { user } = useAuth();
  const [current, setCurrent] = useState<AndroidRelease | null | undefined>(undefined);
  const [file, setFile] = useState<PendingFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    fetchAndroidRelease()
      .then(setCurrent)
      .catch((e: Error) => setError(e.message));
  }, []);

  if (user?.role !== 'admin') {
    return (
      <Screen>
        <ErrorBanner message="Nur Administratoren können eine App-Version hochladen." />
      </Screen>
    );
  }

  const pick = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: false });
    if (r.canceled) return;
    const a = r.assets[0];
    if (!a.name.toLowerCase().endsWith('.apk')) {
      setError('Bitte die .apk-Datei auswählen (bei GitHub steckt sie in der heruntergeladenen ZIP-Datei).');
      return;
    }
    setError(null);
    setDone(null);
    setFile({ name: a.name, mime: 'application/vnd.android.package-archive', uri: a.uri, file: a.file });
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      appendFile(form, 'file', file);
      const r = await api<AndroidRelease>('/app/android', { method: 'POST', form, timeoutMs: 10 * 60_000 });
      setCurrent(r);
      setFile(null);
      setDone(`Version ${r.version} ist jetzt für alle verfügbar.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <SectionTitle>Aktuell hinterlegt</SectionTitle>
      <Card>
        <Muted testID="android-current">
          {current === undefined
            ? 'Wird geprüft …'
            : current === null
              ? 'Noch keine Android-App hinterlegt.'
              : `Version ${current.version} (${formatSize(current.size_bytes)}), hochgeladen am ${formatDateTime(current.uploaded_at)}`}
        </Muted>
        {current ? <Muted>{`Signaturschlüssel (SHA-256): ${current.signer_sha256.slice(0, 16)}…`}</Muted> : null}
      </Card>

      <SectionTitle>Neue Version hochladen</SectionTitle>
      <Card>
        <Muted>
          {'1. GitHub → Actions → „Android-APK“ → Lauf öffnen → unter „Artifacts“ herunterladen.\n' +
            '2. Die ZIP-Datei entpacken.\n' +
            '3. Hier die .apk-Datei auswählen und hochladen.'}
        </Muted>
        <Muted>
          Der Server nimmt nur die SaAnMi APP an, die mit eurem eigenen Schlüssel signiert und nicht älter als die
          hinterlegte Version ist.
        </Muted>
        <Button label={file ? `Ausgewählt: ${file.name}` : 'APK-Datei auswählen'} variant="secondary" onPress={pick} />
        <Button label="Hochladen" loading={busy} disabled={!file} onPress={upload} />
        <SuccessBanner message={done} />
        <ErrorBanner message={error} />
      </Card>
    </Screen>
  );
}
