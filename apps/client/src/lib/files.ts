import type { MessageAttachment } from '@saanmi/shared-types';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { apiBlob, getAccessToken, getApiBaseUrl } from './api';

/**
 * Geschützten Anhang öffnen bzw. speichern.
 * - Web: mit Anmeldung als Blob laden und im Browser öffnen/herunterladen
 * - iOS/Android: mit Anmeldung in den Cache laden und über das Teilen-Menü öffnen
 */
export async function openAttachment(att: MessageAttachment): Promise<void> {
  const path = `/attachments/${att.id}`;
  if (Platform.OS === 'web') {
    const blob = await apiBlob(path);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.original_name;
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
    await Sharing.shareAsync(file.uri, { mimeType: att.mime_type, dialogTitle: att.original_name });
  }
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}
