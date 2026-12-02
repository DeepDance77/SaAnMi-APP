import type { RecipeOut } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AuthImage } from '@/components/AuthImage';
import { Button, Card, Chip, EmptyState, ErrorBanner, Field, ListItem, Loading, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';

/** Familienrezepte mit Suche (auch nach Zutaten) und persönlichen Favoriten. */
export default function RecipesScreen() {
  const { can } = useAuth();
  const [recipes, setRecipes] = useState<RecipeOut[] | null>(null);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Suche leicht verzögert, damit nicht jeder Tastendruck eine Anfrage auslöst
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (favorites) params.set('favorites', 'true');
    api<RecipeOut[]>(`/meals/recipes?${params.toString()}`)
      .then((r) => {
        setRecipes(r);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [query, favorites]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'meals', load);

  return (
    <Screen>
      <ErrorBanner message={error} />
      {can('meals', 'create') ? <Button label="Neues Rezept" onPress={() => router.push('/meals/recipe-edit')} /> : null}
      <Field label="Suchen" value={q} onChangeText={setQ} placeholder="Rezept oder Zutat, z. B. Hackfleisch" />
      <View className="flex-row gap-2">
        <Chip label="Alle" selected={!favorites} onPress={() => setFavorites(false)} />
        <Chip label="★ Meine Favoriten" selected={favorites} onPress={() => setFavorites(true)} />
      </View>
      {!recipes ? (
        <Loading />
      ) : (
        <Card>
          {recipes.length ? (
            recipes.map((r) => (
              <ListItem
                key={r.id}
                title={`${r.favorite ? '★ ' : ''}${r.title}`}
                subtitle={[`${r.servings} Portionen`, r.prep_minutes ? `${r.prep_minutes} Min.` : null, `${r.ingredient_count} Zutaten`]
                  .filter(Boolean)
                  .join(' · ')}
                right={
                  r.has_image ? (
                    <AuthImage path={`/meals/recipes/${r.id}/thumb`} label={`Bild: ${r.title}`} style={{ width: 48, height: 48, borderRadius: 6 }} />
                  ) : null
                }
                onPress={() => router.push({ pathname: '/meals/recipe', params: { id: r.id } })}
              />
            ))
          ) : (
            <EmptyState
              icon="restaurant-outline"
              text={query || favorites ? 'Keine passenden Rezepte gefunden.' : 'Noch keine Rezepte – leg das erste Familienrezept an.'}
            />
          )}
        </Card>
      )}
    </Screen>
  );
}
