import type { BudgetBook } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { BookView } from '@/budget/BookView';
import { monthOf } from '@/budget/format';
import { Button, Card, Chip, ErrorBanner, Loading, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { dayKey } from '@/lib/berlin';
import { useRealtimeEvent } from '@/lib/realtime';

/** Haushaltsbudget: nur Bücher, in denen man Mitglied ist (prüft das Backend). */
export default function BudgetScreen() {
  const { can } = useAuth();
  const [books, setBooks] = useState<BudgetBook[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [month, setMonth] = useState(() => monthOf(dayKey(new Date())));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<BudgetBook[]>('/budget/books')
      .then((b) => {
        setBooks(b);
        setSelected((cur) => (cur && b.some((x) => x.id === cur) ? cur : (b[0]?.id ?? null)));
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(load);
  // Mitgliedschaften können sich ändern (hinzugefügt/entfernt)
  useRealtimeEvent((e) => e.type === 'budget' && !books?.some((b) => b.id === e.book_id), load);

  if (!books) return error ? <ErrorBanner message={error} /> : <Loading />;
  const book = books.find((b) => b.id === selected);

  return (
    <Screen>
      <ErrorBanner message={error} />
      {books.length > 1 || can('budget', 'create') ? (
        <View className="flex-row flex-wrap items-center gap-2">
          {books.length > 1
            ? books.map((b) => <Chip key={b.id} label={b.name} selected={b.id === selected} onPress={() => setSelected(b.id)} />)
            : null}
          {can('budget', 'create') ? (
            <Button label="Neues Haushaltsbuch" variant="secondary" onPress={() => router.push('/budget/book')} />
          ) : null}
        </View>
      ) : null}
      {book ? (
        <BookView key={book.id} book={book} month={month} onMonth={setMonth} />
      ) : (
        <Card title="Noch kein Haushaltsbuch">
          <Muted>
            Finanzdaten sind besonders geschützt: Ein Haushaltsbuch sehen nur die Personen, die darin eingetragen sind – auch
            Administratoren nicht automatisch.
          </Muted>
          {!can('budget', 'create') ? <Muted>Bitte die Person, die eure Finanzen verwaltet, dich in ein Haushaltsbuch einzutragen.</Muted> : null}
        </Card>
      )}
    </Screen>
  );
}
