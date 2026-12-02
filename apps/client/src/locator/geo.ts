import type { UserPublic } from '@saanmi/shared-types';

/** Kartenstil: OpenFreeMap (kostenlos, ohne Schlüssel); über EXPO_PUBLIC_MAP_STYLE_URL änderbar. */
export const MAP_STYLE_URL = process.env.EXPO_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty';

/** Mitte Deutschlands, falls noch nichts auf der Karte ist. */
export const DEFAULT_CENTER = { latitude: 51.1657, longitude: 10.4515, zoom: 5 };

export interface MapMember {
  id: string;
  user: UserPublic;
  color: string;
  latitude: number;
  longitude: number;
  accuracy_m: number;
  stale: boolean;
  simulated: boolean;
}

export interface MapPlace {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  active: boolean;
}

export interface MapPick {
  latitude: number;
  longitude: number;
  radius_m: number;
}

export interface LocatorMapProps {
  members: MapMember[];
  places: MapPlace[];
  selectedId?: string | null;
  onSelectMember?: (id: string) => void;
  /** Klick/Tippen auf die Karte (z. B. Ort setzen) */
  onPressMap?: (latitude: number, longitude: number) => void;
  /** Vorschau eines Ortes beim Anlegen/Bearbeiten */
  pick?: MapPick | null;
  height?: number;
}

type Polygon = { type: 'Polygon'; coordinates: [number, number][][] };
export interface CircleFeature {
  type: 'Feature';
  properties: { kind: 'accuracy' | 'place' | 'pick'; color: string; id: string };
  geometry: Polygon;
}

/** Kreis als Polygon (für Genauigkeit und Ortsradius). */
export function circlePolygon(latitude: number, longitude: number, radiusM: number, steps = 48): Polygon {
  const coords: [number, number][] = [];
  const latR = (latitude * Math.PI) / 180;
  const dLat = radiusM / 111_320;
  const dLon = radiusM / (111_320 * Math.max(Math.cos(latR), 1e-6));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    coords.push([longitude + dLon * Math.cos(a), latitude + dLat * Math.sin(a)]);
  }
  return { type: 'Polygon', coordinates: [coords] };
}

export function circleFeatures(
  members: MapMember[],
  places: MapPlace[],
  pick: MapPick | null | undefined,
  placeColor: string,
): { type: 'FeatureCollection'; features: CircleFeature[] } {
  const features: CircleFeature[] = [];
  for (const p of places) {
    if (!p.active) continue;
    features.push({
      type: 'Feature',
      properties: { kind: 'place', color: placeColor, id: p.id },
      geometry: circlePolygon(p.latitude, p.longitude, p.radius_m),
    });
  }
  for (const m of members) {
    features.push({
      type: 'Feature',
      properties: { kind: 'accuracy', color: m.color, id: m.id },
      geometry: circlePolygon(m.latitude, m.longitude, Math.min(m.accuracy_m, 5000)),
    });
  }
  if (pick) {
    features.push({
      type: 'Feature',
      properties: { kind: 'pick', color: placeColor, id: 'pick' },
      geometry: circlePolygon(pick.latitude, pick.longitude, pick.radius_m),
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Kartenausschnitt, der alle Punkte enthält: [[west, süd], [ost, nord]] */
export function boundsOf(points: { latitude: number; longitude: number }[]): [[number, number], [number, number]] | null {
  if (points.length === 0) return null;
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const p of points) {
    w = Math.min(w, p.longitude);
    e = Math.max(e, p.longitude);
    s = Math.min(s, p.latitude);
    n = Math.max(n, p.latitude);
  }
  return [
    [w, s],
    [e, n],
  ];
}

export function initials(u: UserPublic): string {
  return `${u.first_name.charAt(0)}${u.last_name.charAt(0)}`.toUpperCase();
}

/** „gerade eben“, „vor 5 Min.“, „vor 2 Std.“, „vor 3 Tagen“ */
export function ageLabel(seconds: number): string {
  if (seconds < 60) return 'gerade eben';
  const min = Math.floor(seconds / 60);
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.floor(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'vor 1 Tag' : `vor ${d} Tagen`;
}

export function accuracyLabel(m: number): string {
  return m >= 1000 ? `± ${(m / 1000).toFixed(1).replace('.', ',')} km` : `± ${Math.round(m)} m`;
}
