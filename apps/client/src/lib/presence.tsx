import type { PresenceEntry, RealtimeEvent } from '@saanmi/shared-types';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useAuth } from '@/auth/AuthContext';

import { api } from './api';
import { berlinParts, dayKey, timeText } from './berlin';
import { useRealtime, useRealtimeListener } from './realtime';

/** So lange gilt „schreibt …“ nach dem letzten Tastendruck des anderen. */
export const TYPING_SHOW_MS = 6000;
/** So oft melden wir selbst „schreibt …“ höchstens (Server drosselt ebenfalls). */
export const TYPING_SEND_MS = 2500;

interface PresenceCtx {
  byUser: Record<string, PresenceEntry>;
  /** conversation_id -> user_id -> Zeitpunkt (ms) des letzten „schreibt …“ */
  typing: Record<string, Record<string, number>>;
  now: number;
}

const Ctx = createContext<PresenceCtx>({ byUser: {}, typing: {}, now: 0 });

/** Online-Status der Familie und „schreibt …“, live über den WebSocket. */
export function PresenceProvider({ children }: { children: ReactNode }) {
  const { can, user } = useAuth();
  const { connected } = useRealtime();
  const [byUser, setByUser] = useState<Record<string, PresenceEntry>>({});
  const [typing, setTyping] = useState<Record<string, Record<string, number>>>({});
  const [now, setNow] = useState(() => Date.now());
  const allowed = !!user && can('users', 'read');

  useEffect(() => {
    if (!allowed || !connected) return;
    api<PresenceEntry[]>('/presence')
      .then((list) => setByUser(Object.fromEntries(list.map((p) => [p.user_id, p]))))
      .catch(() => {});
  }, [allowed, connected]);

  useRealtimeListener((e: RealtimeEvent) => {
    if (e.type === 'presence') {
      setByUser((m) => ({ ...m, [e.user_id]: { user_id: e.user_id, online: e.online, last_seen_at: e.last_seen_at } }));
      if (!e.online) {
        // wer offline geht, schreibt auch nicht mehr
        setTyping((t) => {
          const next = { ...t };
          for (const conv of Object.keys(next)) {
            if (next[conv][e.user_id]) next[conv] = { ...next[conv], [e.user_id]: 0 };
          }
          return next;
        });
      }
    } else if (e.type === 'typing') {
      setTyping((t) => ({ ...t, [e.conversation_id]: { ...t[e.conversation_id], [e.user_id]: Date.now() } }));
      setNow(Date.now());
    } else if (e.type === 'message') {
      // Nachricht ist da -> „schreibt …“ endet (Absender unbekannt: alle dieser Unterhaltung)
      setTyping((t) => ({ ...t, [e.conversation_id]: {} }));
    }
  });

  // „schreibt …“ und „zuletzt online“ altern lassen
  const anyTyping = Object.values(typing).some((u) => Object.values(u).some((ts) => ts > now - TYPING_SHOW_MS));
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), anyTyping ? 1000 : 30000);
    return () => clearInterval(id);
  }, [anyTyping]);

  const value = useMemo(() => ({ byUser, typing, now }), [byUser, typing, now]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePresence(userId: string | undefined | null): PresenceEntry | undefined {
  const { byUser } = useContext(Ctx);
  return userId ? byUser[userId] : undefined;
}

/** Wer schreibt gerade in dieser Unterhaltung? (ohne mich) */
export function useTypingIn(conversationId: string | undefined): string[] {
  const { typing, now } = useContext(Ctx);
  const { user } = useAuth();
  if (!conversationId) return [];
  return typingUsers(typing[conversationId], now, user?.id);
}

export function typingUsers(entries: Record<string, number> | undefined, now: number, me?: string): string[] {
  return Object.entries(entries ?? {})
    .filter(([uid, ts]) => uid !== me && ts > now - TYPING_SHOW_MS)
    .map(([uid]) => uid);
}

/** „schreibt …“ melden – höchstens alle TYPING_SEND_MS. */
export function useSendTyping(conversationId: string | undefined) {
  const { send } = useRealtime();
  const last = useRef(0);
  return useCallback(() => {
    if (!conversationId) return;
    const t = Date.now();
    if (t - last.current < TYPING_SEND_MS) return;
    last.current = t;
    send({ type: 'typing', conversation_id: conversationId });
  }, [conversationId, send]);
}

/** „online“, „zuletzt online heute um 14:03“, „… gestern um …“, „… am 03.12. um …“; sonst null. */
export function presenceText(p: PresenceEntry | undefined, now: Date = new Date()): string | null {
  if (!p) return null;
  if (p.online) return 'online';
  if (!p.last_seen_at) return null;
  const seen = new Date(p.last_seen_at);
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 24 * 3600 * 1000));
  const day = dayKey(seen);
  const time = timeText(seen);
  if (day === today) return `zuletzt online heute um ${time}`;
  if (day === yesterday) return `zuletzt online gestern um ${time}`;
  const d = berlinParts(seen);
  return `zuletzt online am ${String(d.day).padStart(2, '0')}.${String(d.month).padStart(2, '0')}. um ${time}`;
}

/** Text für „schreibt …“ in einer Unterhaltung. */
export function typingText(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} schreibt …`;
  if (names.length === 2) return `${names[0]} und ${names[1]} schreiben …`;
  return 'Mehrere schreiben …';
}
