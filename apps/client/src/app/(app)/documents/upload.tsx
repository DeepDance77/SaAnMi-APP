import { DOCUMENT_CATEGORY_LABELS } from '@saanmi/shared-types';
import type { DocumentCategory, DocumentOut, TripOut } from '@saanmi/shared-types';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { appendFile } from '@/lib/files';
import type { PendingFile } from '@/lib/files';
import { useFamily } from '@/lib/family';

const CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[];

/** Dokument hochladen: PDF oder Foto (Bilder ohne Standortdaten). Standard: privat. */
export default function UploadDocumentScreen() {
  const { trip: tripParam } = useLocalSearchParams<{ trip?: string }>();
  const { user, can } = useAuth();
  const { members } = useFamily();
  const [file, setFile] = useState<PendingFile | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>(tripParam ? 'travel' : 'other');
  const [visibility, setVisibility] = useState<'private' | 'family'>('private');
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [shareIds, setShareIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [tripId, setTripId] = useState<string | null>(tripParam ?? null);
  const [trips, setTrips] = useState<TripOut[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!can('trips', 'read')) return;
    api<TripOut[]>('/trips')
      .then(setTrips)
      .catch(() => {});
  }, [can]);

  const chosen = (f: PendingFile) => {
    setFile(f);
    if (!title.trim()) setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 200));
  };
  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], multiple: false });
    if (r.canceled) return;
    const a = r.assets[0];
    chosen({ name: a.name, mime: a.mimeType ?? 'application/octet-stream', uri: a.uri, file: a.file });
  };
  const pickPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled) return;
    const a = r.assets[0];
    chosen({ name: a.fileName ?? 'foto.jpg', mime: a.mimeType ?? 'image/jpeg', uri: a.uri, file: a.file });
  };
  const toggle = (list: string[], set: (l: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const upload = async () => {
    if (!file) return setError('Bitte zuerst eine Datei auswählen.');
    if (!title.trim()) return setError('Bitte einen Titel eingeben.');
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      appendFile(form, 'file', file);
      form.append('title', title.trim());
      form.append('category', category);
      form.append('visibility', visibility);
      if (note.trim()) form.append('note', note.trim());
      if (tripId) form.append('trip_id', tripId);
      personIds.forEach((p) => form.append('person_ids', p));
      if (visibility === 'private') shareIds.forEach((p) => form.append('share_ids', p));
      const d = await api<DocumentOut>('/documents', { method: 'POST', form });
      router.replace({ pathname: '/documents/[id]', params: { id: d.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const others = members.filter((m) => m.is_active && m.id !== user?.id);

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <View className="flex-row flex-wrap gap-2">
          <Button label="PDF oder Bild wählen" variant="secondary" onPress={pickFile} />
          <Button label="Foto aus Mediathek" variant="secondary" onPress={pickPhoto} />
        </View>
        <Muted testID="chosen-file">{file ? `Ausgewählt: ${file.name}` : 'Erlaubt: PDF, JPEG, PNG, WebP. Fotos werden ohne Standortdaten gespeichert.'}</Muted>
        <Field label="Titel" value={title} onChangeText={setTitle} placeholder="z. B. Reisepass Mia" />
        <SectionTitle>Kategorie</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <Chip key={c} label={DOCUMENT_CATEGORY_LABELS[c]} selected={category === c} onPress={() => setCategory(c)} />
          ))}
        </View>
        <SectionTitle>Gehört zu (optional)</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {members.filter((m) => m.is_active).map((m) => (
            <Chip key={m.id} label={m.first_name} selected={personIds.includes(m.id)} onPress={() => toggle(personIds, setPersonIds, m.id)} />
          ))}
        </View>
        <Field label="Notiz" value={note} onChangeText={setNote} multiline />
        {trips.length ? (
          <>
            <SectionTitle>Urlaub (optional)</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              <Chip label="Keiner" selected={tripId === null} onPress={() => setTripId(null)} />
              {trips.map((t) => (
                <Chip key={t.id} label={t.title} selected={tripId === t.id} onPress={() => setTripId(t.id)} />
              ))}
            </View>
          </>
        ) : null}
      </Card>

      <SectionTitle>Wer darf es sehen?</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="🔒 Nur ich (privat)" selected={visibility === 'private'} onPress={() => setVisibility('private')} />
          <Chip label="Ganze Familie" selected={visibility === 'family'} onPress={() => setVisibility('family')} />
        </View>
        {visibility === 'private' ? (
          <>
            <Muted>Zusätzlich freigeben für:</Muted>
            <View className="flex-row flex-wrap gap-2">
              {others.map((m) => (
                <Chip key={m.id} label={m.first_name} selected={shareIds.includes(m.id)} onPress={() => toggle(shareIds, setShareIds, m.id)} />
              ))}
            </View>
          </>
        ) : (
          <Muted>Alle mit Zugriff auf Dokumente sehen es und werden benachrichtigt.</Muted>
        )}
      </Card>

      <Button label="Hochladen" onPress={upload} loading={busy} disabled={!file} />
    </Screen>
  );
}
