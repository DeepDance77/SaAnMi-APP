import type { BudgetBook, BudgetCategory, BudgetEntry, BudgetSummary, BudgetTrendPoint } from '@saanmi/shared-types';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, EmptyState, ErrorBanner, IconButton, Muted, SuccessBanner } from '@/components/ui';
import { api } from '@/lib/api';
import { dayKey } from '@/lib/berlin';
import { useFamily } from '@/lib/family';
import { openProtectedFile } from '@/lib/files';
import { useRealtimeEvent } from '@/lib/realtime';
import { useThemeColors } from '@/theme/theme';

import { barWidth, formatEuro, isoToGerman, limitTone, monthLabel, monthShort, scaleBars, shiftMonth } from './format';

const RANK = { viewer: 0, editor: 1, owner: 2 } as const;

/** Ein Haushaltsbuch: Monatsübersicht, Grenzen, Verlauf, gemeinsame Kosten und Buchungen. */
export function BookView({ book, month, onMonth }: { book: BudgetBook; month: string; onMonth: (m: string) => void }) {
  const { can } = useAuth();
  const { byId } = useFamily();
  const { c } = useThemeColors();
  const [summary, setSummary] = useState<BudgetSummary | null>(null);
  const [trend, setTrend] = useState<BudgetTrendPoint[]>([]);
  const [entries, setEntries] = useState<BudgetEntry[]>([]);
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const canBook = RANK[book.my_role] >= RANK.editor && can('budget', 'create');
  const isOwner = book.my_role === 'owner' && can('budget', 'update');
  const name = (id: string | null) => (id ? byId[id]?.first_name : undefined) ?? 'Ehemaliges Mitglied';

  const load = useCallback(() => {
    const base = `/budget/books/${book.id}`;
    Promise.all([
      api<BudgetSummary>(`${base}/summary?month=${month}`),
      api<BudgetTrendPoint[]>(`${base}/trend?months=6&end=${month}`),
      api<BudgetEntry[]>(`${base}/entries?month=${month}`),
      api<BudgetCategory[]>(`${base}/categories`),
    ])
      .then(([s, t, e, cats]) => {
        setSummary(s);
        setTrend(t);
        setEntries(e);
        setCategories(cats);
        setError(null);
      })
      .catch((err: Error) => setError(err.message));
  }, [book.id, month]);
  useEffect(load, [load]);
  useRealtimeEvent((e) => e.type === 'budget' && e.book_id === book.id, load);

  const settle = async (from: string, to: string, cents: number) => {
    try {
      const iso = dayKey(new Date()); // Kalendertag in Berlin, nicht in der Gerätezeitzone
      await api(`/budget/books/${book.id}/entries`, {
        method: 'POST',
        json: { kind: 'settlement', amount_cents: cents, booked_on: iso, paid_by: from, share_ids: [to], note: 'Ausgleich' },
      });
      setDone(`Ausgleich gebucht: ${name(from)} → ${name(to)}, ${formatEuro(cents)}.`);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const exportCsv = async (scope: 'month' | 'year') => {
    const [y, m] = month.split('-');
    const q = scope === 'month' ? `year=${y}&month=${Number(m)}` : `year=${y}`;
    try {
      await openProtectedFile(`/budget/books/${book.id}/export.csv?${q}`, `${book.name}_${scope === 'month' ? month : y}.csv`, 'text/csv');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const catById = Object.fromEntries(categories.map((x) => [x.id, x]));
  const expenseCats = (summary?.categories ?? []).filter((x) => x.kind === 'expense' && (x.total_cents > 0 || x.monthly_limit_cents));
  const incomeCats = (summary?.categories ?? []).filter((x) => x.kind === 'income' && x.total_cents > 0);
  const heights = scaleBars(trend.flatMap((p) => [p.income_cents, p.expense_cents]));
  const toneColor = { none: c.primary, ok: c.success, warn: c.warning, over: c.danger };

  return (
    <View className="gap-4">
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      <View className="flex-row items-center justify-between">
        <IconButton icon="chevron-back" label="Voriger Monat" onPress={() => onMonth(shiftMonth(month, -1))} />
        <Text accessibilityRole="header" className="text-lg font-semibold text-light-text dark:text-dark-text">
          {monthLabel(month)}
        </Text>
        <IconButton icon="chevron-forward" label="Nächster Monat" onPress={() => onMonth(shiftMonth(month, 1))} />
      </View>

      {canBook ? (
        <View className="flex-row flex-wrap gap-2">
          <Button label="Ausgabe erfassen" onPress={() => router.push({ pathname: '/budget/entry', params: { book: book.id, kind: 'expense' } })} />
          <Button label="Einnahme erfassen" variant="secondary" onPress={() => router.push({ pathname: '/budget/entry', params: { book: book.id, kind: 'income' } })} />
        </View>
      ) : null}

      {summary ? (
        <Card>
          <View testID="budget-summary" className="flex-row flex-wrap justify-between gap-3">
            <View>
              <Muted>Einnahmen</Muted>
              <Text className="text-lg font-semibold text-light-success dark:text-dark-success">{formatEuro(summary.income_cents)}</Text>
            </View>
            <View>
              <Muted>Ausgaben</Muted>
              <Text className="text-lg font-semibold text-light-danger dark:text-dark-danger">{formatEuro(summary.expense_cents)}</Text>
            </View>
            <View>
              <Muted>Saldo</Muted>
              <Text className="text-lg font-semibold text-light-text dark:text-dark-text">{formatEuro(summary.balance_cents, { sign: true })}</Text>
            </View>
          </View>
        </Card>
      ) : null}

      <Card title="Ausgaben nach Kategorie">
        {expenseCats.length ? (
          expenseCats.map((x) => {
            const tone = limitTone(x.percent);
            const width = x.monthly_limit_cents ? barWidth(x.total_cents, x.monthly_limit_cents) : barWidth(x.total_cents, summary?.expense_cents || null);
            return (
              <View
                key={x.id ?? 'none'}
                className="gap-1"
                accessible
                accessibilityLabel={`${x.name}: ${formatEuro(x.total_cents)}${
                  x.monthly_limit_cents ? ` von ${formatEuro(x.monthly_limit_cents)}, ${x.percent} Prozent` : ''
                }`}
              >
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2">
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: x.color }} />
                    <Text className="text-base text-light-text dark:text-dark-text">{x.name}</Text>
                  </View>
                  <Text className="text-sm text-light-text dark:text-dark-text">
                    {formatEuro(x.total_cents)}
                    {x.monthly_limit_cents ? ` / ${formatEuro(x.monthly_limit_cents)}` : ''}
                  </Text>
                </View>
                <View className="h-2 overflow-hidden rounded-full bg-light-surfaceMuted dark:bg-dark-surfaceMuted">
                  <View style={{ width: `${width}%`, height: '100%', backgroundColor: x.monthly_limit_cents ? toneColor[tone] : x.color }} />
                </View>
                {tone === 'warn' ? <Text className="text-xs text-light-warning dark:text-dark-warning">{x.percent} % der Grenze erreicht</Text> : null}
                {tone === 'over' ? <Text className="text-xs text-light-danger dark:text-dark-danger">Grenze überschritten ({x.percent} %)</Text> : null}
              </View>
            );
          })
        ) : (
          <Muted>In diesem Monat noch keine Ausgaben.</Muted>
        )}
        {incomeCats.length ? (
          <Muted>Einnahmen: {incomeCats.map((x) => `${x.name} ${formatEuro(x.total_cents)}`).join(' · ')}</Muted>
        ) : null}
      </Card>

      <Card title="Verlauf (6 Monate)">
        <View
          testID="budget-trend"
          accessible
          accessibilityLabel={trend.map((p) => `${monthLabel(p.month)}: Einnahmen ${formatEuro(p.income_cents)}, Ausgaben ${formatEuro(p.expense_cents)}`).join('. ')}
          className="flex-row items-end justify-between gap-1"
          style={{ height: 140 }}
        >
          {trend.map((p, i) => (
            <View key={p.month} className="flex-1 items-center gap-1">
              <View className="flex-row items-end gap-0.5" style={{ height: 110 }}>
                <View style={{ width: 10, height: Math.max(2, heights[i * 2] * 110), backgroundColor: c.success, borderRadius: 2 }} />
                <View style={{ width: 10, height: Math.max(2, heights[i * 2 + 1] * 110), backgroundColor: c.danger, borderRadius: 2 }} />
              </View>
              <Text className={`text-xs ${p.month === month ? 'font-bold text-light-text dark:text-dark-text' : 'text-light-textMuted dark:text-dark-textMuted'}`}>
                {monthShort(p.month)}
              </Text>
            </View>
          ))}
        </View>
        <View className="flex-row gap-4">
          <View className="flex-row items-center gap-1">
            <View style={{ width: 10, height: 10, backgroundColor: c.success }} />
            <Muted>Einnahmen</Muted>
          </View>
          <View className="flex-row items-center gap-1">
            <View style={{ width: 10, height: 10, backgroundColor: c.danger }} />
            <Muted>Ausgaben</Muted>
          </View>
        </View>
      </Card>

      {summary && (summary.suggestions.length || summary.paid_by.length) ? (
        <Card title="Gemeinsame Kosten">
          {summary.paid_by.length ? (
            <Muted>Bezahlt in {monthLabel(month)}: {summary.paid_by.map((p) => `${name(p.user_id)} ${formatEuro(p.paid_cents)}`).join(' · ')}</Muted>
          ) : null}
          {summary.suggestions.length ? (
            summary.suggestions.map((s) => (
              <View key={`${s.from_user}-${s.to_user}`} className="gap-2">
                <Text className="text-base text-light-text dark:text-dark-text">
                  {name(s.from_user)} schuldet {name(s.to_user)} {formatEuro(s.amount_cents)}
                </Text>
                {canBook ? (
                  <Button label={`Ausgleich buchen: ${name(s.from_user)} → ${name(s.to_user)}`} variant="secondary" onPress={() => settle(s.from_user, s.to_user, s.amount_cents)} />
                ) : null}
              </View>
            ))
          ) : (
            <Muted>Alles ausgeglichen.</Muted>
          )}
        </Card>
      ) : null}

      <Card title={`Buchungen (${entries.length})`}>
        {entries.length ? (
          entries.map((e) => {
            const cat = e.category_id ? catById[e.category_id] : undefined;
            const title =
              e.kind === 'settlement'
                ? `Ausgleich ${name(e.paid_by)} → ${name(e.share_ids[0] ?? null)}`
                : e.note || cat?.name || (e.kind === 'income' ? 'Einnahme' : 'Ausgabe');
            const sub = [
              isoToGerman(e.booked_on),
              e.kind !== 'settlement' && e.note && cat ? cat.name : null,
              e.paid_by && e.kind === 'expense' ? `bezahlt von ${name(e.paid_by)}` : null,
              e.share_ids.length > 1 && e.kind === 'expense' ? `geteilt durch ${e.share_ids.length}` : null,
              e.recurring ? 'Dauerauftrag' : null,
            ]
              .filter(Boolean)
              .join(' · ');
            const signed = e.kind === 'expense' ? -e.amount_cents : e.amount_cents;
            const row = (
              <View className="min-h-12 flex-row items-center gap-3 py-1">
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: cat?.color ?? '#9CA3AF' }} />
                <View className="flex-1">
                  <Text numberOfLines={1} className="text-base text-light-text dark:text-dark-text">{title}</Text>
                  <Muted>{sub}</Muted>
                </View>
                <Text
                  className={`text-base font-medium ${
                    e.kind === 'income' ? 'text-light-success dark:text-dark-success' : e.kind === 'expense' ? 'text-light-text dark:text-dark-text' : 'text-light-textMuted dark:text-dark-textMuted'
                  }`}
                >
                  {e.kind === 'settlement' ? formatEuro(e.amount_cents) : formatEuro(signed, { sign: true })}
                </Text>
              </View>
            );
            return canBook ? (
              <Pressable
                key={e.id}
                accessibilityRole="link"
                accessibilityLabel={`${title}, ${formatEuro(signed)}`}
                onPress={() => router.push({ pathname: '/budget/entry', params: { book: book.id, id: e.id, month } })}
              >
                {row}
              </Pressable>
            ) : (
              <View key={e.id}>{row}</View>
            );
          })
        ) : (
          <EmptyState icon="wallet-outline" text="Keine Buchungen in diesem Monat." />
        )}
      </Card>

      <View className="flex-row flex-wrap gap-2">
        <Button label="Daueraufträge" variant="secondary" onPress={() => router.push({ pathname: '/budget/recurring', params: { book: book.id } })} />
        <Button label="Monat exportieren (CSV)" variant="secondary" onPress={() => exportCsv('month')} />
        <Button label="Jahr exportieren (CSV)" variant="secondary" onPress={() => exportCsv('year')} />
        {isOwner ? (
          <Button label="Buch verwalten" variant="secondary" onPress={() => router.push({ pathname: '/budget/book', params: { id: book.id } })} />
        ) : null}
      </View>
    </View>
  );
}
