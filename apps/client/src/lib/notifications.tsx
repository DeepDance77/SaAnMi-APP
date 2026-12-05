import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from '@/auth/AuthContext';

import { api } from './api';
import { routeForNotification } from './notificationRoute';
import type { PushState } from './push';
import { useRealtimeEvent } from './realtime';
import { registerForPush } from './push';

interface NotifyCtx {
  unread: number;
  unreadMessages: number;
  refresh: () => void;
  push: PushState | null;
  retryPush: () => void;
}

const Ctx = createContext<NotifyCtx>({ unread: 0, unreadMessages: 0, refresh: () => {}, push: null, retryPush: () => {} });

const POLL_MS = 60_000;

/** Zähler ungelesener Meldungen (alle 60 s und beim Zurückkehren in die App) + Push-Registrierung. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user, can } = useAuth();
  const [unread, setUnread] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const canMessages = can('messages', 'read');
  const [push, setPush] = useState<PushState | null>(null);
  const userId = user?.id;

  const refresh = useCallback(() => {
    if (!userId) return;
    api<{ unread: number }>('/notifications/unread-count')
      .then((r) => setUnread(r.unread))
      .catch(() => {});
    if (canMessages) {
      api<{ unread: number }>('/conversations/unread-count')
        .then((r) => setUnreadMessages(r.unread))
        .catch(() => {});
    }
  }, [userId, canMessages]);

  // Neue Nachrichten/Lesestatus in Echtzeit -> Zähler aktualisieren
  useRealtimeEvent((e) => e.type === 'message' || e.type === 'read' || e.type === 'notification', refresh);

  const retryPush = useCallback(() => {
    registerForPush().then(setPush);
  }, []);

  // Push-Meldung angetippt -> passende Seite öffnen (auch wenn die App dadurch erst startet)
  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    const openFrom = (r: Notifications.NotificationResponse | null) => {
      if (!r) return;
      const data = r.notification.request.content.data as Record<string, unknown>;
      const nid = typeof data?.notification_id === 'string' ? data.notification_id : null;
      if (nid) api(`/notifications/${nid}/read`, { method: 'POST' }).catch(() => {});
      const target = routeForNotification(data);
      if (target) router.push(target);
    };
    openFrom(Notifications.getLastNotificationResponse());
    const sub = Notifications.addNotificationResponseReceivedListener(openFrom);
    return () => sub.remove();
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    refresh();
    retryPush();
    const t = setInterval(refresh, POLL_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [userId, refresh, retryPush]);

  const value = useMemo(
    () => ({ unread, unreadMessages, refresh, push, retryPush }),
    [unread, unreadMessages, refresh, push, retryPush],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useNotifications = () => useContext(Ctx);
export const useUnreadMessages = () => useContext(Ctx).unreadMessages;
