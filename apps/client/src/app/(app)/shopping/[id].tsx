import type { ShoppingListDetail, Store } from '@saanmi/shared-types';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Select } from '@/components/Select';
import { Button, Card, EmptyState, ErrorBanner, Field, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtime, useRealtimeEvent } from '@/lib/realtime';
import { useLatestRequest } from '@/lib/useLatest';
import { groupByStore, storeOptions } from '@/shopping/group';
import { ItemRow } from '@/shopping/ItemRow';

export default function ShoppingListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { can } = useAuth();
  const { connected } = useRealtime();
  const [list, setList] = useState<ShoppingListDetail | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [category, setCategory] = useState('');
  const [storeId, setStoreId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useLatestRequest();

  const load = useCallback(() => {
    latest(
      api<ShoppingListDetail>(`/shopping/lists/${id}`),
      (l) => {
        setList(l);
        setError(null);
      },
      (e) => setError(e.message),
    );
    api<Store[]>('/shopping/stores')
      .then(setStores)
      .catch(() => {});
  }, [id, latest]);
  useFocusEffect(load);
  // Echtzeit: Änderungen anderer Familienmitglieder sofort übernehmen
  useRealtimeEvent((e) => e.type === 'shopping' && e.list_id === id, load);

  const open = useMemo(() => (list?.items ?? []).filter((i) => !i.checked), [list]);
  const done = useMemo(() => (list?.items ?? []).filter((i) => i.checked), [list]);

  if (!list)
    return error ? (
      <Screen>
        <ErrorBanner message={error} />
      </Screen>
    ) : (
      <Loading />
    );

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const add = () => {
    if (!name.trim()) return setError('Bitte einen Artikel eingeben.');
    return act(async () => {
      await api(`/shopping/lists/${id}/items`, {
        method: 'POST',
        json: { name, quantity: qty || null, category: category || null, store_id: storeId ?? list.store_id },
      });
      setName('');
      setQty('');
    });
  };

  const groups = groupByStore(open, stores);
  const fixedStore = stores.find((s) => s.id === list.store_id);

  return (
    <Screen>
      <Stack.Screen options={{ title: list.name }} />
      <ErrorBanner message={error} />
      <Muted testID="realtime-status">
        {connected ? '● Live – Änderungen erscheinen sofort' : '○ Offline – Liste wird beim Öffnen aktualisiert'}
      </Muted>

      {can('shopping', 'create') ? (
        <Card>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Field
                label="Artikel"
                value={name}
                onChangeText={setName}
                placeholder="z. B. Milch"
                onSubmitEditing={add}
                returnKeyType="done"
              />
            </View>
            <View className="w-24">
              <Field label="Menge" value={qty} onChangeText={setQty} placeholder="2 l" />
            </View>
          </View>
          <Field label="Kategorie (optional)" value={category} onChangeText={setCategory} placeholder="z. B. Obst, Kühlregal" />
          {!fixedStore ? (
            <Select label="Geschäft" value={storeId} options={storeOptions(stores)} onChange={setStoreId} />
          ) : (
            <Muted>Alle Artikel dieser Liste: {fixedStore.name}</Muted>
          )}
          <Button label="Hinzufügen" onPress={add} />
        </Card>
      ) : null}

      {open.length === 0 ? <EmptyState icon="cart-outline" text="Alles erledigt – nichts mehr offen." /> : null}
      {groups.map((g) => (
        <View key={g.title} className="gap-1">
          <SectionTitle>{g.title}</SectionTitle>
          <Card>
            {g.items.map((i) => (
              <ItemRow
                key={i.id}
                item={i}
                canUpdate={can('shopping', 'update')}
                canDelete={can('shopping', 'delete')}
                onToggle={() => act(() => api(`/shopping/items/${i.id}`, { method: 'PATCH', json: { checked: true } }))}
                onDelete={() => act(() => api(`/shopping/items/${i.id}`, { method: 'DELETE' }))}
              />
            ))}
          </Card>
        </View>
      ))}

      {done.length ? (
        <View className="gap-1">
          <SectionTitle>Erledigt ({done.length})</SectionTitle>
          <Card>
            {done.map((i) => (
              <ItemRow
                key={i.id}
                item={i}
                canUpdate={can('shopping', 'update')}
                canDelete={can('shopping', 'delete')}
                onToggle={() => act(() => api(`/shopping/items/${i.id}`, { method: 'PATCH', json: { checked: false } }))}
                onDelete={() => act(() => api(`/shopping/items/${i.id}`, { method: 'DELETE' }))}
              />
            ))}
            {can('shopping', 'delete') ? (
              <Button
                label="Erledigte entfernen"
                variant="secondary"
                onPress={() => act(() => api(`/shopping/lists/${id}/clear-checked`, { method: 'POST' }))}
              />
            ) : null}
          </Card>
        </View>
      ) : null}

      {can('shopping', 'delete') ? (
        <Button
          label="Liste löschen"
          variant="danger"
          onPress={() =>
            act(async () => {
              await api(`/shopping/lists/${id}`, { method: 'DELETE' });
              router.back();
            })
          }
        />
      ) : null}
    </Screen>
  );
}
