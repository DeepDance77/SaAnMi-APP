import type { ShoppingListSummary, Store } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, EmptyState, ErrorBanner, Field, Icon, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { useLatestRequest } from '@/lib/useLatest';
import { useThemeColors } from '@/theme/theme';

/** Übersicht der Einkaufslisten. */
export default function ShoppingScreen() {
  const { can } = useAuth();
  const { c } = useThemeColors();
  const [lists, setLists] = useState<ShoppingListSummary[] | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [name, setName] = useState('');
  const [storeId, setStoreId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useLatestRequest();

  const load = useCallback(() => {
    latest(api<ShoppingListSummary[]>('/shopping/lists'), setLists, (e) => setError(e.message));
    api<Store[]>('/shopping/stores').then(setStores).catch(() => {});
  }, [latest]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'shopping', load);

  if (!can('shopping', 'read')) {
    return (
      <Screen>
        <EmptyState icon="lock-closed-outline" text="Für den Einkaufsmanager fehlt dir die Berechtigung." />
      </Screen>
    );
  }

  const create = async () => {
    if (!name.trim()) return setError('Bitte einen Namen für die Liste eingeben.');
    try {
      const sl = await api<ShoppingListSummary>('/shopping/lists', { method: 'POST', json: { name, store_id: storeId } });
      setName('');
      setStoreId(null);
      router.push({ pathname: '/shopping/[id]', params: { id: sl.id } });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const storeName = (id: string | null) => stores.find((s) => s.id === id)?.name;
  const favorites = stores.filter((s) => s.favorite);

  return (
    <Screen>
      <ErrorBanner message={error} />
      {lists?.length === 0 ? <EmptyState icon="cart-outline" text="Noch keine Einkaufsliste – lege unten die erste an." /> : null}
      {lists?.map((l) => (
        <Pressable
          key={l.id}
          accessibilityRole="link"
          accessibilityLabel={l.name}
          onPress={() => router.push({ pathname: '/shopping/[id]', params: { id: l.id } })}
          className="flex-row items-center gap-3 rounded-lg border border-light-border bg-light-surface p-4 dark:border-dark-border dark:bg-dark-surface"
        >
          <Icon name="cart" size={24} color={c.primary} />
          <View className="flex-1">
            <Text className="text-base font-medium text-light-text dark:text-dark-text">{l.name}</Text>
            <Muted>
              {l.open_items} offen
              {l.checked_items ? ` · ${l.checked_items} erledigt` : ''}
              {storeName(l.store_id) ? ` · ${storeName(l.store_id)}` : ''}
            </Muted>
          </View>
          <Icon name="chevron-forward" size={18} color={c.textMuted} />
        </Pressable>
      ))}

      {can('shopping', 'create') ? (
        <Card title="Neue Liste">
          <Field label="Name der Liste" value={name} onChangeText={setName} placeholder="z. B. Wocheneinkauf" onSubmitEditing={create} />
          <Muted>Optional für ein bestimmtes Geschäft:</Muted>
          <View className="flex-row flex-wrap gap-2">
            {(favorites.length ? favorites : stores).map((s) => (
              <Chip key={s.id} label={s.name} selected={storeId === s.id} onPress={() => setStoreId(storeId === s.id ? null : s.id)} />
            ))}
          </View>
          <Button label="Liste anlegen" onPress={create} />
        </Card>
      ) : null}
      <Button label="Geschäfte verwalten" variant="secondary" onPress={() => router.push('/shopping/stores')} />
    </Screen>
  );
}
