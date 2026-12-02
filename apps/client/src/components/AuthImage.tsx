import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, View } from 'react-native';
import type { ImageStyle, StyleProp } from 'react-native';

import { apiBlob, getAccessToken, getApiBaseUrl } from '@/lib/api';

/** Geschütztes Bild (nur mit Anmeldung abrufbar): Web lädt als Blob, nativ mit Token-Header. */
export function AuthImage({
  path,
  style,
  label,
  resizeMode = 'cover',
}: {
  path: string;
  style: StyleProp<ImageStyle>;
  label: string;
  resizeMode?: 'cover' | 'contain';
}) {
  const [webUri, setWebUri] = useState<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let url: string | null = null;
    let cancelled = false;
    apiBlob(path)
      .then((b) => {
        if (cancelled) return;
        url = URL.createObjectURL(b);
        setWebUri(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  if (Platform.OS === 'web') {
    if (!webUri) return <View style={style} className="items-center justify-center"><ActivityIndicator /></View>;
    return <Image accessibilityLabel={label} source={{ uri: webUri }} style={style} resizeMode={resizeMode} />;
  }
  return (
    <Image
      accessibilityLabel={label}
      source={{ uri: `${getApiBaseUrl()}/v1${path}`, headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } }}
      style={style}
      resizeMode={resizeMode}
    />
  );
}
