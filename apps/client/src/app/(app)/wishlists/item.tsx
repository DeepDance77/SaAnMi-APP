import type { WishItemOut, WishlistDetail } from '@saanmi/shared-types';
import { WISH_PRIORITY_LABELS } from '@saanmi/shared-types';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { AuthImage } from '@/components/AuthImage';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import type { PendingFile } from '@/lib/files';
import { appendFile } from '@/lib/files';
import { formatPrice, parsePrice } from '@/meals/format';

/** Wunsch anlegen oder bearbeiten – mit Link, Preis, Priorität und Bild. */
export default function WishItemScreen() {
  const { list, id } = useLocalSearchParams<{ list: string; id?: string }>();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const [price, setPrice] = useState('');
  const [priority, setPriority] = useState<1 | 2 | 3>(2);
  const [hasImage, setHasImage] = useState(false);
  const [image, setImage] = useState<PendingFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api<WishlistDetail>(`/wishlists/${list}`)
      .then((w) => {
        const i = w.items.find((x) => x.id === id);
        if (!i) return setError('Wunsch nicht gefunden.');
        setTitle(i.title);
        setDescription(i.description ?? '');
        setUrl(i.url ?? '');
        setPrice(i.price_cents === null ? '' : formatPrice(i.price_cents).replace(' €', ''));
        setPriority(i.priority);
        setHasImage(i.has_image);
      })
      .catch((e: Error) => setError(e.message));
  }, [list, id]);

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled) return;
    const a = r.assets[0];
    setImage({ name: a.fileName ?? 'wunsch.jpg', mime: a.mimeType ?? 'image/jpeg', uri: a.uri, file: a.file });
  };

  const save = async () => {
    if (!title.trim()) return setError('Bitte beschreiben, was du dir wünschst.');
    const cents = parsePrice(price);
    if (cents === undefined) return setError('Preis bitte als Zahl eingeben, z. B. 29,99.');
    const link = url.trim();
    if (link && !/^https?:\/\//i.test(link)) return setError('Der Link muss mit http:// oder https:// beginnen.');
    setBusy(true);
    setError(null);
    const json = { title: title.trim(), description: description.trim() || null, url: link || null, price_cents: cents, priority };
    try {
      const item = id
        ? await api<WishItemOut>(`/wishlists/items/${id}`, { method: 'PATCH', json })
        : await api<WishItemOut>(`/wishlists/${list}/items`, { method: 'POST', json });
      if (image) {
        const form = new FormData();
        appendFile(form, 'image', image);
        await api(`/wishlists/items/${item.id}/image`, { method: 'PUT', form });
      }
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/wishlists/items/${id}`, { method: 'DELETE' });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <Field label="Wunsch" value={title} onChangeText={setTitle} placeholder="z. B. Fahrrad, 24 Zoll" />
        <Field label="Beschreibung (optional)" value={description} onChangeText={setDescription} multiline />
        <Field label="Link (optional)" value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" />
        <Field label="Preis in Euro (optional)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="29,99" />
        <SectionTitle>Wie wichtig?</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {([1, 2, 3] as const).map((p) => (
            <Chip key={p} label={WISH_PRIORITY_LABELS[p]} selected={priority === p} onPress={() => setPriority(p)} />
          ))}
        </View>
      </Card>
      <Card title="Bild (optional)">
        {hasImage && !image && id ? (
          <AuthImage path={`/wishlists/items/${id}/thumb`} label="Aktuelles Bild" style={{ width: 120, height: 120, borderRadius: 8 }} />
        ) : null}
        {image ? <Muted>Ausgewählt: {image.name}</Muted> : null}
        <Button label={hasImage || image ? 'Anderes Bild wählen' : 'Bild auswählen'} variant="secondary" onPress={pick} />
        <Muted>Standort und andere Metadaten werden beim Hochladen entfernt.</Muted>
      </Card>
      <Button label={id ? 'Speichern' : 'Wunsch hinzufügen'} onPress={save} loading={busy} />
      {id ? <Button label="Wunsch löschen" variant="secondary" onPress={remove} /> : null}
    </Screen>
  );
}
