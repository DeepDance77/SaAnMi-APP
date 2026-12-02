import type { LocationPointIn } from '@saanmi/shared-types';

import { ApiError } from '@/lib/api';
import { accuracyLabel, ageLabel, boundsOf, circleFeatures, circlePolygon } from '@/locator/geo';
import { MAX_QUEUE, createSender, distanceM, memoryStorage, shouldSend } from '@/locator/sender';

const p = (sec: number, lat = 52.52): LocationPointIn => ({
  latitude: lat,
  longitude: 13.405,
  accuracy_m: 15,
  recorded_at: new Date(Date.UTC(2026, 11, 2, 7, 0, sec)).toISOString(),
  source: 'gps',
});

test('Warteschlange sendet in zeitlicher Reihenfolge und leert sich', async () => {
  const sent: LocationPointIn[][] = [];
  const s = createSender(memoryStorage(), async (b) => {
    sent.push(b);
  });
  await s.enqueue([p(30), p(10)]);
  await s.enqueue([p(20)]);
  expect(await s.flush()).toBe('ok');
  expect(sent[0].map((x) => x.recorded_at.slice(17, 19))).toEqual(['10', '20', '30']);
  expect(await s.pending()).toBe(0);
  expect(await s.flush()).toBe('empty');
});

test('Punkte, die während einer Übertragung hinzukommen, gehen nicht verloren', async () => {
  const sent: string[] = [];
  let release: () => void = () => {};
  let first = true;
  const s = createSender(memoryStorage(), async (b) => {
    if (first) {
      first = false;
      await new Promise<void>((r) => {
        release = r;
      });
    }
    sent.push(...b.map((x) => x.recorded_at.slice(17, 19)));
  });
  await s.enqueue([p(1)]);
  const running = s.flush();
  await Promise.resolve();
  await s.enqueue([p(2)]); // kommt während der laufenden Übertragung
  const second = s.flush();
  release();
  expect(await running).toBe('ok');
  expect(await second).toBe('ok');
  expect(sent).toEqual(['01', '02']);
  expect(await s.pending()).toBe(0);
});

test('Ohne Internet bleiben Punkte erhalten und werden später nachgereicht', async () => {
  let online = false;
  const sent: LocationPointIn[] = [];
  const s = createSender(memoryStorage(), async (b) => {
    if (!online) throw new ApiError('Server nicht erreichbar');
    sent.push(...b);
  });
  await s.enqueue([p(1), p(2)]);
  expect(await s.flush()).toBe('offline');
  expect(await s.pending()).toBe(2);
  online = true;
  expect(await s.flush()).toBe('ok');
  expect(sent).toHaveLength(2);
});

test('Server verweigert (Freigabe pausiert): Warteschlange wird verworfen', async () => {
  const s = createSender(memoryStorage(), async () => {
    throw new ApiError('Standortfreigabe ist pausiert.', 409);
  });
  await s.enqueue([p(1), p(2)]);
  expect(await s.flush()).toBe('stopped');
  expect(await s.pending()).toBe(0);
});

test('Ungültige Punkte blockieren die Warteschlange nicht; Obergrenze für lange Ausfälle', async () => {
  const s = createSender(memoryStorage(), async () => {
    throw new ApiError('ungültig', 422);
  });
  await s.enqueue([p(1)]);
  expect(await s.flush()).toBe('ok');
  expect(await s.pending()).toBe(0);

  const q = createSender(memoryStorage(), async () => {});
  await q.enqueue(Array.from({ length: MAX_QUEUE + 50 }, (_, i) => p(i % 60, 52 + i / 1e5)));
  expect(await q.pending()).toBe(MAX_QUEUE);
});

test('Energiesparen: nur bei Bewegung, deutlich besserer Genauigkeit oder nach 2 Minuten senden', () => {
  const base = { latitude: 52.52, longitude: 13.405, accuracy_m: 20, at: 0 };
  expect(shouldSend(null, base)).toBe(true);
  expect(shouldSend(base, { ...base, at: 30_000 })).toBe(false);
  expect(shouldSend(base, { ...base, latitude: 52.5203, at: 30_000 })).toBe(true); // ~33 m
  expect(shouldSend(base, { ...base, at: 120_000 })).toBe(true);
  // Bewegung kleiner als die Ungenauigkeit zählt nicht
  expect(shouldSend(base, { ...base, latitude: 52.5203, accuracy_m: 80, at: 30_000 })).toBe(false);
  expect(shouldSend({ ...base, accuracy_m: 200 }, { ...base, accuracy_m: 30, at: 10_000 })).toBe(true);
});

test('Kreise für Genauigkeit und Ortsradius haben den richtigen Radius', () => {
  const poly = circlePolygon(52.52, 13.405, 150);
  const ring = poly.coordinates[0];
  expect(ring[0]).toEqual(ring[ring.length - 1]);
  for (const [lon, lat] of ring) {
    expect(distanceM(52.52, 13.405, lat, lon)).toBeGreaterThan(145);
    expect(distanceM(52.52, 13.405, lat, lon)).toBeLessThan(155);
  }
  const fc = circleFeatures(
    [],
    [
      { id: 'a', name: 'Zuhause', latitude: 52.5, longitude: 13.4, radius_m: 100, active: true },
      { id: 'b', name: 'Alt', latitude: 52.5, longitude: 13.4, radius_m: 100, active: false },
    ],
    { latitude: 52.6, longitude: 13.5, radius_m: 200 },
    '#123456',
  );
  expect(fc.features.map((f) => f.properties.kind)).toEqual(['place', 'pick']); // deaktivierte Orte nicht
});

test('Anzeigen: Alter, Genauigkeit, Kartenausschnitt', () => {
  expect(ageLabel(20)).toBe('gerade eben');
  expect(ageLabel(5 * 60)).toBe('vor 5 Min.');
  expect(ageLabel(2 * 3600)).toBe('vor 2 Std.');
  expect(ageLabel(26 * 3600)).toBe('vor 1 Tag');
  expect(accuracyLabel(12.4)).toBe('± 12 m');
  expect(accuracyLabel(1500)).toBe('± 1,5 km');
  expect(boundsOf([])).toBeNull();
  expect(
    boundsOf([
      { latitude: 52, longitude: 13 },
      { latitude: 48, longitude: 11 },
    ]),
  ).toEqual([
    [11, 48],
    [13, 52],
  ]);
});

test('Kurzbefehl-Links werden zu vollständigen Adressen', () => {
  const { absoluteApiUrl } = require('@/lib/api');
  const path = '/api/v1/location/shortcut/abc/arrive';
  expect(absoluteApiUrl(path, 'https://familie.duckdns.org/api')).toBe('https://familie.duckdns.org/api/v1/location/shortcut/abc/arrive');
  expect(absoluteApiUrl(path, 'http://127.0.0.1:8000/api')).toBe('http://127.0.0.1:8000/api/v1/location/shortcut/abc/arrive');
});

test('Web-Push: öffentlicher Schlüssel wird korrekt dekodiert', () => {
  const { base64UrlToBytes } = require('@/lib/webpush');
  const bytes: Uint8Array = base64UrlToBytes('BPz-_w');
  expect(Array.from(bytes)).toEqual([0x04, 0xfc, 0xfe, 0xff]);
});
