import type { WishlistOut } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/auth/AuthContext';
import { Badge, Button, Card, EmptyState, ErrorBanner, ListItem, Loading, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { useRealtimeEvent } from '@/lib/realtime';

/** Wunschlisten: eigene, die der anderen und gemeinsame Familienwünsche. */
export default function WishlistsScreen() {
  const { user, can } = useAuth();
  const { byId } = useFamily();
  const [lists, setLists] = useState<WishlistOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<WishlistOut[]>('/wishlists')
      .then((l) => {
        setLists(l);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'wishlist', load);

  if (!lists) return error ? <ErrorBanner message={error} /> : <Loading />;
  const mine = lists.filter((l) => l.kind === 'personal' && l.owner_id === user?.id);
  const others = lists.filter((l) => l.kind === 'personal' && l.owner_id !== user?.id);
  const shared = lists.filter((l) => l.kind === 'shared');

  const item = (l: WishlistOut) => (
    <ListItem
      key={l.id}
      icon={l.kind === 'shared' ? 'home' : 'gift'}
      title={l.title}
      subtitle={[
        l.kind === 'personal' && l.owner_id !== user?.id ? `von ${byId[l.owner_id]?.first_name ?? '…'}` : null,
        `${l.open_count} ${l.open_count === 1 ? 'Wunsch' : 'Wünsche'} offen`,
      ]
        .filter(Boolean)
        .join(' · ')}
      right={l.visibility !== 'family' ? <Badge label={l.visibility === 'private' ? '🔒 Privat' : '🔒 Ausgewählte'} /> : null}
      onPress={() => router.push({ pathname: '/wishlists/[id]', params: { id: l.id } })}
    />
  );

  return (
    <Screen>
      <ErrorBanner message={error} />
      {can('wishlists', 'create') ? <Button label="Neue Wunschliste" onPress={() => router.push('/wishlists/edit')} /> : null}
      <SectionTitle>Meine Wunschlisten</SectionTitle>
      <Card>{mine.length ? mine.map(item) : <EmptyState icon="gift-outline" text="Noch keine eigene Wunschliste." />}</Card>
      <SectionTitle>Wünsche der Familie</SectionTitle>
      <Card>{others.length ? others.map(item) : <EmptyState icon="people-outline" text="Noch keine Wunschlisten der anderen." />}</Card>
      {shared.length ? (
        <>
          <SectionTitle>Gemeinsame Wünsche</SectionTitle>
          <Card>{shared.map(item)}</Card>
        </>
      ) : null}
    </Screen>
  );
}
