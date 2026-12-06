import type { ShoppingItem, ShoppingListSummary, ShoppingReminder, ShoppingSuggestion, Store } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Select } from '@/components/Select';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBanner,
  Field,
  Icon,
  IconButton,
  Muted,
  Screen,
  SectionTitle,
} from '@/components/ui';
import { api } from '@/lib/api';
import { berlinIso, parseGermanDate, parseTime, WEEKDAYS_SHORT, berlinParts, dateText, timeText } from '@/lib/berlin';
import { useFamily } from '@/lib/family';
import { useRealtime, useRealtimeEvent } from '@/lib/realtime';
import { useLatestRequest } from '@/lib/useLatest';
import { groupByStore, storeOptions } from '@/shopping/group';
import { ItemRow } from '@/shopping/ItemRow';
import { quickTimes } from '@/shopping/reminders';
import { useThemeColors } from '@/theme/theme';

const SUGGESTIONS_SHORT = 12;

function reminderLabel(iso: string): string {
  return `${WEEKDAYS_SHORT[berlinParts(iso).weekday]}., ${dateText(iso)} um ${timeText(iso)} Uhr`;
}

/**
 * Einkauf (0.17.0): oben alles, was gekauft werden muss – nach Geschäft sortiert –, darunter
 * Vorschläge und Erinnerungen, ganz unten „Neuer Eintrag“ mit Geschäft als Auswahlliste.
 */
export default function ShoppingScreen() {
  const { can, user } = useAuth();
  const { members, byId } = useFamily();
  const { connected } = useRealtime();
  const { c } = useThemeColors();
  const [items, setItems] = useState<ShoppingItem[] | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [suggestions, setSuggestions] = useState<ShoppingSuggestion[]>([]);
  const [reminders, setReminders] = useState<ShoppingReminder[]>([]);
  const [lists, setLists] = useState<ShoppingListSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [allSuggestions, setAllSuggestions] = useState(false);
  // Neuer Eintrag
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [storeId, setStoreId] = useState<string | null>(null);
  // Neue Erinnerung
  const [planning, setPlanning] = useState(false);
  const [remDate, setRemDate] = useState('');
  const [remTime, setRemTime] = useState('');
  const [remFor, setRemFor] = useState<string[]>([]);
  const latest = useLatestRequest();

  const load = useCallback(() => {
    latest(
      api<ShoppingItem[]>('/shopping/items'),
      (x) => {
        setItems(x);
        setError(null);
      },
      (e) => setError(e.message),
    );
    api<Store[]>('/shopping/stores')
      .then(setStores)
      .catch(() => {});
    api<ShoppingSuggestion[]>('/shopping/suggestions')
      .then(setSuggestions)
      .catch(() => {});
    api<ShoppingReminder[]>('/shopping/reminders')
      .then(setReminders)
      .catch(() => {});
    api<ShoppingListSummary[]>('/shopping/lists')
      .then(setLists)
      .catch(() => {});
  }, [latest]);
  useFocusEffect(load);
  // Echtzeit: Änderungen der anderen sofort übernehmen
  useRealtimeEvent((e) => e.type === 'shopping', load);

  const open = useMemo(() => (items ?? []).filter((i) => !i.checked), [items]);
  const done = useMemo(() => (items ?? []).filter((i) => i.checked), [items]);

  if (!can('shopping', 'read')) {
    return (
      <Screen>
        <EmptyState icon="lock-closed-outline" text="Für den Einkaufsmanager fehlt dir die Berechtigung." />
      </Screen>
    );
  }

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const add = () => {
    if (!name.trim()) return setError('Bitte einen Artikel eingeben.');
    return act(async () => {
      await api('/shopping/items', { method: 'POST', json: { name, quantity: qty || null, store_id: storeId } });
      setName('');
      setQty('');
      // Geschäft bleibt gewählt – praktisch für mehrere Einträge hintereinander
    });
  };

  const plan = (iso: string) =>
    act(async () => {
      await api('/shopping/reminders', { method: 'POST', json: { remind_at: iso, recipient_ids: remFor } });
      setPlanning(false);
      setRemDate('');
      setRemTime('');
    });

  const planCustom = () => {
    const d = parseGermanDate(remDate);
    if (!d) return setError('Datum bitte als TT.MM.JJJJ eingeben.');
    const t = parseTime(remTime || '10:00');
    if (!t) return setError('Uhrzeit bitte als HH:MM eingeben.');
    return plan(berlinIso(d.year, d.month, d.day, t.hour, t.minute));
  };

  const groups = groupByStore(open, stores);
  const shownSuggestions = allSuggestions ? suggestions : suggestions.slice(0, SUGGESTIONS_SHORT);
  const storeName = (id: string | null) => stores.find((s) => s.id === id)?.name;
  const canUpdate = can('shopping', 'update');
  const canDelete = can('shopping', 'delete');
  const canCreate = can('shopping', 'create');
  const toggleFor = (id: string) => setRemFor(remFor.includes(id) ? remFor.filter((x) => x !== id) : [...remFor, id]);

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Muted testID="realtime-status">
        {connected ? '● Live – Änderungen erscheinen sofort' : '○ Offline – Liste wird beim Öffnen aktualisiert'}
      </Muted>

      {/* ---------- Was muss gekauft werden (alles, nach Geschäft) ---------- */}
      <SectionTitle>{items ? `Zu kaufen (${open.length})` : 'Zu kaufen'}</SectionTitle>
      {items && open.length === 0 ? <EmptyState icon="cart-outline" text="Nichts zu kaufen – trag unten etwas ein." /> : null}
      {groups.map((g) => (
        <View key={g.title} className="gap-1" testID={`store-group-${g.title}`}>
          <Text className="text-sm font-semibold text-light-primary dark:text-dark-primary">{g.title}</Text>
          <Card>
            {g.items.map((i) => (
              <ItemRow
                key={i.id}
                item={i}
                canUpdate={canUpdate}
                canDelete={canDelete}
                onToggle={() => act(() => api(`/shopping/items/${i.id}`, { method: 'PATCH', json: { checked: true } }))}
                onDelete={() => act(() => api(`/shopping/items/${i.id}`, { method: 'DELETE' }))}
              />
            ))}
          </Card>
        </View>
      ))}

      {done.length ? (
        <View className="gap-1">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showDone ? 'Erledigte ausblenden' : 'Erledigte anzeigen'}
            onPress={() => setShowDone(!showDone)}
            className="flex-row items-center gap-2 py-1"
          >
            <Icon name={showDone ? 'chevron-down' : 'chevron-forward'} size={18} color={c.textMuted} />
            <Muted>Erledigt ({done.length})</Muted>
          </Pressable>
          {showDone ? (
            <Card>
              {done.map((i) => (
                <ItemRow
                  key={i.id}
                  item={i}
                  canUpdate={canUpdate}
                  canDelete={canDelete}
                  onToggle={() => act(() => api(`/shopping/items/${i.id}`, { method: 'PATCH', json: { checked: false } }))}
                  onDelete={() => act(() => api(`/shopping/items/${i.id}`, { method: 'DELETE' }))}
                />
              ))}
              {canDelete ? (
                <Button
                  label="Erledigte entfernen"
                  variant="secondary"
                  onPress={() => act(() => api('/shopping/clear-checked', { method: 'POST' }))}
                />
              ) : null}
            </Card>
          ) : null}
        </View>
      ) : null}

      {/* ---------- Vorschläge ---------- */}
      {canCreate && suggestions.length ? (
        <Card title="Vorschläge">
          <Muted>Antippen setzt den Artikel wieder auf die Liste{canDelete ? ', ✕ entfernt den Vorschlag' : ''}.</Muted>
          <View className="flex-row flex-wrap gap-2">
            {shownSuggestions.map((s) => (
              <View key={s.id} className="flex-row items-center rounded-md bg-light-surfaceMuted dark:bg-dark-surfaceMuted">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${s.name} hinzufügen`}
                  onPress={() => act(() => api(`/shopping/suggestions/${s.id}/add`, { method: 'POST' }))}
                  className="flex-row items-center gap-1 py-2 pl-3 pr-2"
                >
                  <Icon name="add" size={16} color={c.primary} />
                  <Text className="text-light-text dark:text-dark-text">
                    {s.name}
                    {storeName(s.store_id) ? (
                      <Text className="text-light-textMuted dark:text-dark-textMuted"> · {storeName(s.store_id)}</Text>
                    ) : null}
                  </Text>
                </Pressable>
                {canDelete ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Vorschlag ${s.name} löschen`}
                    onPress={() => act(() => api(`/shopping/suggestions/${s.id}`, { method: 'DELETE' }))}
                    hitSlop={6}
                    className="py-2 pl-1 pr-3"
                  >
                    <Icon name="close" size={16} color={c.textMuted} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
          {suggestions.length > SUGGESTIONS_SHORT ? (
            <Button
              label={allSuggestions ? 'Weniger Vorschläge' : `Alle ${suggestions.length} Vorschläge`}
              variant="secondary"
              onPress={() => setAllSuggestions(!allSuggestions)}
            />
          ) : null}
        </Card>
      ) : null}

      {/* ---------- Erinnerungen ---------- */}
      <Card title="Erinnerungen">
        {reminders.length === 0 && !planning ? <Muted>Keine Erinnerung geplant.</Muted> : null}
        {reminders.map((r) => (
          <View key={r.id} className="min-h-11 flex-row items-center gap-3">
            <Icon name="alarm-outline" size={20} color={c.primary} />
            <View className="flex-1">
              <Text className="text-base text-light-text dark:text-dark-text">{reminderLabel(r.remind_at)}</Text>
              <Muted>
                Für {r.recipient_ids.map((id) => (id === user?.id ? 'mich' : (byId[id]?.first_name ?? '…'))).join(', ')}
              </Muted>
            </View>
            {canCreate ? (
              <IconButton
                icon="trash-outline"
                label={`Erinnerung ${reminderLabel(r.remind_at)} löschen`}
                onPress={() => act(() => api(`/shopping/reminders/${r.id}`, { method: 'DELETE' }))}
              />
            ) : null}
          </View>
        ))}
        {canCreate && planning ? (
          <View className="gap-3">
            <Muted>Wer soll erinnert werden? (nichts gewählt = nur ich)</Muted>
            <View className="flex-row flex-wrap gap-2">
              {members
                .filter((m) => m.is_active)
                .map((m) => (
                  <Chip
                    key={m.id}
                    label={m.id === user?.id ? 'Ich' : m.first_name}
                    selected={remFor.includes(m.id)}
                    onPress={() => toggleFor(m.id)}
                  />
                ))}
            </View>
            <Muted>Schnell wählen:</Muted>
            <View className="flex-row flex-wrap gap-2">
              {quickTimes().map((q) => (
                <Button key={q.label} label={q.label} variant="secondary" onPress={() => plan(q.iso)} />
              ))}
            </View>
            <Muted>Oder eigener Zeitpunkt:</Muted>
            <View className="flex-row gap-2">
              <View className="flex-1">
                <Field
                  label="Datum"
                  value={remDate}
                  onChangeText={setRemDate}
                  placeholder="TT.MM.JJJJ"
                  keyboardType="numbers-and-punctuation"
                />
              </View>
              <View className="w-28">
                <Field
                  label="Uhrzeit"
                  value={remTime}
                  onChangeText={setRemTime}
                  placeholder="10:00"
                  keyboardType="numbers-and-punctuation"
                />
              </View>
            </View>
            <Button label="Erinnerung speichern" onPress={planCustom} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setPlanning(false)} />
          </View>
        ) : canCreate ? (
          <Button label="Erinnerung stellen" variant="secondary" onPress={() => setPlanning(true)} />
        ) : null}
      </Card>

      {/* ---------- Neuer Eintrag (unten) ---------- */}
      {canCreate && adding ? (
        <Card title="Neuer Eintrag">
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Field
                label="Artikel"
                value={name}
                onChangeText={setName}
                placeholder="z. B. Milch"
                onSubmitEditing={add}
                returnKeyType="done"
                autoFocus
              />
            </View>
            <View className="w-24">
              <Field label="Menge" value={qty} onChangeText={setQty} placeholder="2 l" />
            </View>
          </View>
          <Select label="Geschäft" value={storeId} options={storeOptions(stores)} onChange={setStoreId} testID="store-select" />
          <Button label="Hinzufügen" onPress={add} />
          <Button label="Fertig" variant="secondary" onPress={() => setAdding(false)} />
        </Card>
      ) : null}
      {canCreate && !adding ? <Button label="＋ Neuer Eintrag" onPress={() => setAdding(true)} /> : null}

      {lists.length > 1 ? (
        <View className="gap-1">
          <Muted>Einzelne Listen:</Muted>
          {lists.map((l) => (
            <Pressable
              key={l.id}
              accessibilityRole="link"
              accessibilityLabel={`Liste ${l.name}`}
              onPress={() => router.push({ pathname: '/shopping/[id]', params: { id: l.id } })}
              className="min-h-11 flex-row items-center gap-2"
            >
              <Icon name="list" size={18} color={c.textMuted} />
              <Text className="flex-1 text-light-text dark:text-dark-text">{l.name}</Text>
              <Muted>{l.open_items} offen</Muted>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Button label="Geschäfte verwalten" variant="secondary" onPress={() => router.push('/shopping/stores')} />
    </Screen>
  );
}
