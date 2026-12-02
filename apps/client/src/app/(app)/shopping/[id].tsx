import type { ShoppingItem, ShoppingListDetail, Store } from '@saanmi/shared-types';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { Button, Card, Chip, EmptyState, ErrorBanner, Field, Icon, IconButton, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { formatDateTime } from '@/lib/format';
import { useRealtime, useRealtimeEvent } from '@/lib/realtime';
import { useLatestRequest } from '@/lib/useLatest';
import { groupByStore } from '@/shopping/group';
import { useThemeColors } from '@/theme/theme';

function ItemRow({ item, onToggle, onDelete, canUpdate, canDelete }: {
  item: ShoppingItem;
  onToggle: () => void;
  onDelete: () => void;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const { c } = useThemeColors();
  const { byId } = useFamily();
  return (
    <View className="min-h-12 flex-row items-center gap-3">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.checked, disabled: !canUpdate }}
        accessibilityLabel={item.name}
        disabled={!canUpdate}
        onPress={onToggle}
        hitSlop={8}
      >
        <Icon name={item.checked ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={item.checked ? c.success : c.textMuted} />
      </Pressable>
      <View className="flex-1">
        <Text className={`text-base ${item.checked ? 'text-light-textMuted line-through dark:text-dark-textMuted' : 'text-light-text dark:text-dark-text'}`}>
          {item.quantity ? `${item.quantity} ` : ''}
          {item.name}
        </Text>
        {item.note || item.category ? (
          <Muted>{[item.category, item.note].filter(Boolean).join(' · ')}</Muted>
        ) : null}
        {item.checked && item.checked_at ? (
          <Muted>
            Erledigt {formatDateTime(item.checked_at)}
            {item.checked_by && byId[item.checked_by] ? ` von ${byId[item.checked_by].first_name}` : ''}
          </Muted>
        ) : null}
      </View>
      {item.checked_by && byId[item.checked_by] && item.checked ? <Avatar user={byId[item.checked_by]} size={22} /> : null}
      {canDelete ? <IconButton icon="trash-outline" label={`${item.name} löschen`} onPress={onDelete} /> : null}
    </View>
  );
}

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
    api<Store[]>('/shopping/stores').then(setStores).catch(() => {});
  }, [id, latest]);
  useFocusEffect(load);
  // Echtzeit: Änderungen anderer Familienmitglieder sofort übernehmen
  useRealtimeEvent((e) => e.type === 'shopping' && e.list_id === id, load);

  const open = useMemo(() => (list?.items ?? []).filter((i) => !i.checked), [list]);
  const done = useMemo(() => (list?.items ?? []).filter((i) => i.checked), [list]);

  if (!list) return error ? <Screen><ErrorBanner message={error} /></Screen> : <Loading />;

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
      <Muted testID="realtime-status">{connected ? '● Live – Änderungen erscheinen sofort' : '○ Offline – Liste wird beim Öffnen aktualisiert'}</Muted>

      {can('shopping', 'create') ? (
        <Card>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Field label="Artikel" value={name} onChangeText={setName} placeholder="z. B. Milch" onSubmitEditing={add} returnKeyType="done" />
            </View>
            <View className="w-24">
              <Field label="Menge" value={qty} onChangeText={setQty} placeholder="2 l" />
            </View>
          </View>
          <Field label="Kategorie (optional)" value={category} onChangeText={setCategory} placeholder="z. B. Obst, Kühlregal" />
          {!fixedStore ? (
            <View className="flex-row flex-wrap gap-2">
              {stores.map((s) => (
                <Chip key={s.id} label={`${s.favorite ? '★ ' : ''}${s.name}`} selected={storeId === s.id} onPress={() => setStoreId(storeId === s.id ? null : s.id)} />
              ))}
            </View>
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
              <Button label="Erledigte entfernen" variant="secondary" onPress={() => act(() => api(`/shopping/lists/${id}/clear-checked`, { method: 'POST' }))} />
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
