import type { BudgetBook, BudgetCategory, BudgetKind, BudgetRole } from '@saanmi/shared-types';
import { BUDGET_ROLE_LABELS } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { formatEuro } from '@/budget/format';
import { Button, Card, Chip, ErrorBanner, Field, IconButton, Muted, Screen, SectionTitle, SuccessBanner } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { formatPrice, parsePrice } from '@/meals/format';

type Choice = BudgetRole | 'none';
const COLORS = ['#16A34A', '#2563EB', '#0891B2', '#9333EA', '#F59E0B', '#DC2626', '#DB2777', '#4B5563'];

/** Haushaltsbuch anlegen oder verwalten: wer darf was, Kategorien und Budgetgrenzen. */
export default function BudgetBookScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user, can } = useAuth();
  const { members } = useFamily();
  const [name, setName] = useState('');
  const [roles, setRoles] = useState<Record<string, Choice>>({});
  const [noAccess, setNoAccess] = useState<string[]>([]);
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [newCat, setNewCat] = useState('');
  const [newKind, setNewKind] = useState<BudgetKind>('expense');
  const [busy, setBusy] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const loadCategories = useCallback(() => {
    if (!id) return;
    api<BudgetCategory[]>(`/budget/books/${id}/categories`)
      .then((cats) => {
        setCategories(cats);
        setLimits(Object.fromEntries(cats.map((x) => [x.id, x.monthly_limit_cents ? formatPrice(x.monthly_limit_cents).replace(' €', '') : ''])));
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (!id) return;
    api<BudgetBook>(`/budget/books/${id}`)
      .then((b) => {
        setName(b.name);
        setRoles(Object.fromEntries(b.members.map((m) => [m.user_id, m.role])));
        setNoAccess(b.members.filter((m) => !m.has_access).map((m) => m.user_id));
      })
      .catch((e: Error) => setError(e.message));
    loadCategories();
  }, [id, loadCategories]);

  const others = members.filter((m) => m.is_active && m.id !== user?.id);
  const memberList = () =>
    Object.entries(roles)
      .filter(([uid, r]) => r !== 'none' && uid !== user?.id)
      .map(([user_id, role]) => ({ user_id, role }));

  const save = async () => {
    if (!name.trim()) return setError('Bitte einen Namen eingeben.');
    setBusy(true);
    setError(null);
    try {
      if (id) {
        const b = await api<BudgetBook>(`/budget/books/${id}`, {
          method: 'PATCH',
          json: { name: name.trim(), members: [...memberList(), { user_id: user?.id, role: roles[user?.id ?? ''] ?? 'owner' }] },
        });
        setNoAccess(b.members.filter((m) => !m.has_access).map((m) => m.user_id));
        setDone('Gespeichert.');
      } else {
        const b = await api<BudgetBook>('/budget/books', { method: 'POST', json: { name: name.trim(), members: memberList() } });
        router.replace({ pathname: '/budget/book', params: { id: b.id } });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveLimit = async (cat: BudgetCategory) => {
    const cents = parsePrice(limits[cat.id] ?? '');
    if (cents === undefined || cents === 0) return setError(`Grenze für „${cat.name}“ bitte als Betrag, z. B. 500.`);
    try {
      await api(`/budget/categories/${cat.id}`, { method: 'PATCH', json: { monthly_limit_cents: cents } });
      setDone(cents ? `Grenze für „${cat.name}“: ${formatEuro(cents)} im Monat.` : `Grenze für „${cat.name}“ entfernt.`);
      setError(null);
      loadCategories();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const addCategory = async () => {
    if (!newCat.trim()) return;
    try {
      await api(`/budget/books/${id}/categories`, {
        method: 'POST',
        json: { kind: newKind, name: newCat.trim(), color: COLORS[categories.length % COLORS.length] },
      });
      setNewCat('');
      loadCategories();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const removeCategory = async (cat: BudgetCategory) => {
    try {
      await api(`/budget/categories/${cat.id}`, { method: 'DELETE' });
      setDone(`„${cat.name}“ gelöscht – Buchungen bleiben ohne Kategorie erhalten.`);
      loadCategories();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const removeBook = async () => {
    try {
      await api(`/budget/books/${id}`, { method: 'DELETE' });
      router.replace('/budget');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      <Card>
        <Field label="Name des Haushaltsbuchs" value={name} onChangeText={setName} placeholder="z. B. Gemeinsamer Haushalt" />
      </Card>
      <Card title="Wer darf das Buch sehen?">
        <Muted>
          Nur eingetragene Personen sehen dieses Buch – auch Administratoren nicht automatisch. „Ansehen“ zeigt alle Beträge,
          „Buchen“ erlaubt Einträge, „Verwalten“ zusätzlich Personen, Kategorien und Grenzen.
        </Muted>
        <Text className="text-base text-light-text dark:text-dark-text">Du: {BUDGET_ROLE_LABELS[(roles[user?.id ?? ''] as BudgetRole) ?? 'owner']}</Text>
        {others.map((m) => (
          <View key={m.id} className="gap-1">
            <SectionTitle>{m.first_name}</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {(['none', 'viewer', 'editor', 'owner'] as Choice[]).map((r) => (
                <Chip
                  key={r}
                  label={r === 'none' ? 'Kein Zugriff' : BUDGET_ROLE_LABELS[r]}
                  a11yLabel={`${m.first_name}: ${r === 'none' ? 'Kein Zugriff' : BUDGET_ROLE_LABELS[r]}`}
                  selected={(roles[m.id] ?? 'none') === r}
                  onPress={() => setRoles((x) => ({ ...x, [m.id]: r }))}
                />
              ))}
            </View>
            {noAccess.includes(m.id) && (roles[m.id] ?? 'none') !== 'none' ? (
              <Text className="text-sm text-light-warning dark:text-dark-warning">
                {m.first_name} hat kein Recht für den Bereich „Haushaltsbudget“ und sieht das Buch erst, wenn es in der
                Benutzerverwaltung freigegeben ist.
              </Text>
            ) : null}
          </View>
        ))}
      </Card>
      <Button label={id ? 'Speichern' : 'Haushaltsbuch anlegen'} onPress={save} loading={busy} />

      {id ? (
        <>
          <Card title="Kategorien und Budgetgrenzen">
            <Muted>Grenzen gelten je Monat. Bei 80 % und 100 % gibt es eine Meldung – ohne Beträge, damit auf dem Sperrbildschirm nichts zu sehen ist.</Muted>
            {categories
              .filter((x) => x.kind === 'expense')
              .map((x) => (
                <View key={x.id} className="flex-row items-end gap-2">
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: x.color, marginBottom: 16 }} />
                  <View className="flex-1">
                    <Field
                      label={`Grenze ${x.name} (€/Monat)`}
                      value={limits[x.id] ?? ''}
                      onChangeText={(v) => setLimits((l) => ({ ...l, [x.id]: v }))}
                      keyboardType="decimal-pad"
                      placeholder="keine"
                      onBlur={() => {
                        const now = x.monthly_limit_cents ? formatPrice(x.monthly_limit_cents).replace(' €', '') : '';
                        if ((limits[x.id] ?? '') !== now) saveLimit(x);
                      }}
                    />
                  </View>
                  <IconButton icon="trash-outline" label={`Kategorie ${x.name} löschen`} onPress={() => removeCategory(x)} />
                </View>
              ))}
            <SectionTitle>Einnahmen</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {categories
                .filter((x) => x.kind === 'income')
                .map((x) => (
                  <Chip key={x.id} label={`${x.name} ✕`} selected={false} onPress={() => removeCategory(x)} />
                ))}
            </View>
            <SectionTitle>Neue Kategorie</SectionTitle>
            <View className="flex-row gap-2">
              <Chip label="Ausgabe" selected={newKind === 'expense'} onPress={() => setNewKind('expense')} />
              <Chip label="Einnahme" selected={newKind === 'income'} onPress={() => setNewKind('income')} />
            </View>
            <Field label="Name der Kategorie" value={newCat} onChangeText={setNewCat} placeholder="z. B. Haustiere" />
            <Button label="Kategorie hinzufügen" variant="secondary" onPress={addCategory} />
          </Card>
          {can('budget', 'delete') ? (
            armedDelete ? (
              <View className="flex-row flex-wrap gap-2">
                <Button label="Buch mit allen Buchungen löschen" variant="danger" onPress={removeBook} />
                <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
              </View>
            ) : (
              <Button label="Haushaltsbuch löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
            )
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
