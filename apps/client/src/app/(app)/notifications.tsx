import type { AppNotification } from '@saanmi/shared-types';
import { PUSH_STATUS_LABELS } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button, EmptyState, ErrorBanner, Icon, Muted, Screen } from '@/components/ui';
import type { IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useNotifications } from '@/lib/notifications';
import { useThemeColors } from '@/theme/theme';

const ICON: Record<string, IconName> = { calendar: 'calendar', tasks: 'checkbox', messages: 'chatbubbles' };

/** Benachrichtigungsverlauf mit ehrlichem Push-Status je Meldung. */
export default function NotificationsScreen() {
  const { refresh } = useNotifications();
  const { c } = useThemeColors();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<AppNotification[]>('/notifications?limit=100')
      .then(setItems)
      .catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(load);

  const open = async (n: AppNotification) => {
    if (!n.read_at) {
      await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
      refresh();
    }
    if (n.data.kind === 'event' && n.data.event_id) {
      router.push({ pathname: '/calendar/edit', params: { id: n.data.event_id } });
    } else if (n.data.kind === 'message' && n.data.conversation_id) {
      router.push({ pathname: '/messages/[id]', params: { id: String(n.data.conversation_id) } });
    } else if (n.data.kind === 'trip' && n.data.trip_id) {
      router.push({ pathname: '/trips/[id]', params: { id: n.data.trip_id } });
    } else if (n.data.kind === 'document' && n.data.document_id) {
      router.push({ pathname: '/documents/[id]', params: { id: n.data.document_id } });
    } else if (n.data.kind === 'gallery' && n.data.photo_id) {
      router.push({ pathname: '/gallery/photo', params: { id: n.data.photo_id } });
    } else if (n.data.kind === 'gallery' && n.data.album_id) {
      router.push({ pathname: '/gallery/[id]', params: { id: n.data.album_id } });
    } else if (n.data.kind === 'board' && n.data.post_id) {
      router.push({ pathname: '/board/[id]', params: { id: n.data.post_id } });
    } else if (n.data.kind === 'budget') {
      router.push('/budget');
    } else if (n.data.kind === 'locator') {
      router.push('/locator');
    } else if (n.data.kind === 'task' && n.data.task_id) {
      router.push({ pathname: '/tasks/edit', params: { id: n.data.task_id } });
    } else load();
  };

  const readAll = async () => {
    await api('/notifications/read-all', { method: 'POST' });
    refresh();
    load();
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      {items?.some((n) => !n.read_at) ? <Button label="Alle als gelesen markieren" variant="secondary" onPress={readAll} /> : null}
      {items?.length === 0 ? <EmptyState icon="notifications-off-outline" text="Noch keine Benachrichtigungen." /> : null}
      {items?.map((n) => (
        <Pressable
          key={n.id}
          testID={`notification-${n.id}`}
          accessibilityRole="link"
          accessibilityLabel={n.title}
          onPress={() => open(n)}
          className={`flex-row gap-3 rounded-md p-3 ${n.read_at ? 'bg-light-surface dark:bg-dark-surface' : 'border border-light-primary bg-light-surface dark:border-dark-primary dark:bg-dark-surface'}`}
        >
          <Icon name={ICON[n.category] ?? 'notifications'} size={22} color={n.read_at ? c.textMuted : c.primary} />
          <View className="flex-1 gap-0.5">
            <Text className={`text-base text-light-text dark:text-dark-text ${n.read_at ? '' : 'font-semibold'}`}>{n.title}</Text>
            {n.body ? <Text className="text-sm text-light-text dark:text-dark-text">{n.body}</Text> : null}
            <Muted>
              {formatDateTime(n.created_at)} · {PUSH_STATUS_LABELS[n.push.status]}
            </Muted>
          </View>
        </Pressable>
      ))}
    </Screen>
  );
}
