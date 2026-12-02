import type { AlbumOut, PhotoOut } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AuthImage } from '@/components/AuthImage';
import { Button, Card, EmptyState, ErrorBanner, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { PhotoGrid } from '@/gallery/PhotoGrid';
import { api } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';

/** Familiengalerie: Alben und eigene Favoriten. */
export default function GalleryScreen() {
  const { can } = useAuth();
  const { width } = useWindowDimensions();
  const [albums, setAlbums] = useState<AlbumOut[] | null>(null);
  const [favorites, setFavorites] = useState<PhotoOut[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([api<AlbumOut[]>('/gallery/albums'), api<PhotoOut[]>('/gallery/favorites')])
      .then(([a, f]) => {
        setAlbums(a);
        setFavorites(f);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'gallery', load);

  if (!albums) return error ? <ErrorBanner message={error} /> : <Loading />;
  const cols = width < 600 ? 2 : width < 1000 ? 3 : 4;
  const tile = Math.floor((Math.min(width, 1100) - 32 - 12 * (cols - 1)) / cols);

  return (
    <Screen>
      <ErrorBanner message={error} />
      {can('gallery', 'create') ? <Button label="Neues Album" onPress={() => router.push('/gallery/album-edit')} /> : null}
      {albums.length === 0 ? (
        <Card>
          <EmptyState icon="images-outline" text="Noch keine Alben." />
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {albums.map((a) => (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            accessibilityLabel={`Album ${a.title}, ${a.photo_count} Fotos`}
            onPress={() => router.push({ pathname: '/gallery/[id]', params: { id: a.id } })}
            style={{ width: tile }}
            className="overflow-hidden rounded-lg border border-light-border bg-light-surface dark:border-dark-border dark:bg-dark-surface"
          >
            {a.cover_photo_id ? (
              <AuthImage path={`/gallery/photos/${a.cover_photo_id}/thumb`} label="" style={{ width: tile, height: Math.round(tile * 0.75) }} />
            ) : (
              <View style={{ width: tile, height: Math.round(tile * 0.75) }} className="items-center justify-center bg-light-surfaceMuted dark:bg-dark-surfaceMuted">
                <Text style={{ fontSize: 32 }}>🖼️</Text>
              </View>
            )}
            <View className="gap-0.5 p-2">
              <Text numberOfLines={1} className="text-base font-medium text-light-text dark:text-dark-text">
                {a.title}
              </Text>
              <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
                {`${a.photo_count} ${a.photo_count === 1 ? 'Foto' : 'Fotos'}${a.visibility === 'members' ? ' · 🔒 ausgewählte' : ''}`}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>

      <SectionTitle>Meine Favoriten</SectionTitle>
      {favorites.length ? (
        <PhotoGrid photos={favorites} onPress={(p) => router.push({ pathname: '/gallery/photo', params: { id: p.id } })} />
      ) : (
        <Muted>Markiere Fotos mit ⭐, dann erscheinen sie hier.</Muted>
      )}
    </Screen>
  );
}
