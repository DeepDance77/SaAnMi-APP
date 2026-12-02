import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

/**
 * Lässt ein Bild auswählen und baut daraus FormData für den Upload.
 * Liefert null, wenn abgebrochen wurde. Das Backend prüft und verkleinert
 * das Bild selbst und entfernt dabei alle Metadaten (z. B. GPS-Position).
 */
export async function pickImageForm(): Promise<FormData | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.9,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const form = new FormData();
  if (Platform.OS === 'web' && asset.file) {
    form.append('file', asset.file);
  } else {
    form.append('file', {
      uri: asset.uri,
      name: asset.fileName ?? 'profilbild.jpg',
      type: asset.mimeType ?? 'image/jpeg',
    } as unknown as Blob);
  }
  return form;
}
