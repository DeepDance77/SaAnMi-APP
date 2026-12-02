/**
 * Standortübertragung auf iOS und Android.
 *
 * - Hintergrund (falls „Immer erlauben“): expo-location + TaskManager. Android zeigt dabei
 *   eine dauerhafte Benachrichtigung, iOS den blauen Standortindikator: keine heimliche Ortung.
 * - Energiesparend: ausgewogene Genauigkeit, erst ab 50 m Bewegung, gebündelte Übertragung,
 *   automatische Pause bei Stillstand (iOS).
 * - Zusätzlich überwacht das Betriebssystem die eigenen Favoritenorte (Geofencing) und weckt
 *   die App beim Betreten/Verlassen; der Server bestätigt die Ankunft/Abfahrt mit einer Messung.
 * - Ohne Internet werden Punkte in einer Datei gesammelt und später nachgereicht.
 */
import type { LocationPointIn } from '@saanmi/shared-types';
import * as Battery from 'expo-battery';
import { File, Paths } from 'expo-file-system';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { api } from '@/lib/api';

import { createSender } from './sender';
import type { FlushResult, QueueStorage } from './sender';
import { setTrackingState } from './state';
import type { TrackingOptions } from './state';

export { getTrackingState, subscribeTracking } from './state';
export type { TrackingState } from './state';

export const BACKGROUND_SUPPORTED = true;
export const LOCATION_TASK = 'saanmi-location-updates';
export const GEOFENCE_TASK = 'saanmi-geofences';
const MAX_OS_REGIONS = 20; // Grenze von iOS

function jsonFile(name: string) {
  return new File(Paths.document, name);
}

const fileStorage: QueueStorage = {
  async load() {
    try {
      const f = jsonFile('saanmi-location-queue.json');
      if (!f.exists) return [];
      return JSON.parse(await f.text()) as LocationPointIn[];
    } catch {
      return [];
    }
  },
  async save(points) {
    try {
      const f = jsonFile('saanmi-location-queue.json');
      if (points.length === 0) {
        if (f.exists) f.delete();
        return;
      }
      if (!f.exists) f.create();
      await f.write(JSON.stringify(points));
    } catch {
      // Speicher voll o. Ä.: Punkte gehen verloren, aber die App läuft weiter
    }
  },
};

const sender = createSender(fileStorage);
let options: TrackingOptions = { battery: false };
let foregroundSub: Location.LocationSubscription | null = null;
let onStopped: (() => void) | null = null;

export function setOnServerStopped(cb: (() => void) | null) {
  onStopped = cb;
}

async function loadOptions(): Promise<TrackingOptions> {
  try {
    const f = jsonFile('saanmi-location-options.json');
    if (f.exists) options = JSON.parse(await f.text()) as TrackingOptions;
  } catch {
    // Standardwerte
  }
  return options;
}

async function saveOptions(o: TrackingOptions) {
  options = o;
  try {
    const f = jsonFile('saanmi-location-options.json');
    if (!f.exists) f.create();
    await f.write(JSON.stringify(o));
  } catch {
    // ignorieren
  }
}

async function batteryInfo(): Promise<Pick<LocationPointIn, 'battery_level' | 'battery_charging'>> {
  if (!options.battery) return {};
  try {
    const [level, st] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
    return {
      battery_level: level >= 0 ? level : null,
      battery_charging: st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL,
    };
  } catch {
    return {};
  }
}

function toPoint(loc: Location.LocationObject): LocationPointIn {
  const c = loc.coords;
  return {
    latitude: c.latitude,
    longitude: c.longitude,
    accuracy_m: Math.max(1, c.accuracy ?? 100),
    recorded_at: new Date(loc.timestamp).toISOString(),
    source: 'gps',
    // Android meldet Positionen aus „Standort simulieren“-Apps: nie als echtes GPS ausgeben
    mocked: loc.mocked === true,
    speed_mps: c.speed != null && c.speed >= 0 ? c.speed : null,
    heading: c.heading != null && c.heading >= 0 ? c.heading : null,
  };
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

async function submit(points: LocationPointIn[]) {
  if (points.length === 0) return;
  await loadOptions();
  const extra = await batteryInfo();
  const last = points.length - 1;
  await sender.enqueue(points.map((p, i) => (i === last ? { ...p, ...extra } : p)));
  await handleFlush(await sender.flush());
}

// ---- Hintergrundaufgaben: müssen beim App-Start auf oberster Ebene definiert sein
if (!TaskManager.isTaskDefined(LOCATION_TASK)) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
    if (error || !data?.locations) return;
    await submit(data.locations.map(toPoint));
  });
}

if (!TaskManager.isTaskDefined(GEOFENCE_TASK)) {
  TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(
    GEOFENCE_TASK,
    async ({ data, error }) => {
      if (error || !data?.region?.identifier) return;
      const trigger = data.eventType === Location.GeofencingEventType.Enter ? 'enter' : 'exit';
      try {
        // Das Betriebssystem meldet nur den Bereich; der Server bestätigt mit einer echten Messung
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        await submit([{ ...toPoint(loc), os_trigger: trigger, os_trigger_place_id: data.region.identifier }]);
      } catch {
        // GPS gerade nicht verfügbar: keine Behauptung, die nächste Messung entscheidet
      }
    },
  );
}

export async function startTracking(opts: TrackingOptions): Promise<void> {
  await saveOptions(opts);
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    setTrackingState({ active: false, mode: 'none', permission: 'denied', lastError: 'Standortzugriff nicht erlaubt' });
    return;
  }
  let bg: Location.PermissionResponse | null = null;
  try {
    bg = await Location.requestBackgroundPermissionsAsync();
  } catch {
    bg = null;
  }
  if (bg?.status === 'granted') {
    if (foregroundSub) {
      foregroundSub.remove();
      foregroundSub = null;
    }
    const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
    if (!running) {
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.Balanced,
        distanceInterval: 50,
        timeInterval: 60_000,
        deferredUpdatesDistance: 100,
        deferredUpdatesInterval: 60_000,
        pausesUpdatesAutomatically: true,
        activityType: Location.ActivityType.Other,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'SaAnMi teilt deinen Standort',
          notificationBody: 'Deine Familie sieht deinen Standort. Pausieren oder beenden in der App.',
          killServiceOnDestroy: false,
        },
      });
    }
    setTrackingState({ active: true, mode: 'background', permission: 'granted', lastError: null });
    await syncGeofences();
  } else {
    // Nur „Beim Verwenden der App“: Übertragung nur, solange die App offen ist
    if (!foregroundSub) {
      foregroundSub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 50, timeInterval: 60_000 },
        (loc) => {
          void submit([toPoint(loc)]);
        },
      );
    }
    setTrackingState({ active: true, mode: 'foreground', permission: 'foreground_only', lastError: null });
  }
  await handleFlush(await sender.flush());
}

export async function stopTracking(): Promise<void> {
  if (foregroundSub) {
    foregroundSub.remove();
    foregroundSub = null;
  }
  for (const task of [LOCATION_TASK, GEOFENCE_TASK]) {
    try {
      if (await TaskManager.isTaskRegisteredAsync(task)) {
        if (task === LOCATION_TASK) await Location.stopLocationUpdatesAsync(task);
        else await Location.stopGeofencingAsync(task);
      }
    } catch {
      // bereits gestoppt
    }
  }
  setTrackingState({ active: false, mode: 'none' });
}

export async function sendNow(): Promise<void> {
  try {
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    await submit([toPoint(loc)]);
  } catch {
    setTrackingState({ lastError: 'Standort gerade nicht verfügbar' });
  }
}

/** Eigene Favoritenorte beim Betriebssystem anmelden (iOS erlaubt höchstens 20 Bereiche). */
export async function syncGeofences(): Promise<void> {
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return;
    const places = await api<{ place_id: string; latitude: number; longitude: number; radius_m: number }[]>(
      '/location/geofences',
    );
    if (places.length === 0) {
      if (await TaskManager.isTaskRegisteredAsync(GEOFENCE_TASK)) await Location.stopGeofencingAsync(GEOFENCE_TASK);
      return;
    }
    await Location.startGeofencingAsync(
      GEOFENCE_TASK,
      places.slice(0, MAX_OS_REGIONS).map((p) => ({
        identifier: p.place_id,
        latitude: p.latitude,
        longitude: p.longitude,
        radius: p.radius_m,
        notifyOnEnter: true,
        notifyOnExit: true,
      })),
    );
  } catch {
    // Geofencing nicht verfügbar: Erkennung läuft weiter über normale Standortpunkte
  }
}
