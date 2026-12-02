import { memberColor } from '@saanmi/design-system';
import type { UserPublic } from '@saanmi/shared-types';
import { useEffect, useState } from 'react';
import { Image, Platform, Text, View } from 'react-native';

import { apiBlob, getAccessToken, getApiBaseUrl } from '@/lib/api';
import { useFamily } from '@/lib/family';

function colorIndex(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * Profilbild. Bilder sind geschützt und werden mit Anmeldung geladen:
 * Web lädt sie als Blob, iOS/Android übergeben das Token als Header.
 * Ohne Bild: Initialen in der Farbe des Familienmitglieds.
 */
export function Avatar({ user, size = 48 }: { user: UserPublic; size?: number }) {
  const [webUri, setWebUri] = useState<string | null>(null);
  const { byId, colorOf } = useFamily();
  // Gleiche Farbe wie im Kalender; außerhalb der Familienliste: aus der ID abgeleitet
  const color = byId[user.id] ? colorOf(user.id) : memberColor(colorIndex(user.id));
  const path = `/users/${user.id}/avatar`;

  useEffect(() => {
    if (Platform.OS !== 'web' || !user.has_avatar) {
      setWebUri(null);
      return;
    }
    let url: string | null = null;
    let cancelled = false;
    apiBlob(path)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setWebUri(url);
      })
      .catch(() => setWebUri(null));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, user.has_avatar, user.avatar_version]);

  const style = { width: size, height: size, borderRadius: size / 2 };
  const label = `Profilbild von ${user.display_name}`;

  if (user.has_avatar) {
    const source =
      Platform.OS === 'web'
        ? webUri
          ? { uri: webUri }
          : null
        : {
            uri: `${getApiBaseUrl()}/v1${path}?v=${user.avatar_version ?? 0}`,
            headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
          };
    if (source) return <Image accessibilityLabel={label} source={source} style={style} />;
  }

  const initials = `${user.first_name[0] ?? ''}${user.last_name[0] ?? ''}`.toUpperCase();
  return (
    <View
      accessibilityLabel={label}
      style={[style, { backgroundColor: color }]}
      className="items-center justify-center"
    >
      <Text style={{ fontSize: size * 0.38 }} className="font-semibold text-white">
        {initials}
      </Text>
    </View>
  );
}
