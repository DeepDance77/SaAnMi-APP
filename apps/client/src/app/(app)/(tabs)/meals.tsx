import type { MealPlanEntry, ShoppingListSummary, ToShoppingResult } from '@saanmi/shared-types';
import { MEAL_SLOT_LABELS } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, IconButton, Loading, Muted, Screen, SuccessBanner } from '@/components/ui';
import { api } from '@/lib/api';
import { dayKey } from '@/lib/berlin';
import { useRealtimeEvent } from '@/lib/realtime';
import { mondayOf, shiftDay, shortDayLabel, weekDays, weekLabel } from '@/meals/format';

/** Wochen-Essensplan; Zutaten der Woche mit einem Tipp auf die Einkaufsliste. */
export default function MealsScreen() {
  const { can } = useAuth();
  const today = dayKey(new Date());
  const [monday, setMonday] = useState(() => mondayOf(today));
  const [entries, setEntries] = useState<MealPlanEntry[] | null>(null);
  const [lists, setLists] = useState<ShoppingListSummary[]>([]);
  const [target, setTarget] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    api<MealPlanEntry[]>(`/meals/plan?start=${monday}&days=7`)
      .then((e) => {
        setEntries(e);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [monday]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'meals', load);

  const startShopping = async () => {
    setDone(null);
    try {
      const l = await api<ShoppingListSummary[]>('/shopping/lists');
      setLists(l);
      setTarget(l[0]?.id ?? null);
      setChoosing(true);
      if (!l.length) setError('Lege zuerst eine Einkaufsliste an.');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const toShopping = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<ToShoppingResult>('/meals/to-shopping', {
        method: 'POST',
        json: { list_id: target, start: monday, end: shiftDay(monday, 6) },
      });
      setChoosing(false);
      setDone(r.added ? `${r.added} Zutaten auf die Einkaufsliste gesetzt.` : 'In dieser Woche sind keine Rezepte mit Zutaten geplant.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!entries) return error ? <ErrorBanner message={error} /> : <Loading />;
  const canPlan = can('meals', 'create');

  return (
    <Screen>
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      <View className="flex-row items-center justify-between">
        <IconButton icon="chevron-back" label="Vorige Woche" onPress={() => setMonday(shiftDay(monday, -7))} />
        <Pressable accessibilityRole="button" accessibilityLabel="Diese Woche" onPress={() => setMonday(mondayOf(today))}>
          <Text className="text-base font-semibold text-light-text dark:text-dark-text">{weekLabel(monday)}</Text>
        </Pressable>
        <IconButton icon="chevron-forward" label="Nächste Woche" onPress={() => setMonday(shiftDay(monday, 7))} />
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button label="Rezepte" variant="secondary" onPress={() => router.push('/meals/recipes')} />
        {can('shopping', 'create') ? <Button label="Woche auf Einkaufsliste" variant="secondary" onPress={startShopping} /> : null}
      </View>
      {choosing && lists.length ? (
        <Card title="Auf welche Einkaufsliste?">
          <View className="flex-row flex-wrap gap-2">
            {lists.map((l) => (
              <Chip key={l.id} label={l.name} selected={target === l.id} onPress={() => setTarget(l.id)} />
            ))}
          </View>
          <Muted>Gleiche Zutaten werden zusammengefasst und an die geplanten Portionen angepasst.</Muted>
          <View className="flex-row flex-wrap gap-2">
            <Button label="Zutaten hinzufügen" onPress={toShopping} loading={busy} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setChoosing(false)} />
          </View>
        </Card>
      ) : null}
      {weekDays(monday).map((day) => {
        const items = entries.filter((e) => e.day === day);
        return (
          <Card key={day} title={`${shortDayLabel(day)}${day === today ? ' · Heute' : ''}`}>
            {items.length ? (
              items.map((e) => (
                <Pressable
                  key={e.id}
                  accessibilityRole="link"
                  accessibilityLabel={`${MEAL_SLOT_LABELS[e.slot]}: ${e.title}`}
                  onPress={() => router.push({ pathname: '/meals/plan-entry', params: { id: e.id, day: e.day } })}
                  className="flex-row items-center gap-2"
                >
                  <Text className="w-28 text-sm text-light-textMuted dark:text-dark-textMuted">{MEAL_SLOT_LABELS[e.slot]}</Text>
                  <View className="flex-1">
                    <Text className="text-base text-light-text dark:text-dark-text">{e.title}</Text>
                    {e.recipe_id || e.note ? (
                      <Muted>{[e.recipe_id ? `${e.servings} Portionen` : null, e.note].filter(Boolean).join(' · ')}</Muted>
                    ) : null}
                  </View>
                </Pressable>
              ))
            ) : (
              <Muted>Noch nichts geplant.</Muted>
            )}
            {canPlan ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Essen planen am ${shortDayLabel(day)}`}
                onPress={() => router.push({ pathname: '/meals/plan-entry', params: { day } })}
              >
                <Text className="text-sm text-light-primary dark:text-dark-primary">+ Essen planen</Text>
              </Pressable>
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}
