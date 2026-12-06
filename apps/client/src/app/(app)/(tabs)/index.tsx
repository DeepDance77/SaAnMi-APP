import type {
  AppNotification,
  BoardPostOut,
  CalendarOccurrence,
  Conversation,
  MealPlanEntry,
  ShoppingItem,
  Store,
  Task,
  TripOut,
  WishlistOut,
} from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AppUpdateBanner } from '@/components/AndroidApp';
import { Avatar } from '@/components/Avatar';
import { FamilyLogo } from '@/components/FamilyLogo';
import { EmptyState, Icon, IconButton, Muted, Screen, Title } from '@/components/ui';
import type { DashboardData } from '@/dashboard/WidgetCard';
import { WidgetCard, countsOf } from '@/dashboard/WidgetCard';
import { hasContent, visibleWidgets } from '@/dashboard/widgets';
import { api } from '@/lib/api';
import { dayKey } from '@/lib/berlin';
import { greeting, todayLabel } from '@/lib/format';
import { useFamily } from '@/lib/family';
import { logoWidth, useResponsiveLayout } from '@/lib/layout';
import { useNotifications } from '@/lib/notifications';
import { useRealtimeEvent } from '@/lib/realtime';
import { useThemeColors } from '@/theme/theme';

/** Familien-Dashboard: persönliche Begrüßung und anpassbare Kacheln je Berechtigung. */
export default function DashboardScreen() {
  const { user, can } = useAuth();
  const { members } = useFamily();
  const { unread, refresh } = useNotifications();
  const { c } = useThemeColors();
  const { width, columns } = useResponsiveLayout();
  const [data, setData] = useState<Omit<DashboardData, 'family'>>({
    upcoming: null,
    myTasks: null,
    dueSoon: null,
    notifications: null,
    shopping: null,
    conversations: null,
    board: null,
    meals: null,
    trips: null,
    wishlists: null,
  });
  const widgetsKey = (user?.settings.dashboard_widgets ?? []).join(',');

  const load = useCallback(() => {
    if (!user) return;
    const ids = visibleWidgets(user.settings.dashboard_widgets, can);
    const now = new Date();
    const set =
      <K extends keyof typeof data>(k: K) =>
      (v: (typeof data)[K]) =>
        setData((d) => ({ ...d, [k]: v }));
    const empty = <T,>(): T[] => [];
    if (ids.includes('calendar')) {
      const end = new Date(now.getTime() + 14 * 86400000).toISOString();
      api<CalendarOccurrence[]>(
        `/calendar/occurrences?start=${encodeURIComponent(now.toISOString())}&end=${encodeURIComponent(end)}`,
      )
        .then(set('upcoming'))
        .catch(() => set('upcoming')(empty()));
    }
    if (ids.includes('tasks')) {
      api<Task[]>('/tasks?status=open&mine=true')
        .then(set('myTasks'))
        .catch(() => set('myTasks')(empty()));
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
      Promise.all([api<ShoppingItem[]>('/shopping/items'), api<Store[]>('/shopping/stores')])
        .then(([items, stores]) => set('shopping')({ items, stores }))
        .catch(() => set('shopping')({ items: [], stores: [] }));
    }
    if (ids.includes('board')) {
      api<BoardPostOut[]>('/board?limit=3')
        .then(set('board'))
        .catch(() => set('board')(empty()));
    }
    if (ids.includes('meals')) {
      api<MealPlanEntry[]>(`/meals/plan?start=${dayKey(now)}&days=2`)
        .then(set('meals'))
        .catch(() => set('meals')(empty()));
    }
    if (ids.includes('messages')) {
      api<Conversation[]>('/conversations')
        .then(set('conversations'))
        .catch(() => set('conversations')(empty()));
    }
    if (ids.includes('trips')) {
      api<TripOut[]>('/trips')
        .then(set('trips'))
        .catch(() => set('trips')(empty()));
    }
    if (ids.includes('wishlists')) {
      api<WishlistOut[]>('/wishlists')
        .then(set('wishlists'))
        .catch(() => set('wishlists')(empty()));
    }
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, widgetsKey, can, refresh]);
  useFocusEffect(load);
  // Echtzeit: Kacheln aktuell halten (erscheinen/verschwinden je nach Inhalt)
  useRealtimeEvent(
    (e) => ['shopping', 'message', 'read', 'board', 'meals', 'trip', 'wishlist', 'notification'].includes(e.type),
    load,
  );

  if (!user) return null;
  const widgets = visibleWidgets(user.settings.dashboard_widgets, can);
  // Leere Kacheln ausblenden: erst zeigen, wenn im Bereich wirklich etwas ist
  const full: DashboardData = { ...data, family: can('users', 'read') ? members : null };
  const counts = countsOf(full);
  const shown = widgets.filter((id) => hasContent(id, counts) === true);
  const loading = widgets.some((id) => hasContent(id, counts) === null);
  const basis = `${100 / columns}%` as const;

  return (
    <Screen wide>
      <FamilyLogo width={logoWidth(width)} />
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
            <View
              testID="unread-badge"
              className="absolute right-0 top-0 min-w-5 items-center rounded-full bg-light-danger px-1 dark:bg-dark-danger"
            >
              <Text className="text-xs font-bold text-white">{unread > 99 ? '99+' : unread}</Text>
            </View>
          ) : null}
        </Pressable>
        <IconButton icon="options" label="Startseite anpassen" onPress={() => router.push('/dashboard-edit')} />
      </View>
      <AppUpdateBanner />

      {widgets.length === 0 ? (
        <EmptyState icon="grid-outline" text="Keine Kacheln ausgewählt. Tippe oben rechts auf „Startseite anpassen“." />
      ) : shown.length === 0 ? (
        loading ? (
          <EmptyState icon="hourglass-outline" text="Wird geladen …" />
        ) : (
          <EmptyState
            icon="sunny-outline"
            text="Gerade gibt es nichts Neues. Kacheln erscheinen, sobald in einem Bereich etwas los ist."
          />
        )
      ) : (
        <View className="-m-2 flex-row flex-wrap">
          {shown.map((id) => (
            <View key={id} style={{ width: basis }} className="p-2">
              <WidgetCard id={id} data={full} />
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}
