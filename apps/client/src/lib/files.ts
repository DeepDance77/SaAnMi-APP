import type { MessageAttachment } from '@saanmi/shared-types';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { apiBlob, getAccessToken, getApiBaseUrl } from './api';

/**
 * Geschützte Datei öffnen bzw. speichern (Anhänge, Dokumente, Fotos).
 * - Web: mit Anmeldung als Blob laden und herunterladen
 * - iOS/Android: mit Anmeldung in den Cache laden und über das Teilen-Menü öffnen
 */
export async function openProtectedFile(path: string, name: string, mime: string): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = await apiBlob(path);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const file = await File.downloadFileAsync(`${getApiBaseUrl()}/v1${path}`, new Directory(Paths.cache), {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    idempotent: true,
  });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: name });
  }
}

/** Ansehen: im Browser in neuem Tab (PDF-Vorschau des Browsers), nativ über das System. */
export async function viewProtectedFile(path: string, name: string, mime: string): Promise<void> {
  if (Platform.OS !== 'web') return openProtectedFile(path, name, mime);
  const win = window.open('', '_blank'); // vor dem await öffnen, sonst blockiert der Pop-up-Schutz
  const blob = await apiBlob(path);
  const url = URL.createObjectURL(blob);
  if (win) win.location.href = url;
  else window.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}

export function openAttachment(att: MessageAttachment): Promise<void> {
  return openProtectedFile(`/attachments/${att.id}`, att.original_name, att.mime_type);
}

/** Ausgewählte, noch nicht hochgeladene Datei (Web: File-Objekt, nativ: URI). */
export interface PendingFile {
  name: string;
  mime: string;
  uri?: string;
  file?: File | globalThis.File;
}

export function appendFile(form: FormData, field: string, p: PendingFile) {
  if (Platform.OS === 'web' && p.file) form.append(field, p.file as globalThis.File, p.name);
  else form.append(field, { uri: p.uri, name: p.name, type: p.mime } as unknown as Blob);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}
