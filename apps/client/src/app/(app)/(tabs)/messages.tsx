import type { Conversation } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { PresenceAvatar } from '@/components/PresenceAvatar';
import { Button, EmptyState, ErrorBanner, Icon, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { formatDateTime } from '@/lib/format';
import { useRealtimeEvent } from '@/lib/realtime';
import { useLatestRequest } from '@/lib/useLatest';
import { useConversationTitle } from '@/lib/chat';
import { TypingPreview } from '@/lib/presenceUi';
import { useThemeColors } from '@/theme/theme';

/** Übersicht der Unterhaltungen mit ungelesenen Nachrichten. */
export default function MessagesScreen() {
  const { can, user } = useAuth();
  const { byId } = useFamily();
  const { c } = useThemeColors();
  const titleOf = useConversationTitle();
  const [items, setItems] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useLatestRequest();

  const load = useCallback(() => {
    latest(api<Conversation[]>('/conversations'), setItems, (e) => setError(e.message));
  }, [latest]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'message' || e.type === 'read', load);

  if (!can('messages', 'read')) {
    return (
      <Screen>
        <EmptyState icon="lock-closed-outline" text="Für Familiennachrichten fehlt dir die Berechtigung." />
      </Screen>
    );
  }

  return (
    <Screen>
      {can('messages', 'create') ? <Button label="Neue Unterhaltung" onPress={() => router.push('/messages/new')} /> : null}
      <ErrorBanner message={error} />
      {items?.length === 0 ? <EmptyState icon="chatbubbles-outline" text="Noch keine Unterhaltungen." /> : null}
      {items?.map((conv) => {
        const other = conv.members.find((m) => m.user_id !== user?.id);
        const partner = !conv.is_group && other ? byId[other.user_id] : undefined;
        return (
          <Pressable
            key={conv.id}
            accessibilityRole="link"
            accessibilityLabel={`${titleOf(conv)}${conv.unread ? `, ${conv.unread} ungelesen` : ''}`}
            onPress={() => router.push({ pathname: '/messages/[id]', params: { id: conv.id } })}
            className="flex-row items-center gap-3 rounded-lg bg-light-surface p-3 dark:bg-dark-surface"
          >
            {partner ? (
              <PresenceAvatar user={partner} size={44} />
            ) : (
              <View className="h-11 w-11 items-center justify-center rounded-full bg-light-surfaceMuted dark:bg-dark-surfaceMuted">
                <Icon name="people" size={22} color={c.primary} />
              </View>
            )}
            <View className="flex-1">
              <Text className={`text-base text-light-text dark:text-dark-text ${conv.unread ? 'font-semibold' : ''}`}>{titleOf(conv)}</Text>
              <TypingPreview conversationId={conv.id} isGroup={conv.is_group} fallback={conv.last_message_preview ?? 'Noch keine Nachrichten'} />
            </View>
            <View className="items-end gap-1">
              {conv.last_message_at ? <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">{formatDateTime(conv.last_message_at)}</Text> : null}
              {conv.unread ? (
                <View className="min-w-6 items-center rounded-full bg-light-primary px-2 dark:bg-dark-primary">
                  <Text className="text-xs font-bold text-light-primaryText dark:text-dark-primaryText">{conv.unread}</Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </Screen>
  );
}
