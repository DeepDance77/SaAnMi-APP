import type { RecipeDetail } from '@saanmi/shared-types';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, ErrorBanner, Field, IconButton, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import type { PendingFile } from '@/lib/files';
import { appendFile } from '@/lib/files';
import { formatAmount, parseAmount } from '@/meals/format';

interface Row {
  key: number;
  name: string;
  amount: string;
  unit: string;
  note: string;
}

let nextKey = 1;
const emptyRow = (): Row => ({ key: nextKey++, name: '', amount: '', unit: '', note: '' });

/** Rezept anlegen oder bearbeiten – Zutaten mit Menge und Einheit, optional Foto. */
export default function RecipeEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { can } = useAuth();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [servings, setServings] = useState('4');
  const [prep, setPrep] = useState('');
  const [instructions, setInstructions] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [rows, setRows] = useState<Row[]>(() => [emptyRow()]);
  const [image, setImage] = useState<PendingFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api<RecipeDetail>(`/meals/recipes/${id}`)
      .then((r) => {
        setTitle(r.title);
        setDescription(r.description ?? '');
        setServings(String(r.servings));
        setPrep(r.prep_minutes ? String(r.prep_minutes) : '');
        setInstructions(r.instructions ?? '');
        setSourceUrl(r.source_url ?? '');
        setRows([
          ...r.ingredients.map((i) => ({ key: nextKey++, name: i.name, amount: formatAmount(i.amount), unit: i.unit ?? '', note: i.note ?? '' })),
          emptyRow(),
        ]);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  const update = (key: number, patch: Partial<Row>) =>
    setRows((list) => {
      const next = list.map((r) => (r.key === key ? { ...r, ...patch } : r));
      // Immer eine leere Zeile am Ende, damit man einfach weitertippen kann
      return next[next.length - 1].name.trim() ? [...next, emptyRow()] : next;
    });

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled) return;
    const a = r.assets[0];
    setImage({ name: a.fileName ?? 'rezept.jpg', mime: a.mimeType ?? 'image/jpeg', uri: a.uri, file: a.file });
  };

  const save = async () => {
    if (!title.trim()) return setError('Bitte einen Namen für das Rezept eingeben.');
    const n = Number(servings);
    if (!Number.isInteger(n) || n < 1 || n > 100) return setError('Portionen bitte als ganze Zahl von 1 bis 100.');
    const minutes = prep.trim() ? Number(prep) : null;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0)) return setError('Zubereitungszeit bitte in ganzen Minuten.');
    const link = sourceUrl.trim();
    if (link && !/^https?:\/\//i.test(link)) return setError('Der Link muss mit http:// oder https:// beginnen.');
    const ingredients = [];
    for (const r of rows.filter((x) => x.name.trim())) {
      const amount = parseAmount(r.amount);
      if (amount === undefined) return setError(`Menge bei „${r.name.trim()}“ bitte als Zahl, z. B. 1,5.`);
      ingredients.push({ name: r.name.trim(), amount, unit: r.unit.trim() || null, note: r.note.trim() || null });
    }
    setBusy(true);
    setError(null);
    const json = {
      title: title.trim(),
      description: description.trim() || null,
      servings: n,
      prep_minutes: minutes,
      instructions: instructions.trim() || null,
      source_url: link || null,
      ingredients,
    };
    try {
      const r = id
        ? await api<RecipeDetail>(`/meals/recipes/${id}`, { method: 'PUT', json })
        : await api<RecipeDetail>('/meals/recipes', { method: 'POST', json });
      if (image) {
        const form = new FormData();
        appendFile(form, 'image', image);
        await api(`/meals/recipes/${r.id}/image`, { method: 'PUT', form });
      }
      router.replace({ pathname: '/meals/recipe', params: { id: r.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/meals/recipes/${id}`, { method: 'DELETE' });
      router.replace('/meals/recipes');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <Field label="Name" value={title} onChangeText={setTitle} placeholder="z. B. Omas Kartoffelsalat" />
        <Field label="Kurzbeschreibung (optional)" value={description} onChangeText={setDescription} />
        <View className="flex-row gap-3">
          <View className="flex-1">
            <Field label="Portionen" value={servings} onChangeText={setServings} keyboardType="number-pad" />
          </View>
          <View className="flex-1">
            <Field label="Minuten (optional)" value={prep} onChangeText={setPrep} keyboardType="number-pad" />
          </View>
        </View>
      </Card>
      <Card title="Zutaten">
        <Muted>Die Mengen gelten für die angegebenen Portionen.</Muted>
        {rows.map((r, idx) => (
          <View key={r.key} className="flex-row items-end gap-2">
            <View style={{ width: 70 }}>
              <Field label={`Menge ${idx + 1}`} value={r.amount} onChangeText={(v) => update(r.key, { amount: v })} keyboardType="decimal-pad" placeholder="500" />
            </View>
            <View style={{ width: 70 }}>
              <Field label={`Einheit ${idx + 1}`} value={r.unit} onChangeText={(v) => update(r.key, { unit: v })} placeholder="g" />
            </View>
            <View className="flex-1">
              <Field label={`Zutat ${idx + 1}`} value={r.name} onChangeText={(v) => update(r.key, { name: v })} placeholder="Spaghetti" />
            </View>
            {r.name.trim() ? (
              <IconButton icon="trash-outline" label={`Zutat ${idx + 1} entfernen`} onPress={() => setRows((l) => l.filter((x) => x.key !== r.key))} />
            ) : null}
          </View>
        ))}
      </Card>
      <Card>
        <Field label="Zubereitung" value={instructions} onChangeText={setInstructions} multiline style={{ minHeight: 120 }} />
        <Field label="Link zum Originalrezept (optional)" value={sourceUrl} onChangeText={setSourceUrl} autoCapitalize="none" keyboardType="url" />
        {image ? <Muted>Foto ausgewählt: {image.name}</Muted> : null}
        <Button label={image ? 'Anderes Foto wählen' : 'Foto auswählen (optional)'} variant="secondary" onPress={pick} />
      </Card>
      <Button label={id ? 'Speichern' : 'Rezept anlegen'} onPress={save} loading={busy} />
      {id && can('meals', 'delete') ? (
        armedDelete ? (
          <View className="flex-row flex-wrap gap-2">
            <Button label="Rezept endgültig löschen" variant="danger" onPress={remove} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
          </View>
        ) : (
          <Button label="Rezept löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
        )
      ) : null}
    </Screen>
  );
}
