import type { AlbumOut, TripOut } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';

/** Album anlegen oder bearbeiten (Titel, Sichtbarkeit, Urlaub). */
export default function AlbumEditScreen() {
  const params = useLocalSearchParams<{ id?: string; trip?: string; title?: string }>();
  const { user, can } = useAuth();
  const { members } = useFamily();
  const [title, setTitle] = useState(params.title ?? '');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'family' | 'members'>('family');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [tripId, setTripId] = useState<string | null>(params.trip ?? null);
  const [trips, setTrips] = useState<TripOut[]>([]);
  const [busy, setBusy] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (can('trips', 'read')) api<TripOut[]>('/trips').then(setTrips).catch(() => {});
    if (!params.id) return;
    api<AlbumOut>(`/gallery/albums/${params.id}`)
      .then((a) => {
        setTitle(a.title);
        setDescription(a.description ?? '');
        setVisibility(a.visibility);
        setMemberIds(a.member_ids);
        setTripId(a.trip_id);
      })
      .catch((e: Error) => setError(e.message));
  }, [params.id, can]);

  const save = async () => {
    if (!title.trim()) return setError('Bitte einen Titel eingeben.');
    setBusy(true);
    setError(null);
    const json = { title: title.trim(), description: description.trim() || null, visibility, member_ids: memberIds, trip_id: tripId };
    try {
      const a = params.id
        ? await api<AlbumOut>(`/gallery/albums/${params.id}`, { method: 'PATCH', json })
        : await api<AlbumOut>('/gallery/albums', { method: 'POST', json });
      router.replace({ pathname: '/gallery/[id]', params: { id: a.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/gallery/albums/${params.id}`, { method: 'DELETE' });
      router.replace('/gallery');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <Field label="Titel" value={title} onChangeText={setTitle} placeholder="z. B. Sommer 2027" />
        <Field label="Beschreibung" value={description} onChangeText={setDescription} multiline />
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
      <SectionTitle>Wer darf das Album sehen?</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="Ganze Familie" selected={visibility === 'family'} onPress={() => setVisibility('family')} />
          <Chip label="🔒 Nur ausgewählte" selected={visibility === 'members'} onPress={() => setVisibility('members')} />
        </View>
        {visibility === 'members' ? (
          <View className="flex-row flex-wrap gap-2">
            {members
              .filter((m) => m.is_active && m.id !== user?.id)
              .map((m) => (
                <Chip
                  key={m.id}
                  label={m.first_name}
                  selected={memberIds.includes(m.id)}
                  onPress={() => setMemberIds((l) => (l.includes(m.id) ? l.filter((x) => x !== m.id) : [...l, m.id]))}
                />
              ))}
          </View>
        ) : null}
        <Muted>Wer das Album sehen darf, bekommt eine Meldung bei neuen Fotos.</Muted>
      </Card>
      <Button label={params.id ? 'Speichern' : 'Album anlegen'} onPress={save} loading={busy} />
      {params.id && can('gallery', 'delete') ? (
        armedDelete ? (
          <View className="flex-row flex-wrap gap-2">
            <Button label="Album mit allen Fotos löschen" variant="danger" onPress={remove} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
          </View>
        ) : (
          <Button label="Album löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
        )
      ) : null}
    </Screen>
  );
}
