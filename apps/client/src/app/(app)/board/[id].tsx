import type { BoardPostDetail } from '@saanmi/shared-types';
import { BOARD_KIND_LABELS } from '@saanmi/shared-types';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { AuthImage } from '@/components/AuthImage';
import { Badge, Button, Card, ErrorBanner, Field, IconButton, Loading, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { formatDateTime } from '@/lib/format';
import { useRealtimeEvent } from '@/lib/realtime';

/** Ein Beitrag mit Kommentaren; Anheften (Verwaltung), Bearbeiten/Löschen (Autor oder Verwaltung). */
export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { byId } = useFamily();
  const [post, setPost] = useState<BoardPostDetail | null>(null);
  const [comment, setComment] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [armedDelete, setArmedDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<BoardPostDetail>(`/board/${id}`)
      .then((p) => {
        setPost(p);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'board' && e.post_id === id, load);

  if (!post) return error ? <ErrorBanner message={error} /> : <Loading />;
  const name = (uid: string | null) => (uid ? byId[uid]?.first_name : undefined) ?? 'Ehemaliges Mitglied';

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (!comment.trim()) return;
    if (await run(() => api(`/board/${post.id}/comments`, { method: 'POST', json: { body: comment.trim() } }))) setComment('');
  };
  const saveEdit = async () => {
    if (!editing?.trim()) return setError('Bitte einen Text eingeben.');
    if (await run(() => api(`/board/${post.id}`, { method: 'PATCH', json: { body: editing.trim() } }))) setEditing(null);
  };
  const remove = async () => {
    try {
      await api(`/board/${post.id}`, { method: 'DELETE' });
      router.replace('/board');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="flex-1 text-sm text-light-textMuted dark:text-dark-textMuted">
            {name(post.author_id)} · {formatDateTime(post.created_at)}
          </Text>
          {post.pinned ? <Badge label="📌 Angeheftet" tone="primary" /> : null}
          {post.kind !== 'info' ? <Badge label={BOARD_KIND_LABELS[post.kind]} tone={post.kind === 'important' ? 'warning' : 'muted'} /> : null}
        </View>
        {post.title ? <Text className="text-xl font-semibold text-light-text dark:text-dark-text">{post.title}</Text> : null}
        {editing !== null ? (
          <>
            <Field label="Text bearbeiten" value={editing} onChangeText={setEditing} multiline style={{ minHeight: 100 }} />
            <View className="flex-row flex-wrap gap-2">
              <Button label="Speichern" onPress={saveEdit} loading={busy} />
              <Button label="Abbrechen" variant="secondary" onPress={() => setEditing(null)} />
            </View>
          </>
        ) : (
          <Text className="text-base leading-6 text-light-text dark:text-dark-text">{post.body}</Text>
        )}
        {post.has_image ? (
          <AuthImage path={`/board/${post.id}/image`} label="Bild zum Beitrag" resizeMode="contain" style={{ width: '100%', height: 320 }} />
        ) : null}
        {post.expires_at ? <Muted>{post.expired ? 'Abgelaufen' : `Sichtbar bis ${formatDateTime(post.expires_at)}`}</Muted> : null}
        <View className="flex-row flex-wrap gap-2">
          {post.can_pin ? (
            <Button
              label={post.pinned ? 'Nicht mehr anheften' : 'Oben anheften'}
              variant="secondary"
              onPress={() => run(() => api(`/board/${post.id}`, { method: 'PATCH', json: { pinned: !post.pinned } }))}
            />
          ) : null}
          {post.can_edit && editing === null ? <Button label="Bearbeiten" variant="secondary" onPress={() => setEditing(post.body)} /> : null}
          {post.can_edit ? (
            armedDelete ? (
              <>
                <Button label="Wirklich löschen" variant="danger" onPress={remove} />
                <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
              </>
            ) : (
              <Button label="Löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
            )
          ) : null}
        </View>
      </Card>
      <Card title={`Kommentare (${post.comments.length})`}>
        {post.comments.map((c) => (
          <View key={c.id} className="flex-row items-start gap-2">
            <View className="flex-1">
              <Text className="text-sm font-medium text-light-text dark:text-dark-text">
                {name(c.user_id)} <Text className="font-normal text-light-textMuted dark:text-dark-textMuted">· {formatDateTime(c.created_at)}</Text>
              </Text>
              <Text className="text-base text-light-text dark:text-dark-text">{c.body}</Text>
            </View>
            {c.can_delete ? (
              <IconButton icon="trash-outline" label="Kommentar löschen" onPress={() => run(() => api(`/board/comments/${c.id}`, { method: 'DELETE' }))} />
            ) : null}
          </View>
        ))}
        <Field label="Kommentar schreiben" value={comment} onChangeText={setComment} multiline />
        <Button label="Kommentieren" onPress={send} loading={busy} disabled={!comment.trim()} />
      </Card>
    </Screen>
  );
}
