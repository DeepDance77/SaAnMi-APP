import type { CalendarEvent } from '@saanmi/shared-types';
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  RECURRENCE_OPTIONS,
  REMINDER_OPTIONS,
} from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Loading, Muted, Screen, SectionTitle, ToggleRow } from '@/components/ui';
import { api } from '@/lib/api';
import type { EventForm as Form } from '@/calendar/form';
import { formToInput } from '@/calendar/form';
import { dateText, timeText } from '@/lib/berlin';
import { useFamily } from '@/lib/family';

function eventToForm(e: CalendarEvent): Form {
  const endShown = e.all_day ? new Date(new Date(e.end_at).getTime() - 1) : new Date(e.end_at);
  return {
    title: e.title,
    location: e.location ?? '',
    description: e.description ?? '',
    startDate: dateText(e.start_at),
    startTime: timeText(e.start_at),
    endDate: dateText(endShown),
    endTime: timeText(e.end_at),
    allDay: e.all_day,
    category: e.category,
    isPrivate: e.is_private,
    recurrence: e.recurrence,
    participants: e.participant_ids,
    reminders: e.reminder_minutes,
  };
}

function emptyForm(dateKey?: string): Form {
  const [y, m, d] = (dateKey ?? '').split('-').map(Number);
  const date = y ? `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}` : dateText(new Date());
  return {
    title: '',
    location: '',
    description: '',
    startDate: date,
    startTime: '10:00',
    endDate: date,
    endTime: '11:00',
    allDay: false,
    category: 'appointment',
    isPrivate: false,
    recurrence: null,
    participants: [],
    reminders: [],
  };
}

export default function EventEditScreen() {
  const { id, occ, date } = useLocalSearchParams<{ id?: string; occ?: string; date?: string }>();
  const { can } = useAuth();
  const { members } = useFamily();
  const [form, setForm] = useState<Form | null>(id ? null : emptyForm(date));
  const [event, setEvent] = useState<CalendarEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!id) return;
    api<CalendarEvent>(`/calendar/events/${id}`)
      .then((e) => {
        setEvent(e);
        setForm(eventToForm(e));
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (!form) return error ? <Screen><ErrorBanner message={error} /></Screen> : <Loading />;

  const editable = id ? can('calendar', 'update') : can('calendar', 'create');
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const toggleIn = (k: 'participants' | 'reminders', v: string | number) =>
    setForm((f) => {
      if (!f) return f;
      const list = f[k] as (string | number)[];
      const next = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
      return { ...f, [k]: next };
    });

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const save = () => {
    const input = formToInput(form);
    if (typeof input === 'string') return setError(input);
    return run('save', async () => {
      await api(id ? `/calendar/events/${id}` : '/calendar/events', { method: id ? 'PATCH' : 'POST', json: input });
      router.back();
    });
  };

  return (
    <Screen>
      <Card>
        <Field label="Titel" value={form.title} onChangeText={(v) => set('title', v)} editable={editable} />
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {EVENT_CATEGORIES.map((c) => (
            <Chip key={c} label={EVENT_CATEGORY_LABELS[c]} selected={form.category === c} onPress={() => editable && set('category', c)} />
          ))}
        </View>
        <ToggleRow label="Ganztägig" value={form.allDay} onChange={(v) => set('allDay', v)} disabled={!editable} />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Beginn (Datum)" value={form.startDate} onChangeText={(v) => set('startDate', v)} placeholder="TT.MM.JJJJ" editable={editable} />
          </View>
          {!form.allDay ? (
            <View className="w-36">
              <Field label="Beginn (Uhrzeit)" value={form.startTime} onChangeText={(v) => set('startTime', v)} placeholder="HH:MM" editable={editable} />
            </View>
          ) : null}
        </View>
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Ende (Datum)" value={form.endDate} onChangeText={(v) => set('endDate', v)} placeholder="TT.MM.JJJJ" editable={editable} />
          </View>
          {!form.allDay ? (
            <View className="w-36">
              <Field label="Ende (Uhrzeit)" value={form.endTime} onChangeText={(v) => set('endTime', v)} placeholder="HH:MM" editable={editable} />
            </View>
          ) : null}
        </View>
        <Field label="Ort" value={form.location} onChangeText={(v) => set('location', v)} editable={editable} />
        <Field label="Notizen" value={form.description} onChangeText={(v) => set('description', v)} multiline editable={editable} />
      </Card>

      <SectionTitle>Wer ist dabei?</SectionTitle>
      <Card>
        <Muted>Ohne Auswahl ist es ein gemeinsamer Familientermin.</Muted>
        <View className="flex-row flex-wrap gap-2">
          {members.map((m) => (
            <Chip
              key={m.id}
              label={m.first_name}
              selected={form.participants.includes(m.id)}
              onPress={() => editable && toggleIn('participants', m.id)}
            />
          ))}
        </View>
        <ToggleRow
          label="Privat (nur für mich und die Teilnehmer sichtbar)"
          value={form.isPrivate}
          onChange={(v) => set('isPrivate', v)}
          disabled={!editable}
        />
      </Card>

      <SectionTitle>Wiederholung</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {RECURRENCE_OPTIONS.map((r) => (
            <Chip key={r.label} label={r.label} selected={form.recurrence === r.value} onPress={() => editable && set('recurrence', r.value)} />
          ))}
          {form.recurrence && !RECURRENCE_OPTIONS.some((r) => r.value === form.recurrence) ? (
            <Chip label="Eigene Regel" selected onPress={() => {}} />
          ) : null}
        </View>
      </Card>

      <SectionTitle>Erinnerungen</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2">
          {REMINDER_OPTIONS.map((r) => (
            <Chip
              key={r.minutes}
              label={r.label}
              selected={form.reminders.includes(r.minutes)}
              onPress={() => editable && toggleIn('reminders', r.minutes)}
            />
          ))}
        </View>
        <Muted>Erinnert werden die Teilnehmer – bei Familienterminen der Ersteller.</Muted>
      </Card>

      <ErrorBanner message={error} />
      {editable ? <Button label="Speichern" onPress={save} loading={busy === 'save'} /> : null}

      {id && event ? (
        <Card title="Löschen">
          {event.recurrence && occ && can('calendar', 'update') ? (
            <Button
              label="Nur diesen Termin entfernen"
              variant="secondary"
              loading={busy === 'skip'}
              onPress={() =>
                run('skip', async () => {
                  await api(`/calendar/events/${id}/skip`, { method: 'POST', json: { occurrence_start: occ } });
                  router.back();
                })
              }
            />
          ) : null}
          {can('calendar', 'delete') ? (
            confirmDelete ? (
              <View className="flex-row flex-wrap gap-2">
                <Button
                  label={event.recurrence ? 'Alle Termine der Serie löschen' : 'Endgültig löschen'}
                  variant="danger"
                  loading={busy === 'delete'}
                  onPress={() =>
                    run('delete', async () => {
                      await api(`/calendar/events/${id}`, { method: 'DELETE' });
                      router.back();
                    })
                  }
                />
                <Button label="Abbrechen" variant="secondary" onPress={() => setConfirmDelete(false)} />
              </View>
            ) : (
              <Button label={event.recurrence ? 'Serie löschen …' : 'Löschen …'} variant="danger" onPress={() => setConfirmDelete(true)} />
            )
          ) : null}
        </Card>
      ) : null}
    </Screen>
  );
}
