import type { RecipeDetail, ShoppingListSummary, ToShoppingResult } from '@saanmi/shared-types';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AuthImage } from '@/components/AuthImage';
import { Button, Card, Chip, ErrorBanner, IconButton, Loading, Muted, Screen, SuccessBanner } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { ingredientLine } from '@/meals/format';

/** Rezept ansehen: Portionen anpassen (Mengen rechnen mit), Zutaten auf die Einkaufsliste. */
export default function RecipeScreen() {
  const params = useLocalSearchParams<{ id: string; servings?: string }>();
  const { can } = useAuth();
  const [recipe, setRecipe] = useState<RecipeDetail | null>(null);
  const [servings, setServings] = useState<number | null>(params.servings ? Number(params.servings) : null);
  const [lists, setLists] = useState<ShoppingListSummary[] | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    api<RecipeDetail>(`/meals/recipes/${params.id}`)
      .then((r) => {
        setRecipe(r);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [params.id]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'meals', load);

  if (!recipe) return error ? <ErrorBanner message={error} /> : <Loading />;
  const portions = servings ?? recipe.servings;
  const factor = portions / recipe.servings;

  const toggleFavorite = async () => {
    try {
      await api(`/meals/recipes/${recipe.id}/favorite?favorite=${!recipe.favorite}`, { method: 'PUT' });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const chooseList = async () => {
    setDone(null);
    try {
      const l = await api<ShoppingListSummary[]>('/shopping/lists');
      setLists(l);
      setTarget(l[0]?.id ?? null);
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
        json: { list_id: target, recipe_id: recipe.id, servings: portions },
      });
      setLists(null);
      setDone(`${r.added} Zutaten auf die Einkaufsliste gesetzt.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: recipe.title }} />
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      {recipe.has_image ? (
        <AuthImage path={`/meals/recipes/${recipe.id}/image`} label={`Foto: ${recipe.title}`} style={{ width: '100%', height: 220, borderRadius: 12 }} />
      ) : null}
      <Card>
        <View className="flex-row items-center justify-between">
          <Text className="flex-1 text-xl font-semibold text-light-text dark:text-dark-text">{recipe.title}</Text>
          <IconButton icon={recipe.favorite ? 'star' : 'star-outline'} label={recipe.favorite ? 'Favorit entfernen' : 'Als Favorit merken'} onPress={toggleFavorite} />
        </View>
        {recipe.description ? <Muted>{recipe.description}</Muted> : null}
        {recipe.prep_minutes ? <Muted>Zubereitung: etwa {recipe.prep_minutes} Minuten</Muted> : null}
      </Card>
      <Card title="Zutaten">
        <View className="flex-row items-center gap-2">
          <IconButton icon="remove-circle-outline" label="Weniger Portionen" disabled={portions <= 1} onPress={() => setServings(Math.max(1, portions - 1))} />
          <Text accessibilityLabel={`${portions} Portionen`} className="text-base font-medium text-light-text dark:text-dark-text">
            {portions} {portions === 1 ? 'Portion' : 'Portionen'}
          </Text>
          <IconButton icon="add-circle-outline" label="Mehr Portionen" disabled={portions >= 100} onPress={() => setServings(Math.min(100, portions + 1))} />
        </View>
        {recipe.ingredients.length ? (
          recipe.ingredients.map((i) => (
            <Text key={i.id} className="text-base text-light-text dark:text-dark-text">
              • {ingredientLine(i, factor)}
              {i.note ? <Text className="text-light-textMuted dark:text-dark-textMuted"> ({i.note})</Text> : null}
            </Text>
          ))
        ) : (
          <Muted>Keine Zutaten eingetragen.</Muted>
        )}
        {can('shopping', 'create') && recipe.ingredients.length && !lists ? (
          <Button label="Auf die Einkaufsliste" variant="secondary" onPress={chooseList} />
        ) : null}
        {lists && lists.length ? (
          <>
            <Muted>Auf welche Liste?</Muted>
            <View className="flex-row flex-wrap gap-2">
              {lists.map((l) => (
                <Chip key={l.id} label={l.name} selected={target === l.id} onPress={() => setTarget(l.id)} />
              ))}
            </View>
            <View className="flex-row flex-wrap gap-2">
              <Button label={`Zutaten für ${portions} Portionen hinzufügen`} onPress={toShopping} loading={busy} />
              <Button label="Abbrechen" variant="secondary" onPress={() => setLists(null)} />
            </View>
          </>
        ) : null}
      </Card>
      {recipe.instructions ? (
        <Card title="Zubereitung">
          <Text className="text-base leading-6 text-light-text dark:text-dark-text">{recipe.instructions}</Text>
        </Card>
      ) : null}
      {recipe.source_url ? <Button label="Originalrezept öffnen" variant="secondary" onPress={() => Linking.openURL(recipe.source_url as string)} /> : null}
      {can('meals', 'update') ? (
        <Button label="Rezept bearbeiten" variant="secondary" onPress={() => router.push({ pathname: '/meals/recipe-edit', params: { id: recipe.id } })} />
      ) : null}
    </Screen>
  );
}
