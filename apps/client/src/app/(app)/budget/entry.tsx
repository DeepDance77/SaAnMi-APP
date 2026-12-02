import type { BudgetBook, BudgetCategory, BudgetEntry, BudgetEntryKind } from '@saanmi/shared-types';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { formatEuro, isoToGerman, splitCents } from '@/budget/format';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { dayKey, parseGermanDate } from '@/lib/berlin';
import { useFamily } from '@/lib/family';
import { formatPrice, parsePrice } from '@/meals/format';

const KIND_LABEL: Record<BudgetEntryKind, string> = { expense: 'Ausgabe', income: 'Einnahme', settlement: 'Ausgleich' };

/** Ausgabe oder Einnahme erfassen bzw. ändern – optional als gemeinsame Kosten aufgeteilt. */
export default function BudgetEntryScreen() {
  const params = useLocalSearchParams<{ book: string; id?: string; kind?: BudgetEntryKind; month?: string }>();
  const { user, can } = useAuth();
  const { byId } = useFamily();
  const [book, setBook] = useState<BudgetBook | null>(null);
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [kind, setKind] = useState<BudgetEntryKind>(params.kind ?? 'expense');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [date, setDate] = useState(() => isoToGerman(dayKey(new Date())));
  const [note, setNote] = useState('');
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [shareIds, setShareIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<BudgetBook>(`/budget/books/${params.book}`).then(setBook).catch((e: Error) => setError(e.message));
    api<BudgetCategory[]>(`/budget/books/${params.book}/categories`).then(setCategories).catch(() => {});
    if (!params.id) return;
    // Buchung aus dem Monat laden, in dem sie angezeigt wurde
    api<BudgetEntry[]>(`/budget/books/${params.book}/entries${params.month ? `?month=${params.month}` : ''}`)
      .then((list) => {
        const e = list.find((x) => x.id === params.id);
        if (!e) return setError('Buchung nicht gefunden.');
        setKind(e.kind);
        setAmount(formatPrice(e.amount_cents).replace(' €', ''));
        setCategoryId(e.category_id);
        setDate(isoToGerman(e.booked_on));
        setNote(e.note ?? '');
        setPaidBy(e.paid_by);
        setShareIds(e.share_ids);
      })
      .catch((e: Error) => setError(e.message));
  }, [params.book, params.id, params.month]);

  const members = (book?.members ?? []).filter((m) => byId[m.user_id]);
  const cents = parsePrice(amount);
  const shared = kind === 'expense' && shareIds.length > 0;
  const parts = shared && typeof cents === 'number' ? splitCents(cents, shareIds) : {};

  const save = async () => {
    if (cents === undefined || cents === null || cents <= 0) return setError('Bitte einen Betrag eingeben, z. B. 42,99.');
    const d = parseGermanDate(date);
    if (!d) return setError('Datum bitte als TT.MM.JJJJ eingeben.');
    if (shared && !paidBy) return setError('Bitte angeben, wer bezahlt hat.');
    const booked_on = `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
    setBusy(true);
    setError(null);
    try {
      if (params.id) {
        await api(`/budget/entries/${params.id}`, {
          method: 'PATCH',
          json: {
            amount_cents: cents,
            booked_on,
            note: note.trim() || null,
            ...(kind === 'settlement' ? {} : { category_id: categoryId, paid_by: paidBy, share_ids: kind === 'expense' ? shareIds : [] }),
          },
        });
      } else {
        await api(`/budget/books/${params.book}/entries`, {
          method: 'POST',
          json: {
            kind,
            amount_cents: cents,
            booked_on,
            note: note.trim() || null,
            category_id: categoryId,
            paid_by: paidBy,
            share_ids: kind === 'expense' ? shareIds : [],
          },
        });
      }
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/budget/entries/${params.id}`, { method: 'DELETE' });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const cats = categories.filter((x) => x.kind === kind && (!x.archived || x.id === categoryId));
  return (
    <Screen>
      <Stack.Screen options={{ title: params.id ? `${KIND_LABEL[kind]} bearbeiten` : `${KIND_LABEL[kind]} erfassen` }} />
      <ErrorBanner message={error} />
      <Card>
        {!params.id ? (
          <View className="flex-row gap-2">
            {(['expense', 'income'] as const).map((k) => (
              <Chip
                key={k}
                label={KIND_LABEL[k]}
                selected={kind === k}
                onPress={() => {
                  setKind(k);
                  setCategoryId(null);
                  if (k === 'income') setShareIds([]);
                }}
              />
            ))}
          </View>
        ) : null}
        <Field label="Betrag in Euro" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="42,99" />
        <Field label="Datum" value={date} onChangeText={setDate} placeholder="TT.MM.JJJJ" />
        <Field label="Notiz (optional)" value={note} onChangeText={setNote} placeholder={kind === 'expense' ? 'z. B. Wocheneinkauf' : 'z. B. Gehalt Dezember'} />
      </Card>
      {kind !== 'settlement' ? (
        <Card title="Kategorie">
          <View className="flex-row flex-wrap gap-2">
            <Chip label="Keine" selected={categoryId === null} onPress={() => setCategoryId(null)} />
            {cats.map((x) => (
              <Chip key={x.id} label={x.name} selected={categoryId === x.id} onPress={() => setCategoryId(x.id)} />
            ))}
          </View>
        </Card>
      ) : null}
      {kind === 'expense' && members.length > 1 ? (
        <Card title="Gemeinsame Kosten (optional)">
          <SectionTitle>Bezahlt von</SectionTitle>
          <View className="flex-row flex-wrap gap-2">
            <Chip label="Niemand Bestimmtes" selected={paidBy === null} onPress={() => setPaidBy(null)} />
            {members.map((m) => (
              <Chip
                key={m.user_id}
                label={byId[m.user_id].first_name}
                a11yLabel={`Bezahlt von ${byId[m.user_id].first_name}`}
                selected={paidBy === m.user_id}
                onPress={() => setPaidBy(m.user_id)}
              />
            ))}
          </View>
          <SectionTitle>Aufteilen auf</SectionTitle>
          <View className="flex-row flex-wrap gap-2">
            {members.map((m) => (
              <Chip
                key={m.user_id}
                label={byId[m.user_id].first_name}
                a11yLabel={`Aufteilen auf ${byId[m.user_id].first_name}`}
                selected={shareIds.includes(m.user_id)}
                onPress={() => {
                  setShareIds((l) => (l.includes(m.user_id) ? l.filter((x) => x !== m.user_id) : [...l, m.user_id]));
                  if (!paidBy && user) setPaidBy(members.some((x) => x.user_id === user.id) ? user.id : null);
                }}
              />
            ))}
          </View>
          {shared && typeof cents === 'number' ? (
            <Muted>
              Anteile: {Object.entries(parts).map(([id, p]) => `${byId[id]?.first_name ?? '?'} ${formatEuro(p)}`).join(' · ')}
            </Muted>
          ) : (
            <Muted>Leer lassen, wenn die Ausgabe nicht zwischen Personen verrechnet werden soll.</Muted>
          )}
        </Card>
      ) : null}
      <Button label={params.id ? 'Speichern' : `${KIND_LABEL[kind]} speichern`} onPress={save} loading={busy} />
      {params.id && can('budget', 'delete') ? (
        armedDelete ? (
          <View className="flex-row flex-wrap gap-2">
            <Button label="Buchung endgültig löschen" variant="danger" onPress={remove} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
          </View>
        ) : (
          <Button label="Buchung löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
        )
      ) : null}
    </Screen>
  );
}
