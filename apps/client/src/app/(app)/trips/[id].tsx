import { DOCUMENT_CATEGORY_LABELS } from '@saanmi/shared-types';
import type { PackingItemOut, TripDetail } from '@saanmi/shared-types';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { Badge, Button, Card, Chip, ErrorBanner, Field, ListItem, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useFamily } from '@/lib/family';
import { useRealtimeEvent } from '@/lib/realtime';
import { dateRangeLabel, tripStatus } from '@/trips/form';

const REMINDER_LABEL: Record<number, string> = {
  0: 'Keine Erinnerung',
  1: 'Erinnerung 1 Tag vorher (18 Uhr)',
  3: 'Erinnerung 3 Tage vorher (18 Uhr)',
  7: 'Erinnerung 1 Woche vorher (18 Uhr)',
  14: 'Erinnerung 2 Wochen vorher (18 Uhr)',
};

function Info({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <View className="gap-0.5">
      <Text className="text-xs text-light-textMuted dark:text-dark-textMuted">{label}</Text>
      <Text className="text-base text-light-text dark:text-dark-text">{value}</Text>
    </View>
  );
}

/** Urlaub: Überblick, Teilnehmer, Unterkunft, An-/Rückreise, Packliste, Dokumente, Fotos. */
export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, can } = useAuth();
  const { byId, members } = useFamily();
  const [trip, setTrip] = useState<TripDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newItem, setNewItem] = useState('');
  const [assignee, setAssignee] = useState<string | null>(null);

  const load = useCallback(() => {
    api<TripDetail>(`/trips/${id}`)
      .then((t) => {
        setTrip(t);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'trip' && e.trip_id === id, load);

  if (!trip) return error ? <ErrorBanner message={error} /> : <Loading />;
  const status = tripStatus(trip);
  const isParticipant = !!user && trip.participant_ids.includes(user.id);
  const canPack = trip.can_edit || isParticipant;

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const addItem = () => {
    if (!newItem.trim()) return;
    void run(async () => {
      await api(`/trips/${trip.id}/packing`, { method: 'POST', json: { title: newItem.trim(), assignee_id: assignee } });
      setNewItem('');
    });
  };
  const toggle = (i: PackingItemOut) =>
    run(() => api(`/trips/packing/${i.id}`, { method: 'PATCH', json: { packed: !i.packed } }));

  const people = trip.participant_ids.map((pid) => byId[pid]).filter(Boolean);
  const assignable = trip.participant_ids.length ? people : members;

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <View className="flex-row items-start justify-between gap-2">
          <View className="flex-1 gap-1">
            <Text className="text-xl font-semibold text-light-text dark:text-dark-text">{trip.title}</Text>
            <Muted>{[trip.destination, dateRangeLabel(trip)].filter(Boolean).join(' · ')}</Muted>
          </View>
          <Badge label={status.label} tone={status.kind === 'running' ? 'primary' : 'muted'} />
        </View>
        <Muted>{REMINDER_LABEL[trip.reminder_days] ?? ''} · steht im Familienkalender</Muted>
        {trip.can_edit ? (
          <Button label="Bearbeiten" variant="secondary" onPress={() => router.push({ pathname: '/trips/edit', params: { id: trip.id } })} />
        ) : null}
      </Card>

      <SectionTitle>Wer fährt mit?</SectionTitle>
      <Card>
        {people.length === 0 ? <Muted>Noch keine Teilnehmer eingetragen.</Muted> : null}
        <View className="flex-row flex-wrap gap-3">
          {people.map((p) => (
            <View key={p.id} className="items-center gap-1">
              <Avatar user={p} size={40} />
              <Text className="text-xs text-light-text dark:text-dark-text">{p.first_name}</Text>
            </View>
          ))}
        </View>
      </Card>

      {trip.accommodation_name || trip.accommodation_address || trip.outbound_at || trip.return_at || trip.outbound_notes || trip.return_notes ? (
        <>
          <SectionTitle>Unterkunft und Reise</SectionTitle>
          <Card>
            <Info label="Unterkunft" value={trip.accommodation_name} />
            <Info label="Adresse" value={trip.accommodation_address} />
            <Info label="Hinweise zur Unterkunft" value={trip.accommodation_notes} />
            <Info label="Anreise" value={trip.outbound_at ? formatDateTime(trip.outbound_at) : null} />
            <Info label="Hinweise zur Anreise" value={trip.outbound_notes} />
            <Info label="Rückreise" value={trip.return_at ? formatDateTime(trip.return_at) : null} />
            <Info label="Hinweise zur Rückreise" value={trip.return_notes} />
          </Card>
        </>
      ) : null}

      {trip.notes ? (
        <>
          <SectionTitle>Notizen</SectionTitle>
          <Card>
            <Text className="text-base text-light-text dark:text-dark-text">{trip.notes}</Text>
          </Card>
        </>
      ) : null}

      <SectionTitle>{`Packliste (${trip.packing_total - trip.packing_open}/${trip.packing_total} gepackt)`}</SectionTitle>
      <Card>
        {trip.packing.map((i) => {
          const who = i.assignee_id ? byId[i.assignee_id]?.first_name : null;
          return (
            <Pressable
              key={i.id}
              accessibilityRole="checkbox"
              aria-checked={i.packed}
              aria-disabled={!canPack}
              accessibilityLabel={`${i.title}${who ? ` (${who})` : ''}`}
              disabled={!canPack}
              onPress={() => void toggle(i)}
              className="flex-row items-center gap-3 py-2"
            >
              <Text className="text-lg">{i.packed ? '☑' : '☐'}</Text>
              <Text
                className={`flex-1 text-base ${i.packed ? 'text-light-textMuted line-through dark:text-dark-textMuted' : 'text-light-text dark:text-dark-text'}`}
              >
                {i.title}
              </Text>
              {who ? <Badge label={who} /> : null}
              {canPack ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${i.title} entfernen`}
                  onPress={() => void run(() => api(`/trips/packing/${i.id}`, { method: 'DELETE' }))}
                  hitSlop={8}
                >
                  <Text className="text-light-textMuted dark:text-dark-textMuted">✕</Text>
                </Pressable>
              ) : null}
            </Pressable>
          );
        })}
        {trip.packing.length === 0 ? <Muted>Noch nichts auf der Packliste.</Muted> : null}
        {canPack ? (
          <View className="gap-2">
            <Field label="Neuer Eintrag" value={newItem} onChangeText={setNewItem} placeholder="z. B. Sonnencreme" onSubmitEditing={addItem} />
            <View className="flex-row flex-wrap gap-2">
              <Chip label="Für alle" selected={assignee === null} onPress={() => setAssignee(null)} />
              {assignable.map((m) => (
                <Chip key={m.id} label={m.first_name} selected={assignee === m.id} onPress={() => setAssignee(m.id)} />
              ))}
            </View>
            <Button label="Hinzufügen" variant="secondary" onPress={addItem} disabled={!newItem.trim()} />
          </View>
        ) : (
          <Muted>Die Packliste bearbeiten Teilnehmer.</Muted>
        )}
      </Card>

      {can('documents', 'read') ? (
        <>
          <SectionTitle>Dokumente</SectionTitle>
          <Card>
            {trip.documents.map((d) => (
              <ListItem
                key={d.id}
                icon={d.mime_type === 'application/pdf' ? 'document-text' : 'image'}
                title={d.title}
                subtitle={DOCUMENT_CATEGORY_LABELS[d.category]}
                onPress={() => router.push({ pathname: '/documents/[id]', params: { id: d.id } })}
              />
            ))}
            {trip.documents.length === 0 ? <Muted>Keine Dokumente, die du sehen darfst.</Muted> : null}
            {can('documents', 'create') ? (
              <Button
                label="Dokument hinzufügen"
                variant="secondary"
                onPress={() => router.push({ pathname: '/documents/upload', params: { trip: trip.id } })}
              />
            ) : null}
          </Card>
        </>
      ) : null}

      {can('gallery', 'read') ? (
        <>
          <SectionTitle>Fotos</SectionTitle>
          <Card>
            {trip.albums.map((a) => (
              <ListItem
                key={a.id}
                icon="images"
                title={a.title}
                subtitle={`${a.photo_count} Fotos`}
                onPress={() => router.push({ pathname: '/gallery/[id]', params: { id: a.id } })}
              />
            ))}
            {trip.albums.length === 0 ? <Muted>Noch kein Album zu diesem Urlaub.</Muted> : null}
            {can('gallery', 'create') ? (
              <Button
                label="Album anlegen"
                variant="secondary"
                onPress={() => router.push({ pathname: '/gallery/album-edit', params: { trip: trip.id, title: trip.title } })}
              />
            ) : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
