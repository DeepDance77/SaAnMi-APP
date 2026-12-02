import type { PhotoDetail } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AuthImage } from '@/components/AuthImage';
import { Avatar } from '@/components/Avatar';
import { Button, Card, Chip, ErrorBanner, Field, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { openProtectedFile } from '@/lib/files';
import { useFamily } from '@/lib/family';

/** Foto: groß ansehen, Favorit, Personen, Kommentare, Herunterladen, Löschen. */
export default function PhotoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, can } = useAuth();
  const { byId, members } = useFamily();
  const { width, height } = useWindowDimensions();
  const [photo, setPhoto] = useState<PhotoDetail | null>(null);
  const [comment, setComment] = useState('');
  const [caption, setCaption] = useState('');
  const [editing, setEditing] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<PhotoDetail>(`/gallery/photos/${id}`)
      .then((p) => {
        setPhoto(p);
        setCaption(p.caption ?? '');
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);

  if (!photo) return error ? <ErrorBanner message={error} /> : <Loading />;
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const w = Math.min(width, 1100) - 32;
  const h = Math.min(Math.round((w * photo.height) / Math.max(photo.width, 1)), Math.round(height * 0.7));
  const uploader = photo.uploaded_by ? byId[photo.uploaded_by]?.first_name : null;

  return (
    <Screen wide>
      <ErrorBanner message={error} />
      <AuthImage path={`/gallery/photos/${photo.id}/file`} label={photo.caption ?? 'Foto'} style={{ width: w, height: h, borderRadius: 8 }} resizeMode="contain" />
      <Card>
        {photo.caption ? <Text className="text-base text-light-text dark:text-dark-text">{photo.caption}</Text> : null}
        <Muted>
          {[
            photo.taken_at ? `Aufgenommen ${formatDateTime(photo.taken_at)}` : null,
            uploader ? `hochgeladen von ${uploader}` : null,
            `${photo.width} × ${photo.height}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Muted>
        {photo.person_ids.length ? (
          <View className="flex-row flex-wrap items-center gap-2">
            <Muted>Auf dem Foto:</Muted>
            {photo.person_ids.map((pid) => (byId[pid] ? <Avatar key={pid} user={byId[pid]} size={28} /> : null))}
            <Muted>{photo.person_ids.map((pid) => byId[pid]?.first_name).filter(Boolean).join(', ')}</Muted>
          </View>
        ) : null}
        <View className="flex-row flex-wrap gap-2">
          <Button
            label={photo.favorite ? '⭐ Favorit' : '☆ Als Favorit merken'}
            variant="secondary"
            onPress={() => void run(() => api(`/gallery/photos/${photo.id}/favorite?favorite=${!photo.favorite}`, { method: 'PUT' }))}
          />
          <Button
            label="Herunterladen"
            variant="secondary"
            onPress={() => void openProtectedFile(`/gallery/photos/${photo.id}/file?download=true`, 'SaAnMi-Foto.webp', 'image/webp').catch((e: Error) => setError(e.message))}
          />
          {photo.can_edit ? <Button label="Bearbeiten" variant="secondary" onPress={() => setEditing((v) => !v)} /> : null}
        </View>
        {editing ? (
          <View className="gap-2">
            <Field label="Beschreibung" value={caption} onChangeText={setCaption} />
            <Button label="Beschreibung speichern" variant="secondary" onPress={() => void run(() => api(`/gallery/photos/${photo.id}`, { method: 'PATCH', json: { caption } }))} />
            <SectionTitle>Wer ist auf dem Foto?</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {members.filter((m) => m.is_active).map((m) => {
                const on = photo.person_ids.includes(m.id);
                return (
                  <Chip
                    key={m.id}
                    label={m.first_name}
                    selected={on}
                    onPress={() =>
                      void run(() =>
                        api(`/gallery/photos/${photo.id}`, {
                          method: 'PATCH',
                          json: { person_ids: on ? photo.person_ids.filter((x) => x !== m.id) : [...photo.person_ids, m.id] },
                        }),
                      )
                    }
                  />
                );
              })}
            </View>
          </View>
        ) : null}
        {(photo.uploaded_by === user?.id && can('gallery', 'delete')) || can('gallery', 'manage') ? (
          armedDelete ? (
            <View className="flex-row flex-wrap gap-2">
              <Button
                label="Foto endgültig löschen"
                variant="danger"
                onPress={() =>
                  void api(`/gallery/photos/${photo.id}`, { method: 'DELETE' })
                    .then(() => router.back())
                    .catch((e: Error) => setError(e.message))
                }
              />
              <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
            </View>
          ) : (
            <Button label="Foto löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
          )
        ) : null}
      </Card>

      <SectionTitle>{`Kommentare (${photo.comments.length})`}</SectionTitle>
      <Card>
        {photo.comments.map((c) => {
          const author = c.user_id ? byId[c.user_id] : null;
          return (
            <View key={c.id} className="flex-row items-start gap-2 py-1">
              {author ? <Avatar user={author} size={28} /> : null}
              <View className="flex-1">
                <Text className="text-sm font-medium text-light-text dark:text-dark-text">{author?.first_name ?? 'Ehemaliges Mitglied'}</Text>
                <Text className="text-base text-light-text dark:text-dark-text">{c.body}</Text>
                <Muted>{formatDateTime(c.created_at)}</Muted>
              </View>
              {c.user_id === user?.id || can('gallery', 'manage') ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Kommentar löschen"
                  hitSlop={8}
                  onPress={() => void run(() => api(`/gallery/comments/${c.id}`, { method: 'DELETE' }))}
                >
                  <Text className="text-light-textMuted dark:text-dark-textMuted">✕</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
        {photo.comments.length === 0 ? <Muted>Noch keine Kommentare.</Muted> : null}
        {can('gallery', 'create') ? (
          <View className="gap-2">
            <Field label="Kommentar" value={comment} onChangeText={setComment} placeholder="Schreib etwas …" />
            <Button
              label="Kommentieren"
              variant="secondary"
              disabled={!comment.trim()}
              onPress={() =>
                void run(async () => {
                  await api(`/gallery/photos/${photo.id}/comments`, { method: 'POST', json: { body: comment.trim() } });
                  setComment('');
                })
              }
            />
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}
