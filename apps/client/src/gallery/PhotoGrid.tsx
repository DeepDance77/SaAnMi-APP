import type { PhotoOut } from '@saanmi/shared-types';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import { AuthImage } from '@/components/AuthImage';

import { gridColumns } from './grid';

/** Vorschaubilder im Raster; Tippen öffnet das Foto. */
export function PhotoGrid({ photos, onPress }: { photos: PhotoOut[]; onPress: (p: PhotoOut) => void }) {
  const { width } = useWindowDimensions();
  const content = Math.min(width, 1100) - 32; // Rand des Bildschirms
  const cols = gridColumns(width);
  const gap = 4;
  const size = Math.floor((content - gap * (cols - 1)) / cols);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }} testID="photo-grid">
      {photos.map((p) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          accessibilityLabel={p.caption ? `Foto: ${p.caption}` : 'Foto öffnen'}
          onPress={() => onPress(p)}
          style={{ width: size, height: size }}
        >
          <AuthImage path={`/gallery/photos/${p.id}/thumb`} label="" style={{ width: size, height: size, borderRadius: 4 }} />
          {p.favorite || p.comment_count ? (
            <View style={{ position: 'absolute', right: 4, bottom: 4, flexDirection: 'row', gap: 4 }}>
              {p.favorite ? <Text style={{ fontSize: 14 }}>⭐</Text> : null}
              {p.comment_count ? (
                <Text style={{ fontSize: 12, color: '#fff', backgroundColor: 'rgba(0,0,0,.55)', paddingHorizontal: 4, borderRadius: 4 }}>
                  {`💬 ${p.comment_count}`}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}
