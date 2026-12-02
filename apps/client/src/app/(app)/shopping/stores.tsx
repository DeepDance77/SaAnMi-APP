import type { Store } from '@saanmi/shared-types';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, ErrorBanner, Field, IconButton, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';

/** Geschäfte frei konfigurieren: anlegen, umbenennen, sortieren, löschen, Favoriten. */
export default function StoresScreen() {
  const { can } = useAuth();
  const [stores, setStores] = useState<Store[]>([]);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Store[]>('/shopping/stores').then(setStores).catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(load);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const move = (index: number, delta: -1 | 1) => {
    const ids = stores.map((s) => s.id);
    const j = index + delta;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    act(() => api('/shopping/stores/order', { method: 'PUT', json: { store_ids: ids } }));
  };

  return (
    <Screen>
      <Muted>Die Reihenfolge bestimmt die Sortierung der Einkaufslisten. ★ markiert deine Lieblingsgeschäfte.</Muted>
      <ErrorBanner message={error} />
      <Card>
        {stores.map((s, i) => (
          <View key={s.id} className="min-h-12 flex-row items-center gap-1">
            <IconButton
              icon={s.favorite ? 'star' : 'star-outline'}
              label={`${s.name} ${s.favorite ? 'nicht mehr als Favorit' : 'als Favorit'}`}
              onPress={() => act(() => api(`/shopping/stores/${s.id}/favorite?favorite=${!s.favorite}`, { method: 'PUT' }))}
            />
            {editing?.id === s.id ? (
              <View className="flex-1">
                <Field
                  label={`Neuer Name für ${s.name}`}
                  value={editing.name}
                  onChangeText={(v) => setEditing({ id: s.id, name: v })}
                  onSubmitEditing={() =>
                    act(async () => {
                      await api(`/shopping/stores/${s.id}`, { method: 'PATCH', json: { name: editing.name } });
                      setEditing(null);
                    })
                  }
                />
              </View>
            ) : (
              <Text className="flex-1 text-base text-light-text dark:text-dark-text">{s.name}</Text>
            )}
            {can('shopping', 'update') ? (
              <>
                <IconButton icon="pencil-outline" label={`${s.name} umbenennen`} onPress={() => setEditing({ id: s.id, name: s.name })} />
                <IconButton icon="arrow-up" label={`${s.name} nach oben`} disabled={i === 0} onPress={() => move(i, -1)} />
                <IconButton icon="arrow-down" label={`${s.name} nach unten`} disabled={i === stores.length - 1} onPress={() => move(i, 1)} />
              </>
            ) : null}
            {can('shopping', 'delete') ? (
              <IconButton icon="trash-outline" label={`${s.name} löschen`} onPress={() => act(() => api(`/shopping/stores/${s.id}`, { method: 'DELETE' }))} />
            ) : null}
          </View>
        ))}
      </Card>
      {can('shopping', 'create') ? (
        <Card title="Neues Geschäft">
          <Field label="Name des Geschäfts" value={name} onChangeText={setName} placeholder="z. B. Wochenmarkt" />
          <Button
            label="Hinzufügen"
            onPress={() =>
              act(async () => {
                await api('/shopping/stores', { method: 'POST', json: { name } });
                setName('');
              })
            }
          />
        </Card>
      ) : null}
    </Screen>
  );
}
