/**
 * Standortübertragung im Browser (Web-App).
 *
 * Browser erlauben keine Ortung im Hintergrund: Der Standort wird nur geteilt, solange
 * SaAnMi geöffnet ist. Das wird in der App deutlich angezeigt.
 */
import type { LocationPointIn } from '@saanmi/shared-types';

import { createSender, memoryStorage, shouldSend } from './sender';
import type { FlushResult } from './sender';
import { setTrackingState } from './state';
import type { TrackingOptions } from './state';

export { getTrackingState, subscribeTracking } from './state';
export type { TrackingState } from './state';

const sender = createSender(memoryStorage());
let watchId: number | null = null;
let last: { latitude: number; longitude: number; accuracy_m: number; at: number } | null = null;
let retryTimer: ReturnType<typeof setInterval> | null = null;
let latest: GeolocationPosition | null = null; // letzte Messung der laufenden Beobachtung
let onStopped: (() => void) | null = null;

export const BACKGROUND_SUPPORTED = false;

/** Wird aufgerufen, wenn der Server die Annahme verweigert (Freigabe pausiert/beendet). */
export function setOnServerStopped(cb: (() => void) | null) {
  onStopped = cb;
}

async function handleFlush(result: FlushResult) {
  const pending = await sender.pending();
  if (result === 'ok') setTrackingState({ lastSentAt: new Date().toISOString(), lastError: null, pending });
  else if (result === 'offline') setTrackingState({ lastError: 'Keine Verbindung – Standorte werden nachgereicht', pending });
  else if (result === 'stopped') {
    await stopTracking();
    onStopped?.();
  } else if (result === 'error') setTrackingState({ lastError: 'Standort konnte nicht gesendet werden', pending });
}

function toPoint(pos: GeolocationPosition): LocationPointIn {
  const c = pos.coords;
  return {
    latitude: c.latitude,
    longitude: c.longitude,
    accuracy_m: Math.max(1, c.accuracy || 1),
    recorded_at: new Date(pos.timestamp || Date.now()).toISOString(),
    source: 'browser',
    speed_mps: typeof c.speed === 'number' && !Number.isNaN(c.speed) ? c.speed : null,
    heading: typeof c.heading === 'number' && !Number.isNaN(c.heading) ? c.heading : null,
  };
}

async function onPosition(pos: GeolocationPosition, force = false) {
  const p = toPoint(pos);
  const next = { latitude: p.latitude, longitude: p.longitude, accuracy_m: p.accuracy_m, at: Date.now() };
  if (!force && !shouldSend(last, next)) return;
  last = next;
  await sender.enqueue([p]);
  await handleFlush(await sender.flush());
}

function geo(): Geolocation | null {
  return typeof navigator !== 'undefined' && navigator.geolocation ? navigator.geolocation : null;
}

export async function startTracking(_opts: TrackingOptions): Promise<void> {
  const g = geo();
  if (!g) {
    setTrackingState({ active: false, mode: 'none', permission: 'unavailable' });
    return;
  }
  if (watchId !== null) return;
  setTrackingState({ active: true, mode: 'foreground' });
  watchId = g.watchPosition(
    (pos) => {
      latest = pos;
      setTrackingState({ permission: 'foreground_only', lastError: null });
      void onPosition(pos);
    },
    (err) => {
      if (err.code === err.PERMISSION_DENIED) {
        setTrackingState({ permission: 'denied', active: false, lastError: 'Standortzugriff im Browser verweigert' });
        if (watchId !== null) g.clearWatch(watchId);
        watchId = null;
      } else {
        // GPS-Ausfall oder Zeitüberschreitung: nichts behaupten, später erneut
        setTrackingState({ lastError: 'Standort gerade nicht verfügbar' });
      }
    },
    { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
  );
  retryTimer = setInterval(() => {
    void sender.flush().then(handleFlush);
  }, 60_000);
}

export async function stopTracking(): Promise<void> {
  const g = geo();
  if (g && watchId !== null) g.clearWatch(watchId);
  watchId = null;
  last = null;
  latest = null;
  if (retryTimer) clearInterval(retryTimer);
  retryTimer = null;
  setTrackingState({ active: false, mode: 'none' });
}

/**
 * „Jetzt aktualisieren“: die frischeste Messung sofort senden. Läuft die Beobachtung, wird deren
 * letzte Messung genommen (bis 30 s alt); sonst eine Einzelabfrage mit Zeitlimit.
 */
export function sendNow(): Promise<void> {
  const g = geo();
  if (!g) return Promise.resolve();
  if (watchId !== null && latest && Date.now() - latest.timestamp < 30_000) {
    return onPosition(latest, true);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      setTrackingState({ lastError: 'Standort gerade nicht verfügbar' });
      resolve();
    }, 20_000);
    g.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        void onPosition(pos, true).finally(resolve);
      },
      () => {
        clearTimeout(timer);
        setTrackingState({ lastError: 'Standort gerade nicht verfügbar' });
        resolve();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  });
}

/** Im Browser gibt es keine Geofence-Überwachung des Betriebssystems. */
export async function syncGeofences(): Promise<void> {}
