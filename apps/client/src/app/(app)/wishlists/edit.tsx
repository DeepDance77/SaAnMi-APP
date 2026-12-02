import type { WishlistDetail, WishlistVisibility } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';

/** Wunschliste anlegen oder bearbeiten (Titel, Art, wer sie sehen darf). */
export default function WishlistEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user } = useAuth();
  const { members } = useFamily();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'personal' | 'shared'>('personal');
  const [visibility, setVisibility] = useState<WishlistVisibility>('family');
  const [shareIds, setShareIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api<WishlistDetail>(`/wishlists/${id}`)
      .then((w) => {
        setTitle(w.title);
        setDescription(w.description ?? '');
        setKind(w.kind);
        setVisibility(w.visibility);
        setShareIds(w.share_ids);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  const save = async () => {
    if (!title.trim()) return setError('Bitte einen Titel eingeben.');
    if (visibility === 'selected' && !shareIds.length) return setError('Bitte mindestens eine Person auswählen.');
    setBusy(true);
    setError(null);
    const base = { title: title.trim(), description: description.trim() || null, visibility, share_ids: shareIds };
    try {
      const w = id
        ? await api<WishlistDetail>(`/wishlists/${id}`, { method: 'PATCH', json: base })
        : await api<WishlistDetail>('/wishlists', { method: 'POST', json: { ...base, kind } });
      router.replace({ pathname: '/wishlists/[id]', params: { id: w.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/wishlists/${id}`, { method: 'DELETE' });
      router.replace('/wishlists');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <Field label="Titel" value={title} onChangeText={setTitle} placeholder="z. B. Geburtstag 2027" />
        <Field label="Beschreibung (optional)" value={description} onChangeText={setDescription} multiline />
        {!id ? (
          <>
            <SectionTitle>Art der Liste</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              <Chip label="Meine Wünsche" selected={kind === 'personal'} onPress={() => setKind('personal')} />
              <Chip label="Gemeinsamer Familienwunsch" selected={kind === 'shared'} onPress={() => setKind('shared')} />
            </View>
            <Muted>
              {kind === 'personal'
                ? 'Bei deinen eigenen Wünschen siehst du nicht, was schon reserviert ist – die Überraschung bleibt.'
                : 'Alle, die die Liste sehen, dürfen Wünsche eintragen und sehen Reservierungen.'}
            </Muted>
          </>
        ) : null}
      </Card>
      <SectionTitle>Wer darf die Liste sehen?</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="Ganze Familie" selected={visibility === 'family'} onPress={() => setVisibility('family')} />
          <Chip label="🔒 Ausgewählte" selected={visibility === 'selected'} onPress={() => setVisibility('selected')} />
          <Chip label="🔒 Nur ich" selected={visibility === 'private'} onPress={() => setVisibility('private')} />
        </View>
        {visibility === 'selected' ? (
          <View className="flex-row flex-wrap gap-2">
            {members
              .filter((m) => m.is_active && m.id !== user?.id)
              .map((m) => (
                <Chip
                  key={m.id}
                  label={m.first_name}
                  selected={shareIds.includes(m.id)}
                  onPress={() => setShareIds((l) => (l.includes(m.id) ? l.filter((x) => x !== m.id) : [...l, m.id]))}
                />
              ))}
          </View>
        ) : null}
      </Card>
      <Button label={id ? 'Speichern' : 'Wunschliste anlegen'} onPress={save} loading={busy} />
      {id ? (
        armedDelete ? (
          <View className="flex-row flex-wrap gap-2">
            <Button label="Liste mit allen Wünschen löschen" variant="danger" onPress={remove} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
          </View>
        ) : (
          <Button label="Wunschliste löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
        )
      ) : null}
    </Screen>
  );
}
