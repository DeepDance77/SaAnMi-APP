import type { WishItemOut, WishlistDetail } from '@saanmi/shared-types';
import { WISH_PRIORITY_LABELS } from '@saanmi/shared-types';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AuthImage } from '@/components/AuthImage';
import { Badge, Button, Card, EmptyState, ErrorBanner, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { useRealtimeEvent } from '@/lib/realtime';
import { formatPrice } from '@/meals/format';

/** Eine Wunschliste mit Wünschen; andere reservieren, die beschenkte Person sieht davon nichts. */
export default function WishlistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { byId } = useFamily();
  const [list, setList] = useState<WishlistDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<WishlistDetail>(`/wishlists/${id}`)
      .then((w) => {
        setList(w);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'wishlist' && e.wishlist_id === id, load);

  if (!list) return error ? <ErrorBanner message={error} /> : <Loading />;
  const own = list.owner_id === user?.id;
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const open = list.items.filter((i) => i.status === 'open');
  const done = list.items.filter((i) => i.status === 'done');

  const row = (i: WishItemOut) => {
    let reservation: string | null = null;
    if (i.reserved === true) {
      reservation = i.reserved_by_me ? 'Von dir reserviert' : `Reserviert von ${byId[i.reserved_by ?? '']?.first_name ?? 'jemandem'}`;
    }
    return (
      <View key={i.id} className="gap-2 border-b border-light-border py-3 dark:border-dark-border">
        <View className="flex-row gap-3">
          {i.has_image ? (
            <AuthImage path={`/wishlists/items/${i.id}/thumb`} label={`Bild: ${i.title}`} style={{ width: 64, height: 64, borderRadius: 8 }} />
          ) : null}
          <View className="flex-1 gap-1">
            <Text className={`text-base text-light-text dark:text-dark-text ${i.status === 'done' ? 'line-through' : ''}`}>{i.title}</Text>
            <View className="flex-row flex-wrap gap-2">
              {i.priority !== 2 ? <Badge label={WISH_PRIORITY_LABELS[i.priority]} tone={i.priority === 1 ? 'warning' : 'muted'} /> : null}
              {i.price_cents !== null ? <Badge label={formatPrice(i.price_cents)} /> : null}
              {reservation ? <Badge label={reservation} tone="primary" /> : null}
            </View>
            {i.description ? <Muted>{i.description}</Muted> : null}
          </View>
        </View>
        <View className="flex-row flex-wrap gap-2">
          {i.url ? <Button label="Link öffnen" variant="secondary" onPress={() => Linking.openURL(i.url as string)} /> : null}
          {i.reserved === false && i.status === 'open' ? (
            <Button label="Reservieren" variant="secondary" onPress={() => act(() => api(`/wishlists/items/${i.id}/reservation`, { method: 'PUT' }))} />
          ) : null}
          {i.reserved_by_me ? (
            <Button
              label="Reservierung aufheben"
              variant="secondary"
              onPress={() => act(() => api(`/wishlists/items/${i.id}/reservation`, { method: 'DELETE' }))}
            />
          ) : null}
          {i.can_edit ? (
            <>
              <Button
                label={i.status === 'open' ? 'Erfüllt' : 'Wieder offen'}
                variant="secondary"
                onPress={() => act(() => api(`/wishlists/items/${i.id}`, { method: 'PATCH', json: { status: i.status === 'open' ? 'done' : 'open' } }))}
              />
              <Button
                label="Bearbeiten"
                variant="secondary"
                onPress={() => router.push({ pathname: '/wishlists/item', params: { list: list.id, id: i.id } })}
              />
            </>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: list.title }} />
      <ErrorBanner message={error} />
      <Card>
        <Muted>
          {list.kind === 'shared'
            ? 'Gemeinsamer Familienwunsch'
            : own
              ? 'Deine Wünsche – Reservierungen bleiben für dich unsichtbar.'
              : `Wünsche von ${byId[list.owner_id]?.first_name ?? '…'} – reserviere, was du schenken möchtest.`}
        </Muted>
        {list.description ? <Text className="text-base text-light-text dark:text-dark-text">{list.description}</Text> : null}
        <View className="flex-row flex-wrap gap-2">
          {list.can_add ? (
            <Button label="Wunsch hinzufügen" onPress={() => router.push({ pathname: '/wishlists/item', params: { list: list.id } })} />
          ) : null}
          {list.can_edit ? (
            <Button label="Liste bearbeiten" variant="secondary" onPress={() => router.push({ pathname: '/wishlists/edit', params: { id: list.id } })} />
          ) : null}
        </View>
      </Card>
      <Card>{open.length ? open.map(row) : <EmptyState icon="gift-outline" text="Keine offenen Wünsche." />}</Card>
      {done.length ? (
        <>
          <SectionTitle>Erfüllt</SectionTitle>
          <Card>{done.map(row)}</Card>
        </>
      ) : null}
    </Screen>
  );
}
