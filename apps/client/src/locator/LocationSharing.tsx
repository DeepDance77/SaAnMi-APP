import type { LocationSettingsOut } from '@saanmi/shared-types';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { api } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';

import { getTrackingState, setOnServerStopped, startTracking, stopTracking, subscribeTracking } from './tracking';
import type { TrackingState } from './tracking';

interface Ctx {
  settings: LocationSettingsOut | null;
  tracking: TrackingState;
  reload: () => Promise<void>;
  update: (patch: Record<string, unknown>) => Promise<LocationSettingsOut>;
}

const SharingCtx = createContext<Ctx>({
  settings: null,
  tracking: getTrackingState(),
  reload: async () => {},
  update: async () => {
    throw new Error('kein Provider');
  },
});

/**
 * Steuert die eigene Standortübertragung nach der Einstellung im Backend:
 * Freigabe „an“ → Ortung starten, sonst stoppen. Reagiert auf Änderungen von anderen Geräten
 * (Echtzeit) und darauf, dass der Server die Annahme verweigert (Pause/Ende).
 */
export function LocationSharingProvider({ children }: { children: ReactNode }) {
  const { can, user } = useAuth();
  const allowed = can('locator', 'read');
  const [settings, setSettings] = useState<LocationSettingsOut | null>(null);
  const [tracking, setTracking] = useState<TrackingState>(getTrackingState());

  useEffect(() => subscribeTracking(setTracking), []);

  const reload = useCallback(async () => {
    if (!allowed) return;
    try {
      const next = await api<LocationSettingsOut>('/location/settings');
      // Nur bei echter Änderung neu setzen (das Echtzeit-Ereignis kommt auch nach eigenen Standortpunkten)
      setSettings((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      // offline: letzte bekannte Einstellung behalten
    }
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    api<LocationSettingsOut>('/location/settings')
      .then((next) => {
        if (!cancelled) setSettings(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [allowed]);

  useEffect(() => {
    setOnServerStopped(() => void reload());
    return () => setOnServerStopped(null);
  }, [reload]);

  // Ortung nur bei aktiver Freigabe
  useEffect(() => {
    if (!settings) return;
    if (settings.sharing === 'on') void startTracking({ battery: settings.share_battery });
    else void stopTracking();
  }, [settings]);

  // Beim Abmelden immer stoppen
  useEffect(
    () => () => {
      void stopTracking();
    },
    [],
  );

  useRealtimeEvent((e) => e.type === 'location' && e.user_id === user?.id, () => void reload());

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reload();
    });
    return () => sub.remove();
  }, [reload]);

  const update = useCallback(async (patch: Record<string, unknown>) => {
    const next = await api<LocationSettingsOut>('/location/settings', { method: 'PUT', json: patch });
    setSettings(next);
    return next;
  }, []);

  const value = useMemo(() => ({ settings, tracking, reload, update }), [settings, tracking, reload, update]);
  return <SharingCtx.Provider value={value}>{children}</SharingCtx.Provider>;
}

export const useLocationSharing = () => useContext(SharingCtx);
