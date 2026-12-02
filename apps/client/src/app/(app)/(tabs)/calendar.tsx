import { familyColor } from '@saanmi/design-system';
import type { CalendarOccurrence } from '@saanmi/shared-types';
import { EVENT_CATEGORY_LABELS } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import type { CalendarMode, Ymd } from '@/calendar/range';
import { daysTouched, rangeFor, shift, title, todayYmd, visibleDays, ymdKey } from '@/calendar/range';
import { Avatar } from '@/components/Avatar';
import { Button, Chip, EmptyState, ErrorBanner, Icon, IconButton, Screen } from '@/components/ui';
import type { IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { timeText, WEEKDAYS_SHORT } from '@/lib/berlin';
import { useFamily } from '@/lib/family';
import { useLatestRequest } from '@/lib/useLatest';
import { useThemeColors } from '@/theme/theme';

const MODES: { value: CalendarMode; label: string }[] = [
  { value: 'day', label: 'Tag' },
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
];

const CATEGORY_ICON: Record<string, IconName> = {
  appointment: 'calendar-outline',
  birthday: 'gift-outline',
  school_holiday: 'school-outline',
  vacation: 'airplane-outline',
  other: 'ellipse-outline',
};

function useOccurrenceColor() {
  const { colorOf } = useFamily();
  return (o: CalendarOccurrence) => (o.participant_ids.length ? colorOf(o.participant_ids[0]) : familyColor);
}

function OccurrenceRow({ o }: { o: CalendarOccurrence }) {
  const { byId } = useFamily();
  const { c } = useThemeColors();
  const color = useOccurrenceColor()(o);
  const time = o.all_day ? 'Ganztägig' : `${timeText(o.start_at)} – ${timeText(o.end_at)}`;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${o.title}, ${time}`}
      onPress={() => router.push({ pathname: '/calendar/edit', params: { id: o.event_id, occ: o.start_at } })}
      className="flex-row items-center gap-3 rounded-md bg-light-surface p-3 dark:bg-dark-surface"
    >
      <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: color }} />
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-1">
          <Icon name={CATEGORY_ICON[o.category]} size={14} color={c.textMuted} />
          <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">
            {time}
            {o.category !== 'appointment' ? ` · ${EVENT_CATEGORY_LABELS[o.category]}` : ''}
            {o.recurring ? ' · wiederkehrend' : ''}
            {o.is_private ? ' · privat' : ''}
          </Text>
        </View>
        <Text className="text-base font-medium text-light-text dark:text-dark-text">{o.title}</Text>
        {o.location ? <Text className="text-sm text-light-textMuted dark:text-dark-textMuted">{o.location}</Text> : null}
      </View>
      <View className="flex-row -space-x-2">
        {o.participant_ids.slice(0, 3).map((id) => (byId[id] ? <Avatar key={id} user={byId[id]} size={24} /> : null))}
      </View>
    </Pressable>
  );
}

function MonthGrid({
  anchor,
  byDay,
  onSelect,
}: {
  anchor: Ymd;
  byDay: Record<string, CalendarOccurrence[]>;
  onSelect: (d: Ymd) => void;
}) {
  const colorFor = useOccurrenceColor();
  const today = ymdKey(todayYmd());
  const days = visibleDays('month', anchor);
  return (
    <View testID="month-grid" className="overflow-hidden rounded-lg border border-light-border dark:border-dark-border">
      <View className="flex-row">
        {WEEKDAYS_SHORT.map((w) => (
          <Text key={w} className="flex-1 py-1 text-center text-xs font-semibold text-light-textMuted dark:text-dark-textMuted">
            {w}
          </Text>
        ))}
      </View>
      {Array.from({ length: 6 }, (_, row) => (
        <View key={row} className="flex-row">
          {days.slice(row * 7, row * 7 + 7).map((d) => {
            const key = ymdKey(d);
            const items = byDay[key] ?? [];
            const inMonth = d.month === anchor.month;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`${d.day}.${d.month}., ${items.length} Termine`}
                onPress={() => onSelect(d)}
                className={`min-h-20 flex-1 gap-0.5 border-t border-light-border p-1 dark:border-dark-border ${
                  inMonth ? 'bg-light-surface dark:bg-dark-surface' : 'bg-light-surfaceMuted dark:bg-dark-surfaceMuted'
                }`}
              >
                <Text
                  className={`text-xs ${
                    key === today
                      ? 'font-bold text-light-primary dark:text-dark-primary'
                      : inMonth
                        ? 'text-light-text dark:text-dark-text'
                        : 'text-light-textMuted dark:text-dark-textMuted'
                  }`}
                >
                  {d.day}
                </Text>
                {items.slice(0, 3).map((o) => (
                  <Text
                    key={`${o.event_id}-${o.start_at}`}
                    numberOfLines={1}
                    style={{ backgroundColor: colorFor(o) }}
                    className="overflow-hidden rounded-sm px-1 text-[10px] text-white"
                  >
                    {o.title}
                  </Text>
                ))}
                {items.length > 3 ? (
                  <Text className="text-[10px] text-light-textMuted dark:text-dark-textMuted">+{items.length - 3}</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export default function CalendarScreen() {
  const { can } = useAuth();
  const [mode, setMode] = useState<CalendarMode>('week');
  const [anchor, setAnchor] = useState<Ymd>(todayYmd());
  const [mine, setMine] = useState(false);
  const [items, setItems] = useState<CalendarOccurrence[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const latest = useLatestRequest();
  const load = useCallback(() => {
    const { start, end } = rangeFor(mode, anchor);
    const q = `start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}${mine ? '&mine=true' : ''}`;
    latest(
      api<CalendarOccurrence[]>(`/calendar/occurrences?${q}`),
      (r) => {
        setItems(r);
        setError(null);
      },
      (e) => setError(e.message),
    );
  }, [mode, anchor, mine, latest]);
  // Lädt beim Anzeigen und bei jedem Wechsel von Ansicht, Zeitraum oder Filter
  useFocusEffect(load);

  const byDay = useMemo(() => {
    const map: Record<string, CalendarOccurrence[]> = {};
    for (const o of items ?? []) {
      for (const k of daysTouched(o.start_at, o.end_at, o.all_day)) (map[k] ??= []).push(o);
    }
    return map;
  }, [items]);

  if (!can('calendar', 'read')) {
    return (
      <Screen>
        <EmptyState icon="lock-closed-outline" text="Für den Familienkalender fehlt dir die Berechtigung." />
      </Screen>
    );
  }

  const days = mode === 'month' ? [] : visibleDays(mode, anchor);

  return (
    <Screen wide>
      <View className="flex-row flex-wrap items-center gap-2">
        <IconButton icon="chevron-back" label="Zurück" onPress={() => setAnchor(shift(mode, anchor, -1))} />
        <Text testID="calendar-title" className="min-w-40 flex-1 text-lg font-semibold text-light-text dark:text-dark-text">
          {title(mode, anchor)}
        </Text>
        <IconButton icon="chevron-forward" label="Weiter" onPress={() => setAnchor(shift(mode, anchor, 1))} />
        <Button label="Heute" variant="secondary" onPress={() => setAnchor(todayYmd())} />
        {can('calendar', 'create') ? (
          <Button
            label="Neuer Termin"
            onPress={() =>
              router.push({
                pathname: '/calendar/edit',
                params: { date: ymdKey(mode === 'month' && anchor.day === 1 ? todayYmd() : anchor) },
              })
            }
          />
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
        {MODES.map((m) => (
          <Chip key={m.value} label={m.label} selected={mode === m.value} onPress={() => setMode(m.value)} />
        ))}
        <Chip label="Nur meine" selected={mine} onPress={() => setMine(!mine)} />
      </View>
      <ErrorBanner message={error} />

      {mode === 'month' ? (
        <MonthGrid
          anchor={anchor}
          byDay={byDay}
          onSelect={(d) => {
            setAnchor(d);
            setMode('day');
          }}
        />
      ) : (
        days.map((d) => {
          const list = byDay[ymdKey(d)] ?? [];
          if (mode === 'week' && list.length === 0) return null;
          return (
            <View key={ymdKey(d)} className="gap-2">
              <Text className="text-sm font-semibold text-light-textMuted dark:text-dark-textMuted">
                {WEEKDAYS_SHORT[(new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7]}, {d.day}.{d.month}.
              </Text>
              {list.length === 0 ? <EmptyState icon="calendar-clear-outline" text="Keine Termine" /> : null}
              {list.map((o) => (
                <OccurrenceRow key={`${o.event_id}-${o.start_at}`} o={o} />
              ))}
            </View>
          );
        })
      )}
      {mode === 'week' && items && days.every((d) => !(byDay[ymdKey(d)] ?? []).length) ? (
        <EmptyState icon="calendar-clear-outline" text="In dieser Woche stehen keine Termine an." />
      ) : null}
    </Screen>
  );
}
