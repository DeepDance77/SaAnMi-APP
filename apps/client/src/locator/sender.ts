import type { LocationPointIn } from '@saanmi/shared-types';

import { ApiError, api } from '@/lib/api';

/**
 * Warteschlange für Standortpunkte.
 * - Ohne Internet bleiben Punkte erhalten und werden später nachgereicht (in zeitlicher Reihenfolge,
 *   der Server erkennt Ankunft/Abfahrt dann mit dem richtigen Zeitpunkt).
 * - Antwortet der Server mit 409 (Freigabe pausiert/beendet), wird verworfen und gestoppt.
 */
export const MAX_QUEUE = 500;
const BATCH = 100;

export type FlushResult = 'ok' | 'empty' | 'offline' | 'stopped' | 'error';

export interface QueueStorage {
  load(): Promise<LocationPointIn[]>;
  save(points: LocationPointIn[]): Promise<void>;
}

export function memoryStorage(): QueueStorage {
  let data: LocationPointIn[] = [];
  return {
    load: async () => data,
    save: async (p) => {
      data = p;
    },
  };
}

export function createSender(storage: QueueStorage, post = defaultPost) {
  let flushing: Promise<FlushResult> | null = null;

  async function enqueue(points: LocationPointIn[]): Promise<number> {
    const current = await storage.load();
    const next = [...current, ...points]
      .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))
      .slice(-MAX_QUEUE); // bei sehr langer Unterbrechung: die ältesten verwerfen
    await storage.save(next);
    return next.length;
  }

  const key = (p: LocationPointIn) => `${p.recorded_at}|${p.latitude}|${p.longitude}`;

  /** Entfernt gesendete Punkte – neu hinzugekommene bleiben erhalten (gleichzeitiges Einreihen). */
  async function removeSent(batch: LocationPointIn[]) {
    const sent = new Set(batch.map(key));
    const current = await storage.load();
    await storage.save(current.filter((p) => !sent.has(key(p))));
  }

  async function doFlush(): Promise<FlushResult> {
    let queue = await storage.load();
    if (queue.length === 0) return 'empty';
    while (queue.length > 0) {
      const batch = queue.slice(0, BATCH);
      try {
        await post(batch);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          await storage.save([]);
          return 'stopped';
        }
        if (e instanceof ApiError && e.status === 422) {
          // ungültige Punkte nicht endlos wiederholen
          await removeSent(batch);
          queue = await storage.load();
          continue;
        }
        return e instanceof ApiError && e.status === undefined ? 'offline' : 'error';
      }
      await removeSent(batch);
      queue = await storage.load();
    }
    return 'ok';
  }

  let again = false;
  function flush(): Promise<FlushResult> {
    if (flushing) {
      // Läuft schon: danach noch einmal, damit neu eingereihte Punkte nicht liegen bleiben
      again = true;
      return flushing;
    }
    flushing = (async () => {
      let result = await doFlush();
      while (again && (result === 'ok' || result === 'empty')) {
        again = false;
        const next = await doFlush();
        result = next === 'empty' ? result : next;
      }
      again = false;
      return result;
    })().finally(() => {
      flushing = null;
    });
    return flushing;
  }

  return { enqueue, flush, pending: async () => (await storage.load()).length };
}

async function defaultPost(points: LocationPointIn[]): Promise<void> {
  await api('/location/updates', { method: 'POST', json: { points } });
}

/** Entfernung in Metern (Haversine). */
export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Energiesparen im Vordergrund: nur senden, wenn sich etwas Relevantes geändert hat. */
export function shouldSend(
  last: { latitude: number; longitude: number; accuracy_m: number; at: number } | null,
  next: { latitude: number; longitude: number; accuracy_m: number; at: number },
  minDistanceM = 25,
  maxIntervalMs = 120_000,
): boolean {
  if (!last) return true;
  if (next.at - last.at >= maxIntervalMs) return true;
  const moved = distanceM(last.latitude, last.longitude, next.latitude, next.longitude);
  if (moved >= Math.max(minDistanceM, next.accuracy_m)) return true;
  // deutlich genauere Messung am selben Ort
  return next.accuracy_m < last.accuracy_m / 2 && last.accuracy_m > 50;
}
