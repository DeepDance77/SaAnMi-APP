import type { AlbumOut, PhotoOut } from '@saanmi/shared-types';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, EmptyState, ErrorBanner, Field, Loading, Muted, Screen, SuccessBanner } from '@/components/ui';
import { PhotoGrid } from '@/gallery/PhotoGrid';
import { api } from '@/lib/api';
import { appendFile } from '@/lib/files';
import type { PendingFile } from '@/lib/files';
import { useFamily } from '@/lib/family';
import { useRealtimeEvent } from '@/lib/realtime';

const MAX = 20;

/** Album: Fotos ansehen und hochladen (ohne Standortdaten). */
export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { can } = useAuth();
  const { byId } = useFamily();
  const [album, setAlbum] = useState<AlbumOut | null>(null);
  const [photos, setPhotos] = useState<PhotoOut[]>([]);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([api<AlbumOut>(`/gallery/albums/${id}`), api<PhotoOut[]>(`/gallery/albums/${id}/photos`)])
      .then(([a, p]) => {
        setAlbum(a);
        setPhotos(p);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'gallery' && e.album_id === id, load);

  if (!album) return error ? <ErrorBanner message={error} /> : <Loading />;

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
      allowsMultipleSelection: true,
      selectionLimit: MAX,
    });
    if (r.canceled) return;
    setDone(null);
    setPending(
      r.assets
        .map((a) => ({ name: a.fileName ?? 'foto.jpg', mime: a.mimeType ?? 'image/jpeg', uri: a.uri, file: a.file }))
        .slice(0, MAX),
    );
  };
  const upload = async () => {
    if (!pending.length) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      pending.forEach((p) => appendFile(form, 'photos', p));
      if (caption.trim()) form.append('caption', caption.trim());
      const added = await api<PhotoOut[]>(`/gallery/albums/${album.id}/photos`, { method: 'POST', form });
      setPending([]);
      setCaption('');
      setDone(`${added.length} ${added.length === 1 ? 'Foto' : 'Fotos'} hochgeladen.`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen wide>
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      <Card>
        <Text className="text-xl font-semibold text-light-text dark:text-dark-text">{album.title}</Text>
        {album.description ? <Muted>{album.description}</Muted> : null}
        <Muted>
          {[
            `${album.photo_count} ${album.photo_count === 1 ? 'Foto' : 'Fotos'}`,
            album.visibility === 'members'
              ? `🔒 nur ${album.member_ids.map((m) => byId[m]?.first_name).filter(Boolean).join(', ') || 'du'}`
              : 'für die ganze Familie',
          ].join(' · ')}
        </Muted>
        <View className="flex-row flex-wrap gap-2">
          {can('gallery', 'create') ? <Button label="Fotos auswählen" onPress={pick} /> : null}
          {album.trip_id ? (
            <Button label="Zum Urlaub" variant="secondary" onPress={() => router.push({ pathname: '/trips/[id]', params: { id: album.trip_id! } })} />
          ) : null}
          {album.can_edit ? (
            <Button label="Album bearbeiten" variant="secondary" onPress={() => router.push({ pathname: '/gallery/album-edit', params: { id: album.id } })} />
          ) : null}
        </View>
        {pending.length ? (
          <View className="gap-2" testID="upload-pending">
            <Muted>{`${pending.length} ${pending.length === 1 ? 'Foto' : 'Fotos'} ausgewählt. Standortdaten werden beim Hochladen entfernt.`}</Muted>
            <Field label="Beschreibung (optional, für alle ausgewählten)" value={caption} onChangeText={setCaption} />
            <View className="flex-row flex-wrap gap-2">
              <Button label="Hochladen" onPress={upload} loading={busy} />
              <Button label="Abbrechen" variant="secondary" onPress={() => setPending([])} />
            </View>
          </View>
        ) : null}
      </Card>
      {photos.length ? (
        <PhotoGrid photos={photos} onPress={(p) => router.push({ pathname: '/gallery/photo', params: { id: p.id } })} />
      ) : (
        <Card>
          <EmptyState icon="image-outline" text="Noch keine Fotos in diesem Album." />
        </Card>
      )}
    </Screen>
  );
}
