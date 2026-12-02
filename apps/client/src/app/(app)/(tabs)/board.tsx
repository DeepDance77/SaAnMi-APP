import type { BoardPostOut } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/auth/AuthContext';
import { PostCard } from '@/board/PostCard';
import { Button, EmptyState, ErrorBanner, Loading, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';

/** Familien-Pinnwand: kurze Infos, wichtige Hinweise und Ankündigungen – angeheftete oben. */
export default function BoardScreen() {
  const { can } = useAuth();
  const [posts, setPosts] = useState<BoardPostOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<BoardPostOut[]>('/board')
      .then((p) => {
        setPosts(p);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'board', load);

  if (!posts) return error ? <ErrorBanner message={error} /> : <Loading />;
  return (
    <Screen>
      <ErrorBanner message={error} />
      {can('board', 'create') ? <Button label="Neuer Beitrag" onPress={() => router.push('/board/new')} /> : null}
      {posts.length ? posts.map((p) => <PostCard key={p.id} post={p} />) : <EmptyState icon="clipboard-outline" text="Noch nichts an der Pinnwand." />}
    </Screen>
  );
}
