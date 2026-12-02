import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/auth/AuthContext';

import { api } from './api';
import type { PushState } from './push';
import { registerForPush } from './push';

interface NotifyCtx {
  unread: number;
  refresh: () => void;
  push: PushState | null;
  retryPush: () => void;
}

const Ctx = createContext<NotifyCtx>({ unread: 0, refresh: () => {}, push: null, retryPush: () => {} });

const POLL_MS = 60_000;

/** Zähler ungelesener Meldungen (alle 60 s und beim Zurückkehren in die App) + Push-Registrierung. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [unread, setUnread] = useState(0);
  const [push, setPush] = useState<PushState | null>(null);
  const userId = user?.id;

  const refresh = useCallback(() => {
    if (!userId) return;
    api<{ unread: number }>('/notifications/unread-count')
      .then((r) => setUnread(r.unread))
      .catch(() => {});
  }, [userId]);

  const retryPush = useCallback(() => {
    registerForPush().then(setPush);
  }, []);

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

  const value = useMemo(() => ({ unread, refresh, push, retryPush }), [unread, refresh, push, retryPush]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useNotifications = () => useContext(Ctx);
