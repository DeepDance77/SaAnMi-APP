import type { BoardKind } from '@saanmi/shared-types';
import { BOARD_KIND_LABELS } from '@saanmi/shared-types';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen, SectionTitle, ToggleRow } from '@/components/ui';
import { api } from '@/lib/api';
import { berlinIso, parseGermanDate, parseTime } from '@/lib/berlin';
import type { PendingFile } from '@/lib/files';
import { appendFile } from '@/lib/files';

/** Neuer Pinnwand-Beitrag (Info, Wichtig oder Ankündigung mit Ablaufdatum). */
export default function NewPostScreen() {
  const { can } = useAuth();
  const [kind, setKind] = useState<BoardKind>('info');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pinned, setPinned] = useState(false);
  const [expiresDate, setExpiresDate] = useState('');
  const [expiresTime, setExpiresTime] = useState('');
  const [image, setImage] = useState<PendingFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled) return;
    const a = r.assets[0];
    setImage({ name: a.fileName ?? 'bild.jpg', mime: a.mimeType ?? 'image/jpeg', uri: a.uri, file: a.file });
  };

  const save = async () => {
    if (!body.trim()) return setError('Bitte einen Text eingeben.');
    let expires: string | null = null;
    if (expiresDate.trim()) {
      const d = parseGermanDate(expiresDate);
      const t = expiresTime.trim() ? parseTime(expiresTime) : { hour: 23, minute: 59 };
      if (!d || !t) return setError('Ablauf bitte als TT.MM.JJJJ und optional HH:MM eingeben.');
      expires = berlinIso(d.year, d.month, d.day, t.hour, t.minute);
      if (new Date(expires).getTime() <= Date.now()) return setError('Der Ablauf muss in der Zukunft liegen.');
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('kind', kind);
      form.append('body', body.trim());
      if (title.trim()) form.append('title', title.trim());
      if (pinned) form.append('pinned', 'true');
      if (expires) form.append('expires_at', expires);
      if (image) appendFile(form, 'image', image);
      await api('/board', { method: 'POST', form });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <SectionTitle>Art</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {(Object.keys(BOARD_KIND_LABELS) as BoardKind[]).map((k) => (
            <Chip key={k} label={BOARD_KIND_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} />
          ))}
        </View>
        <Field label="Überschrift (optional)" value={title} onChangeText={setTitle} />
        <Field label="Text" value={body} onChangeText={setBody} multiline style={{ minHeight: 100 }} placeholder="Was soll die Familie wissen?" />
        {kind === 'important' ? <Muted>Wichtige Beiträge werden allen mit „Wichtig:“ gemeldet.</Muted> : null}
      </Card>
      <Card title="Automatisch ausblenden (optional)">
        <View className="flex-row gap-3">
          <View className="flex-1">
            <Field label="Bis Datum" value={expiresDate} onChangeText={setExpiresDate} placeholder="TT.MM.JJJJ" />
          </View>
          <View className="flex-1">
            <Field label="Uhrzeit" value={expiresTime} onChangeText={setExpiresTime} placeholder="23:59" />
          </View>
        </View>
        {can('board', 'manage') ? <ToggleRow label="Oben anheften" value={pinned} onChange={setPinned} /> : null}
      </Card>
      <Card>
        {image ? <Muted>Bild ausgewählt: {image.name}</Muted> : null}
        <Button label={image ? 'Anderes Bild wählen' : 'Bild hinzufügen (optional)'} variant="secondary" onPress={pick} />
        <Muted>Standort und andere Metadaten werden beim Hochladen entfernt.</Muted>
      </Card>
      <Button label="An die Pinnwand" onPress={save} loading={busy} />
    </Screen>
  );
}
