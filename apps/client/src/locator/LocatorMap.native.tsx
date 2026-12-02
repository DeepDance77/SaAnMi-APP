/**
 * Familienkarte auf iOS/Android (MapLibre Native, OpenStreetMap-Daten über OpenFreeMap).
 * Braucht einen Development Build (nicht in Expo Go enthalten).
 */
import { Camera, GeoJSONSource, Layer, Map, Marker } from '@maplibre/maplibre-react-native';
import type { CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { useThemeColors } from '@/theme/theme';

import { DEFAULT_CENTER, MAP_STYLE_URL, boundsOf, circleFeatures } from './geo';
import type { LocatorMapProps } from './geo';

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
  const camera = useRef<CameraRef>(null);
  const fitted = useRef(false);
  const circles = useMemo(() => circleFeatures(members, places, pick, c.primary), [members, places, pick, c.primary]);

  useEffect(() => {
    const sel = members.find((m) => m.id === selectedId);
    if (sel) {
      camera.current?.flyTo({ center: [sel.longitude, sel.latitude], zoom: 14 });
      return;
    }
    if (pick) {
      camera.current?.flyTo({ center: [pick.longitude, pick.latitude], zoom: 15 });
      return;
    }
    if (fitted.current) return;
    const b = boundsOf([...members, ...places.filter((p) => p.active)]);
    if (!b) return;
    fitted.current = true;
    camera.current?.fitBounds([b[0][0], b[0][1], b[1][0], b[1][1]], { padding: { top: 60, right: 60, bottom: 60, left: 60 }, duration: 0 });
  }, [members, places, selectedId, pick]);

  return (
    <View style={{ height, borderRadius: 8, overflow: 'hidden' }} testID="locator-map">
      <Map
        style={{ flex: 1 }}
        mapStyle={MAP_STYLE_URL}
        attribution
        logo={false}
        onPress={(e) => {
          const [lon, lat] = e.nativeEvent.lngLat;
          onPressMap?.(lat, lon);
        }}
      >
        <Camera
          ref={camera}
          initialViewState={{ center: [DEFAULT_CENTER.longitude, DEFAULT_CENTER.latitude], zoom: DEFAULT_CENTER.zoom }}
        />
        <GeoJSONSource id="circles" data={circles as unknown as GeoJSON.FeatureCollection}>
          <Layer
            id="circles-fill"
            type="fill"
            paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': ['match', ['get', 'kind'], 'accuracy', 0.12, 0.18] }}
          />
          <Layer id="circles-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-width': 1.5 }} />
        </GeoJSONSource>
        {places
          .filter((p) => p.active)
          .map((p) => (
            <Marker key={`place-${p.id}`} id={`place-${p.id}`} lngLat={[p.longitude, p.latitude + p.radius_m / 111_320]} anchor="bottom">
              <Text
                style={{ paddingHorizontal: 6, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.85)', color: '#1F2430', fontSize: 12 }}
              >
                {`📍 ${p.name}`}
              </Text>
            </Marker>
          ))}
        {members.map((m) => (
          <Marker key={m.id} id={m.id} lngLat={[m.longitude, m.latitude]} anchor="top">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Standort von ${m.user.first_name}${m.stale ? ' (veraltet)' : ''}${m.simulated ? ' (simuliert)' : ''}`}
              onPress={() => onSelectMember?.(m.id)}
              style={{ alignItems: 'center', opacity: m.stale ? 0.55 : 1 }}
            >
              <View style={{ borderWidth: 3, borderColor: m.color, borderRadius: 999, borderStyle: m.stale ? 'dashed' : 'solid' }}>
                <Avatar user={m.user} size={m.id === selectedId ? 42 : 34} />
              </View>
              <Text
                style={{
                  marginTop: 2,
                  paddingHorizontal: 6,
                  borderRadius: 4,
                  overflow: 'hidden',
                  backgroundColor: m.simulated ? '#E8590C' : 'rgba(255,255,255,0.92)',
                  color: m.simulated ? '#fff' : '#1F2430',
                  fontSize: 12,
                }}
              >
                {m.simulated ? `${m.user.first_name} · Simulation` : m.user.first_name}
              </Text>
            </Pressable>
          </Marker>
        ))}
      </Map>
    </View>
  );
}
