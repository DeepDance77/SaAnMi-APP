import type { MealPlanEntry, MealSlot, RecipeOut } from '@saanmi/shared-types';
import { MEAL_SLOTS, MEAL_SLOT_LABELS } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { mondayOf, shiftDay, shortDayLabel, weekDays } from '@/meals/format';

/** Essen für einen Tag planen – mit Rezept oder als freier Text („Pizza bestellen“). */
export default function PlanEntryScreen() {
  const params = useLocalSearchParams<{ id?: string; day: string }>();
  const { can } = useAuth();
  const [day, setDay] = useState(params.day);
  const [slot, setSlot] = useState<MealSlot>('dinner');
  const [recipes, setRecipes] = useState<RecipeOut[]>([]);
  const [recipeId, setRecipeId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [servings, setServings] = useState('4');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = can('meals', params.id ? 'update' : 'create');

  useEffect(() => {
    api<RecipeOut[]>('/meals/recipes').then(setRecipes).catch(() => {});
    if (!params.id) return;
    api<MealPlanEntry[]>(`/meals/plan?start=${params.day}&days=1`)
      .then((list) => {
        const e = list.find((x) => x.id === params.id);
        if (!e) return setError('Eintrag nicht gefunden.');
        setSlot(e.slot);
        setRecipeId(e.recipe_id);
        setTitle(e.recipe_id ? '' : e.title);
        setServings(String(e.servings));
        setNote(e.note ?? '');
      })
      .catch((e: Error) => setError(e.message));
  }, [params.id, params.day]);

  const save = async () => {
    const n = Number(servings);
    if (!Number.isInteger(n) || n < 1 || n > 100) return setError('Portionen bitte als ganze Zahl von 1 bis 100.');
    if (!params.id && !recipeId && !title.trim()) return setError('Bitte ein Rezept wählen oder einen Text eingeben.');
    setBusy(true);
    setError(null);
    try {
      if (params.id) {
        await api(`/meals/plan/${params.id}`, { method: 'PATCH', json: { day, slot, servings: n, note: note.trim() || null } });
      } else {
        await api('/meals/plan', {
          method: 'POST',
          json: { day, slot, recipe_id: recipeId, title: recipeId ? null : title.trim(), servings: n, note: note.trim() || null },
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
      await api(`/meals/plan/${params.id}`, { method: 'DELETE' });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const days = weekDays(mondayOf(params.day));
  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <SectionTitle>Tag</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {[...days, shiftDay(days[6], 1)].map((d) => (
            <Chip key={d} label={shortDayLabel(d)} selected={day === d} onPress={() => editable && setDay(d)} />
          ))}
        </View>
        <SectionTitle>Mahlzeit</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {MEAL_SLOTS.map((s) => (
            <Chip key={s} label={MEAL_SLOT_LABELS[s]} selected={slot === s} onPress={() => editable && setSlot(s)} />
          ))}
        </View>
      </Card>
      {!params.id ? (
        <Card title="Was gibt es?">
          {recipes.length ? (
            <View className="flex-row flex-wrap gap-2">
              {recipes.map((r) => (
                <Chip
                  key={r.id}
                  label={`${r.favorite ? '★ ' : ''}${r.title}`}
                  selected={recipeId === r.id}
                  onPress={() => {
                    setRecipeId(recipeId === r.id ? null : r.id);
                    setServings(String(r.servings));
                  }}
                />
              ))}
            </View>
          ) : (
            <Muted>Noch keine Rezepte – du kannst einfach einen Text eingeben.</Muted>
          )}
          {!recipeId ? <Field label="Oder als Text" value={title} onChangeText={setTitle} placeholder="z. B. Pizza bestellen" /> : null}
        </Card>
      ) : null}
      <Card>
        <Field label="Portionen" value={servings} onChangeText={setServings} keyboardType="number-pad" editable={editable} />
        <Field label="Notiz (optional)" value={note} onChangeText={setNote} editable={editable} />
      </Card>
      {params.id && recipeId ? (
        <Button
          label="Rezept ansehen"
          variant="secondary"
          onPress={() => router.push({ pathname: '/meals/recipe', params: { id: recipeId, servings } })}
        />
      ) : null}
      {editable ? <Button label={params.id ? 'Speichern' : 'Einplanen'} onPress={save} loading={busy} /> : null}
      {params.id && can('meals', 'delete') ? <Button label="Aus dem Plan entfernen" variant="secondary" onPress={remove} /> : null}
    </Screen>
  );
}
