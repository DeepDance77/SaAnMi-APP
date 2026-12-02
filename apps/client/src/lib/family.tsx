import { memberColor } from '@saanmi/design-system';
import type { UserPublic } from '@saanmi/shared-types';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useAuth } from '@/auth/AuthContext';

import { api } from './api';

interface FamilyCtx {
  members: UserPublic[];
  byId: Record<string, UserPublic>;
  colorOf: (userId: string | null | undefined) => string;
  reload: () => void;
}

const Ctx = createContext<FamilyCtx>({ members: [], byId: {}, colorOf: () => memberColor(0), reload: () => {} });

/** Lädt die Familienmitglieder einmal für Kalender, Aufgaben und Dashboard. */
export function FamilyProvider({ children }: { children: ReactNode }) {
  const { can, user } = useAuth();
  const [members, setMembers] = useState<UserPublic[]>([]);
  const allowed = can('users', 'read');

  const reload = useCallback(() => {
    if (!allowed) {
      setMembers(user ? [user] : []);
      return;
    }
    api<UserPublic[]>('/users')
      .then(setMembers)
      .catch(() => setMembers(user ? [user] : []));
  }, [allowed, user]);

  useEffect(reload, [reload]);

  const value = useMemo<FamilyCtx>(() => {
    const byId = Object.fromEntries(members.map((m) => [m.id, m]));
    // Stabile Farbe je Person: Reihenfolge nach Anlage (ID-sortiert)
    const order = [...members].sort((a, b) => a.id.localeCompare(b.id)).map((m) => m.id);
    return {
      members,
      byId,
      colorOf: (id) => (id && order.includes(id) ? memberColor(order.indexOf(id)) : memberColor(0)),
      reload,
    };
  }, [members, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useFamily = () => useContext(Ctx);
