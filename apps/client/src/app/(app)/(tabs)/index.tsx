import { columnsFor } from '@saanmi/design-system';
import type {
  AppNotification,
  BoardPostOut,
  BudgetBook,
  BudgetSummary,
  CalendarOccurrence,
  Conversation,
  FamilyMemberLocation,
  MealPlanEntry,
  ShoppingListSummary,
  Task,
} from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AppUpdateBanner } from '@/components/AndroidApp';
import { Avatar } from '@/components/Avatar';
import { FamilyLogo } from '@/components/FamilyLogo';
import { EmptyState, Icon, IconButton, Muted, Screen, Title } from '@/components/ui';
import type { DashboardData } from '@/dashboard/WidgetCard';
import { WidgetCard } from '@/dashboard/WidgetCard';
import { visibleWidgets } from '@/dashboard/widgets';
import { api } from '@/lib/api';
import { dayKey } from '@/lib/berlin';
import { greeting, todayLabel } from '@/lib/format';
import { useFamily } from '@/lib/family';
import { useNotifications } from '@/lib/notifications';
import { useRealtimeEvent } from '@/lib/realtime';
import { useThemeColors } from '@/theme/theme';

/** Familien-Dashboard: persönliche Begrüßung und anpassbare Kacheln je Berechtigung. */
export default function DashboardScreen() {
  const { user, can } = useAuth();
  const { members } = useFamily();
  const { unread, refresh } = useNotifications();
  const { c } = useThemeColors();
  const { width } = useWindowDimensions();
  const [data, setData] = useState<Omit<DashboardData, 'family'>>({
    upcoming: null,
    myTasks: null,
    dueSoon: null,
    notifications: null,
    shopping: null,
    conversations: null,
    locations: null,
    board: null,
    meals: null,
    budget: null,
  });
  const widgetsKey = (user?.settings.dashboard_widgets ?? []).join(',');

  const load = useCallback(() => {
    if (!user) return;
    const ids = visibleWidgets(user.settings.dashboard_widgets, can);
    const now = new Date();
    const set = <K extends keyof typeof data>(k: K) => (v: (typeof data)[K]) => setData((d) => ({ ...d, [k]: v }));
    const empty = <T,>(): T[] => [];
    if (ids.includes('calendar')) {
      const end = new Date(now.getTime() + 14 * 86400000).toISOString();
      api<CalendarOccurrence[]>(`/calendar/occurrences?start=${encodeURIComponent(now.toISOString())}&end=${encodeURIComponent(end)}`)
        .then(set('upcoming'))
        .catch(() => set('upcoming')(empty()));
    }
    if (ids.includes('tasks')) {
      api<Task[]>('/tasks?status=open&mine=true').then(set('myTasks')).catch(() => set('myTasks')(empty()));
    }
    if (ids.includes('reminders')) {
      const limit = now.getTime() + 7 * 86400000;
      api<Task[]>('/tasks?status=open')
        .then((t) => set('dueSoon')(t.filter((x) => x.due_at && new Date(x.due_at).getTime() <= limit)))
        .catch(() => set('dueSoon')(empty()));
    }
    if (ids.includes('notifications')) {
      api<AppNotification[]>('/notifications?unread_only=true&limit=10')
        .then(set('notifications'))
        .catch(() => set('notifications')(empty()));
    }
    if (ids.includes('shopping')) {
      api<ShoppingListSummary[]>('/shopping/lists').then(set('shopping')).catch(() => set('shopping')(empty()));
    }
    if (ids.includes('locator')) {
      api<FamilyMemberLocation[]>('/location/family').then(set('locations')).catch(() => set('locations')(empty()));
    }
    if (ids.includes('board')) {
      api<BoardPostOut[]>('/board?limit=3').then(set('board')).catch(() => set('board')(empty()));
    }
    if (ids.includes('meals')) {
      api<MealPlanEntry[]>(`/meals/plan?start=${dayKey(now)}&days=2`).then(set('meals')).catch(() => set('meals')(empty()));
    }
    if (ids.includes('budget')) {
      api<BudgetBook[]>('/budget/books')
        .then(async (books) => {
          if (!books.length) return set('budget')({ name: null, summary: null });
          const summary = await api<BudgetSummary>(`/budget/books/${books[0].id}/summary`);
          set('budget')({ name: books[0].name, summary });
        })
        .catch(() => set('budget')({ name: null, summary: null }));
    }
    if (ids.includes('messages')) {
      api<Conversation[]>('/conversations').then(set('conversations')).catch(() => set('conversations')(empty()));
    }
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, widgetsKey, can, refresh]);
  useFocusEffect(load);
  // Echtzeit: Einkauf, Nachrichten und Standorte auf dem Dashboard aktuell halten
  useRealtimeEvent((e) => ['shopping', 'message', 'location', 'board', 'meals', 'budget'].includes(e.type), load);

  if (!user) return null;
  const widgets = visibleWidgets(user.settings.dashboard_widgets, can);
  const columns = columnsFor(width);
  const basis = `${100 / columns}%` as const;

  return (
    <Screen wide>
      <FamilyLogo width={Math.min(width - 32, 380)} />
      <View className="flex-row items-center gap-3">
        <Avatar user={user} size={56} />
        <View className="flex-1">
          <Title>
            {greeting()}, {user.first_name}!
          </Title>
          <Muted>{todayLabel()}</Muted>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={unread ? `Benachrichtigungen, ${unread} ungelesen` : 'Benachrichtigungen'}
          onPress={() => router.push('/notifications')}
          className="h-10 w-10 items-center justify-center"
        >
          <Icon name={unread ? 'notifications' : 'notifications-outline'} size={24} color={c.text} />
          {unread ? (
            <View testID="unread-badge" className="absolute right-0 top-0 min-w-5 items-center rounded-full bg-light-danger px-1 dark:bg-dark-danger">
              <Text className="text-xs font-bold text-white">{unread > 99 ? '99+' : unread}</Text>
            </View>
          ) : null}
        </Pressable>
        <IconButton icon="options" label="Startseite anpassen" onPress={() => router.push('/dashboard-edit')} />
      </View>
      <AppUpdateBanner />

      {widgets.length === 0 ? (
        <EmptyState icon="grid-outline" text="Keine Kacheln ausgewählt. Tippe oben rechts auf „Startseite anpassen“." />
      ) : (
        <View className="-m-2 flex-row flex-wrap">
          {widgets.map((id) => (
            <View key={id} style={{ width: basis }} className="p-2">
              <WidgetCard id={id} data={{ ...data, family: can('users', 'read') ? members : null }} />
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}
