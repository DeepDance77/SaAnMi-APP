/**
 * Familienkarte im Browser (maplibre-gl, OpenStreetMap-Daten über OpenFreeMap).
 * Die Quellenangabe (© OpenMapTiles, © OpenStreetMap) blendet MapLibre aus dem Stil ein.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Text, View } from 'react-native';

import { apiBlob } from '@/lib/api';
import { useThemeColors } from '@/theme/theme';

import { DEFAULT_CENTER, MAP_STYLE_URL, boundsOf, circleFeatures, initials } from './geo';
import type { LocatorMapProps, MapMember } from './geo';

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

const avatarCache = new Map<string, Promise<string | null>>();

function avatarUrl(m: MapMember): Promise<string | null> {
  if (!m.user.has_avatar) return Promise.resolve(null);
  const key = `${m.user.id}:${m.user.avatar_version ?? 0}`;
  if (!avatarCache.has(key)) {
    avatarCache.set(
      key,
      apiBlob(`/users/${m.user.id}/avatar`)
        .then((b) => URL.createObjectURL(b))
        .catch(() => null),
    );
  }
  return avatarCache.get(key)!;
}

function markerElement(m: MapMember, selected: boolean, onClick: () => void): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.setAttribute('aria-label', `Standort von ${m.user.first_name}${m.stale ? ' (veraltet)' : ''}${m.simulated ? ' (simuliert)' : ''}`);
  el.dataset.testid = `map-marker-${m.id}`;
  el.style.cssText = `display:flex;flex-direction:column;align-items:center;background:none;border:none;padding:0;cursor:pointer;opacity:${m.stale ? 0.55 : 1}`;
  const circle = document.createElement('div');
  const size = selected ? 48 : 40;
  circle.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;border:3px ${m.stale ? 'dashed' : 'solid'} ${m.color};background:${m.color};color:#fff;display:flex;align-items:center;justify-content:center;font:600 14px system-ui,sans-serif;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.35)`;
  circle.textContent = initials(m.user);
  void avatarUrl(m).then((url) => {
    if (!url) return;
    circle.textContent = '';
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover';
    circle.appendChild(img);
  });
  const label = document.createElement('div');
  label.textContent = m.simulated ? `${m.user.first_name} · Simulation` : m.user.first_name;
  label.style.cssText = `margin-top:2px;padding:1px 6px;border-radius:4px;background:${m.simulated ? '#E8590C' : 'rgba(255,255,255,.92)'};color:${m.simulated ? '#fff' : '#1F2430'};font:500 12px system-ui,sans-serif;white-space:nowrap`;
  el.append(circle, label);
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

export default function LocatorMap({
  members,
  places,
  selectedId,
  onSelectMember,
  onPressMap,
  pick,
  height = 360,
}: LocatorMapProps) {
  const { c } = useThemeColors();
  const container = useRef<ComponentRef<typeof View>>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const placeMarkers = useRef<maplibregl.Marker[]>([]);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  // Ohne WebGL kann der Browser die Karte nicht zeichnen: dann gleich den Hinweis zeigen
  const [failed, setFailed] = useState(() => !webglAvailable());
  const pressRef = useRef(onPressMap);
  useEffect(() => {
    pressRef.current = onPressMap;
  });

  // Karte einmal anlegen
  useEffect(() => {
    const el = container.current as unknown as HTMLElement | null;
    if (!el || failed) return;
    const m = new maplibregl.Map({
      container: el,
      style: MAP_STYLE_URL,
      center: [DEFAULT_CENTER.longitude, DEFAULT_CENTER.latitude],
      zoom: DEFAULT_CENTER.zoom,
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => {
      m.addSource('circles', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'circles-fill',
        type: 'fill',
        source: 'circles',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['match', ['get', 'kind'], 'accuracy', 0.12, 0.18] },
      });
      m.addLayer({
        id: 'circles-line',
        type: 'line',
        source: 'circles',
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['match', ['get', 'kind'], 'pick', 2.5, 1.5],
          'line-dasharray': ['match', ['get', 'kind'], 'accuracy', ['literal', [2, 2]], ['literal', [1, 0]]],
        },
      });
      setReady(true);
    });
    m.on('error', (e) => {
      // Stil nicht ladbar (offline, Dienst gestört): Liste bleibt nutzbar
      if (!m.isStyleLoaded() && String(e?.error?.message ?? '').length > 0) setFailed(true);
    });
    m.on('click', (e) => pressRef.current?.(e.lngLat.lat, e.lngLat.lng));
    map.current = m;
    return () => {
      markers.current.forEach((mk) => mk.remove());
      markers.current = [];
      placeMarkers.current.forEach((mk) => mk.remove());
      placeMarkers.current = [];
      m.remove();
      map.current = null;
    };
    // Nur einmal anlegen; „failed“ ändert sich danach nur noch durch Kartenfehler
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Kreise (Genauigkeit, Orte, Vorschau) aktualisieren
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const src = m.getSource('circles') as maplibregl.GeoJSONSource | undefined;
    src?.setData(circleFeatures(members, places, pick, c.primary) as unknown as GeoJSON.FeatureCollection);
  }, [members, places, pick, ready, c.primary]);

  // Namen der Favoritenorte
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    placeMarkers.current.forEach((mk) => mk.remove());
    placeMarkers.current = places
      .filter((p) => p.active)
      .map((p) => {
        const el = document.createElement('div');
        el.textContent = `📍 ${p.name}`;
        el.style.cssText =
          'pointer-events:none;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,.85);color:#1F2430;font:500 12px system-ui,sans-serif;white-space:nowrap';
        return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.longitude, p.latitude + p.radius_m / 111_320]).addTo(m); // am oberen Kreisrand
      });
  }, [places]);

  // Markierungen der Familienmitglieder
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach((mk) => mk.remove());
    markers.current = members.map((mem) =>
      new maplibregl.Marker({ element: markerElement(mem, mem.id === selectedId, () => onSelectMember?.(mem.id)), anchor: 'top' })
        .setLngLat([mem.longitude, mem.latitude])
        .addTo(m),
    );
  }, [members, selectedId, onSelectMember]);

  // Ausschnitt: anfangs alles zeigen, bei Auswahl hinfliegen
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const sel = members.find((x) => x.id === selectedId);
    if (sel) {
      m.flyTo({ center: [sel.longitude, sel.latitude], zoom: Math.max(m.getZoom(), 14) });
      return;
    }
    if (pick) {
      m.easeTo({ center: [pick.longitude, pick.latitude], zoom: Math.max(m.getZoom(), 15) });
      return;
    }
    if (fitted.current) return;
    const b = boundsOf([...members, ...places.filter((p) => p.active)]);
    if (!b) return;
    fitted.current = true;
    m.fitBounds(b, { padding: 60, maxZoom: 15, duration: 0 });
  }, [members, places, selectedId, pick]);

  return (
    <View style={{ height, borderRadius: 8, overflow: 'hidden' }} testID="locator-map">
      <View ref={container} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {failed ? (
        <View
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceMuted }}
        >
          <Text style={{ color: c.textMuted, textAlign: 'center', padding: 16 }}>
            Die Karte kann gerade nicht geladen werden. Die Standorte stehen in der Liste.
          </Text>
        </View>
      ) : null}
    </View>
  );
}
