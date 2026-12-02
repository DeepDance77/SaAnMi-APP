import type { BudgetBook, BudgetCategory, BudgetKind, BudgetRecurring } from '@saanmi/shared-types';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { formatEuro, isoToGerman } from '@/budget/format';
import { Button, Card, Chip, EmptyState, ErrorBanner, Field, IconButton, Muted, Screen, SectionTitle, SuccessBanner } from '@/components/ui';
import { api } from '@/lib/api';
import { dayKey, parseGermanDate } from '@/lib/berlin';
import { parsePrice } from '@/meals/format';

const RANK = { viewer: 0, editor: 1, owner: 2 } as const;
const iso = (d: { year: number; month: number; day: number }) =>
  `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;

/** Daueraufträge (Miete, Gehalt, Kindergeld …): werden jeden Monat am Stichtag gebucht. */
export default function RecurringScreen() {
  const { book: bookId } = useLocalSearchParams<{ book: string }>();
  const { can } = useAuth();
  const [book, setBook] = useState<BudgetBook | null>(null);
  const [items, setItems] = useState<BudgetRecurring[]>([]);
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [kind, setKind] = useState<BudgetKind>('expense');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState('1');
  const [start, setStart] = useState(() => isoToGerman(dayKey(new Date())));
  const [end, setEnd] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    const base = `/budget/books/${bookId}`;
    Promise.all([api<BudgetBook>(base), api<BudgetRecurring[]>(`${base}/recurring`), api<BudgetCategory[]>(`${base}/categories`)])
      .then(([b, r, c]) => {
        setBook(b);
        setItems(r);
        setCategories(c);
      })
      .catch((e: Error) => setError(e.message));
  }, [bookId]);
  useFocusEffect(load);

  const editable = !!book && RANK[book.my_role] >= RANK.editor && can('budget', 'create');
  const catName = (id: string | null) => categories.find((x) => x.id === id)?.name;

  const add = async () => {
    const cents = parsePrice(amount);
    if (!note.trim()) return setError('Bitte eine Bezeichnung eingeben, z. B. Miete.');
    if (!cents) return setError('Bitte einen Betrag eingeben.');
    const d = Number(day);
    if (!Number.isInteger(d) || d < 1 || d > 31) return setError('Stichtag bitte als Tag 1–31 (31 = Monatsende).');
    const s = parseGermanDate(start);
    const e = end.trim() ? parseGermanDate(end) : null;
    if (!s || (end.trim() && !e)) return setError('Datum bitte als TT.MM.JJJJ eingeben.');
    setBusy(true);
    setError(null);
    try {
      const r = await api<BudgetRecurring>(`/budget/books/${bookId}/recurring`, {
        method: 'POST',
        json: { kind, amount_cents: cents, note: note.trim(), day_of_month: d, start_on: iso(s), end_on: e ? iso(e) : null, category_id: categoryId },
      });
      setDone(r.last_booked_month ? `„${r.note}“ angelegt – fällige Monate wurden bereits gebucht.` : `„${r.note}“ angelegt.`);
      setNote('');
      setAmount('');
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (r: BudgetRecurring) => {
    try {
      await api(`/budget/recurring/${r.id}`, { method: 'PATCH', json: { active: !r.active } });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const remove = async (r: BudgetRecurring) => {
    try {
      await api(`/budget/recurring/${r.id}`, { method: 'DELETE' });
      setDone(`„${r.note}“ beendet. Bereits gebuchte Monate bleiben erhalten.`);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      <Card title="Daueraufträge">
        {items.length ? (
          items.map((r) => (
            <View key={r.id} className="flex-row items-center gap-2">
              <View className="flex-1">
                <Text className={`text-base text-light-text dark:text-dark-text ${r.active ? '' : 'opacity-50'}`}>
                  {r.note}: {r.kind === 'expense' ? '−' : '+'}
                  {formatEuro(r.amount_cents)}
                </Text>
                <Muted>
                  {[
                    r.day_of_month === 31 ? 'am Monatsende' : `am ${r.day_of_month}.`,
                    catName(r.category_id),
                    r.end_on ? `bis ${isoToGerman(r.end_on)}` : null,
                    r.active ? null : 'pausiert',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Muted>
              </View>
              {editable ? (
                <>
                  <IconButton icon={r.active ? 'pause' : 'play'} label={r.active ? `${r.note} pausieren` : `${r.note} fortsetzen`} onPress={() => toggle(r)} />
                  <IconButton icon="trash-outline" label={`${r.note} beenden`} onPress={() => remove(r)} />
                </>
              ) : null}
            </View>
          ))
        ) : (
          <EmptyState icon="repeat-outline" text="Noch keine Daueraufträge." />
        )}
      </Card>
      {editable ? (
        <Card title="Neuer Dauerauftrag">
          <View className="flex-row gap-2">
            <Chip label="Ausgabe" selected={kind === 'expense'} onPress={() => { setKind('expense'); setCategoryId(null); }} />
            <Chip label="Einnahme" selected={kind === 'income'} onPress={() => { setKind('income'); setCategoryId(null); }} />
          </View>
          <Field label="Bezeichnung" value={note} onChangeText={setNote} placeholder="z. B. Miete" />
          <Field label="Betrag in Euro" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="950" />
          <Field label="Stichtag im Monat (1–31)" value={day} onChangeText={setDay} keyboardType="number-pad" />
          <Field label="Ab" value={start} onChangeText={setStart} placeholder="TT.MM.JJJJ" />
          <Field label="Bis (optional)" value={end} onChangeText={setEnd} placeholder="TT.MM.JJJJ" />
          <SectionTitle>Kategorie</SectionTitle>
          <View className="flex-row flex-wrap gap-2">
            <Chip label="Keine" selected={categoryId === null} onPress={() => setCategoryId(null)} />
            {categories
              .filter((x) => x.kind === kind && !x.archived)
              .map((x) => (
                <Chip key={x.id} label={x.name} selected={categoryId === x.id} onPress={() => setCategoryId(x.id)} />
              ))}
          </View>
          <Muted>Bereits fällige Monate ab dem Startdatum werden sofort gebucht, danach jeden Monat automatisch.</Muted>
          <Button label="Dauerauftrag anlegen" onPress={add} loading={busy} />
        </Card>
      ) : null}
    </Screen>
  );
}
