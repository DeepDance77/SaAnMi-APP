import type { TripDetail } from '@saanmi/shared-types';
import { TRIP_REMINDER_DAYS } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chip, ErrorBanner, Field, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamily } from '@/lib/family';
import { EMPTY_TRIP, formToTrip, tripToForm } from '@/trips/form';
import type { TripForm } from '@/trips/form';

const REMINDERS: Record<number, string> = { 0: 'Keine', 1: '1 Tag', 3: '3 Tage', 7: '1 Woche', 14: '2 Wochen' };

/** Urlaub anlegen oder bearbeiten. */
export default function TripEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { members } = useFamily();
  const [form, setForm] = useState<TripForm | null>(id ? null : EMPTY_TRIP);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);

  useEffect(() => {
    if (!id) return;
    api<TripDetail>(`/trips/${id}`)
      .then((t) => setForm(tripToForm(t)))
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (!form) return error ? <ErrorBanner message={error} /> : <Loading />;
  const set = <K extends keyof TripForm>(k: K, v: TripForm[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const save = async () => {
    const input = formToTrip(form);
    if (typeof input === 'string') return setError(input);
    setBusy(true);
    setError(null);
    try {
      const saved = id
        ? await api<TripDetail>(`/trips/${id}`, { method: 'PUT', json: input })
        : await api<TripDetail>('/trips', { method: 'POST', json: input });
      router.replace({ pathname: '/trips/[id]', params: { id: saved.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    try {
      await api(`/trips/${id}`, { method: 'DELETE' });
      router.replace('/trips');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const pair = (a: React.ReactNode, b: React.ReactNode) => (
    <View className="flex-row gap-2">
      <View className="flex-1">{a}</View>
      <View className="w-36">{b}</View>
    </View>
  );

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        <Field label="Name des Urlaubs" value={form.title} onChangeText={(v) => set('title', v)} placeholder="z. B. Sommer an der Ostsee" />
        <Field label="Reiseziel" value={form.destination} onChangeText={(v) => set('destination', v)} />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Beginn (Datum)" value={form.startDate} onChangeText={(v) => set('startDate', v)} placeholder="TT.MM.JJJJ" />
          </View>
          <View className="flex-1">
            <Field label="Rückkehr (Datum)" value={form.endDate} onChangeText={(v) => set('endDate', v)} placeholder="TT.MM.JJJJ" />
          </View>
        </View>
        <SectionTitle>Erinnerung (18 Uhr)</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {TRIP_REMINDER_DAYS.map((d) => (
            <Chip key={d} label={REMINDERS[d]} selected={form.reminderDays === d} onPress={() => set('reminderDays', d)} />
          ))}
        </View>
        <Muted>Der Urlaub erscheint automatisch im Familienkalender.</Muted>
      </Card>

      <SectionTitle>Wer fährt mit?</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2">
          {members
            .filter((m) => m.is_active)
            .map((m) => {
              const on = form.participantIds.includes(m.id);
              return (
                <Chip
                  key={m.id}
                  label={m.first_name}
                  selected={on}
                  onPress={() =>
                    set('participantIds', on ? form.participantIds.filter((x) => x !== m.id) : [...form.participantIds, m.id])
                  }
                />
              );
            })}
        </View>
        <Muted>Teilnehmer bekommen Erinnerungen, Änderungsmeldungen und dürfen die Packliste bearbeiten.</Muted>
      </Card>

      <SectionTitle>Unterkunft</SectionTitle>
      <Card>
        <Field label="Unterkunft" value={form.accommodationName} onChangeText={(v) => set('accommodationName', v)} />
        <Field label="Adresse der Unterkunft" value={form.accommodationAddress} onChangeText={(v) => set('accommodationAddress', v)} />
        <Field label="Hinweise zur Unterkunft" value={form.accommodationNotes} onChangeText={(v) => set('accommodationNotes', v)} multiline />
      </Card>

      <SectionTitle>Anreise und Rückreise</SectionTitle>
      <Card>
        {pair(
          <Field label="Anreise (Datum)" value={form.outboundDate} onChangeText={(v) => set('outboundDate', v)} placeholder="TT.MM.JJJJ" />,
          <Field label="Anreise (Uhrzeit)" value={form.outboundTime} onChangeText={(v) => set('outboundTime', v)} placeholder="HH:MM" />,
        )}
        <Field label="Hinweise zur Anreise" value={form.outboundNotes} onChangeText={(v) => set('outboundNotes', v)} placeholder="z. B. Zug, Flug, Fähre" />
        {pair(
          <Field label="Rückreise (Datum)" value={form.returnDate} onChangeText={(v) => set('returnDate', v)} placeholder="TT.MM.JJJJ" />,
          <Field label="Rückreise (Uhrzeit)" value={form.returnTime} onChangeText={(v) => set('returnTime', v)} placeholder="HH:MM" />,
        )}
        <Field label="Hinweise zur Rückreise" value={form.returnNotes} onChangeText={(v) => set('returnNotes', v)} />
      </Card>

      <SectionTitle>Notizen</SectionTitle>
      <Card>
        <Field label="Notizen" value={form.notes} onChangeText={(v) => set('notes', v)} multiline />
      </Card>

      <Button label={id ? 'Speichern' : 'Urlaub anlegen'} onPress={save} loading={busy} />
      {id ? (
        armedDelete ? (
          <View className="flex-row flex-wrap gap-2">
            <Button label="Urlaub endgültig löschen" variant="danger" onPress={remove} />
            <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
          </View>
        ) : (
          <Button label="Urlaub löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
        )
      ) : null}
    </Screen>
  );
}
