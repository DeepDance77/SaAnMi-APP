import type { RealtimeEvent } from '@saanmi/shared-types';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from '@/auth/AuthContext';

import { getAccessToken, getApiBaseUrl, refreshSession } from './api';

/** Ereignisse, die an die Bildschirme weitergegeben werden (siehe docs/API.md). */
const EVENT_TYPES = new Set<string>([
  'shopping',
  'message',
  'read',
  'notification',
  'trip',
  'document',
  'gallery',
  'wishlist',
  'meals',
  'board',
  'budget',
  'family_logo',
  'presence',
  'typing',
]);

type Listener = (e: RealtimeEvent) => void;

interface RealtimeCtx {
  connected: boolean;
  subscribe: (listener: Listener) => () => void;
  /** Nachricht an den Server (z. B. „schreibt …“); ohne Verbindung: false */
  send: (msg: Record<string, unknown>) => boolean;
}

const Ctx = createContext<RealtimeCtx>({ connected: false, subscribe: () => () => {}, send: () => false });

/** Ist die App gerade im Vordergrund? (bestimmt „online“) */
function appActive(): boolean {
  if (Platform.OS === 'web') return typeof document === 'undefined' || document.visibilityState !== 'hidden';
  return AppState.currentState === 'active';
}

/** WebSocket-Adresse aus der API-Adresse ableiten (http -> ws, https -> wss, relativ -> gleicher Host). */
export function wsUrl(apiBase = getApiBaseUrl(), location?: { protocol: string; host: string }): string {
  if (apiBase.startsWith('http')) return `${apiBase.replace(/^http/, 'ws')}/v1/ws`;
  const loc = location ?? (typeof window !== 'undefined' ? window.location : { protocol: 'http:', host: 'localhost' });
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${loc.host}${apiBase}/v1/ws`;
}

/**
 * Echtzeitverbindung: meldet sich mit dem Access-Token an, verbindet sich bei
 * Abbruch mit wachsender Wartezeit neu (1 s … 30 s) und sendet alle 25 s ein Ping.
 * Fällt die Verbindung aus, laden die Bildschirme beim Öffnen trotzdem aktuelle Daten.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [connected, setConnected] = useState(false);
  const listeners = useRef(new Set<Listener>());
  const socket = useRef<WebSocket | null>(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;

    const connect = async () => {
      if (stopped) return;
      let token = getAccessToken();
      if (!token) {
        await refreshSession();
        token = getAccessToken();
      }
      if (!token || stopped) return schedule();
      ws = new WebSocket(wsUrl());
      ws.onopen = () => ws?.send(JSON.stringify({ type: 'auth', token }));
      ws.onmessage = (ev) => {
        let msg: { type?: string };
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.type === 'welcome') {
          attempt = 0;
          socket.current = ws;
          if (!appActive()) ws?.send(JSON.stringify({ type: 'presence', active: false }));
          setConnected(true);
          pingTimer = setInterval(() => ws?.readyState === 1 && ws.send('ping'), 25000);
          return;
        }
        if (msg.type && EVENT_TYPES.has(msg.type)) {
          listeners.current.forEach((l) => l(msg as RealtimeEvent));
        }
      };
      ws.onclose = (ev) => {
        if (socket.current === ws) socket.current = null;
        setConnected(false);
        clearInterval(pingTimer);
        if (ev.code === 4401) refreshSession(); // Token abgelaufen -> erneuern, dann neu verbinden
        schedule();
      };
      ws.onerror = () => ws?.close();
    };

    const schedule = () => {
      if (stopped) return;
      attempt += 1;
      retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(attempt, 5)));
    };

    connect();
    const report = (active: boolean) => {
      if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'presence', active }));
    };
    const sub =
      Platform.OS === 'web'
        ? null
        : AppState.addEventListener('change', (s) => {
            report(s === 'active');
            if (s === 'active' && (!ws || ws.readyState > 1)) {
              clearTimeout(retryTimer);
              attempt = 0;
              connect();
            }
          });
    const onVisibility = () => report(appActive());
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      sub?.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      ws?.close();
      setConnected(false);
    };
  }, [userId]);

  const value = useMemo<RealtimeCtx>(
    () => ({
      connected,
      subscribe: (l) => {
        listeners.current.add(l);
        return () => listeners.current.delete(l);
      },
      send: (msg) => {
        const ws = socket.current;
        if (!ws || ws.readyState !== 1) return false;
        ws.send(JSON.stringify(msg));
        return true;
      },
    }),
    [connected],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useRealtime = () => useContext(Ctx);

/** Ruft `onEvent` für passende Echtzeit-Ereignisse auf. */
export function useRealtimeEvent(filter: (e: RealtimeEvent) => boolean, onEvent: () => void) {
  const { subscribe } = useRealtime();
  const ref = useRef({ filter, onEvent });
  useEffect(() => {
    ref.current = { filter, onEvent };
  });
  useEffect(() => subscribe((e) => ref.current.filter(e) && ref.current.onEvent()), [subscribe]);
}

/** Wie useRealtimeEvent, aber mit dem Ereignis selbst (z. B. Online-Status, „schreibt …“). */
export function useRealtimeListener(onEvent: (e: RealtimeEvent) => void) {
  const { subscribe } = useRealtime();
  const ref = useRef(onEvent);
  useEffect(() => {
    ref.current = onEvent;
  });
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}
