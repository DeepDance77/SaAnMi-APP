import type { Task, TaskInput, TaskPriority } from '@saanmi/shared-types';
import { RECURRENCE_OPTIONS, REMINDER_OPTIONS, TASK_PRIORITY_LABELS } from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, Chip, ErrorBanner, Field, Loading, Muted, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { berlinIso, dateText, parseGermanDate, parseTime, timeText } from '@/lib/berlin';
import { useFamily } from '@/lib/family';

interface Form {
  title: string;
  description: string;
  dueDate: string;
  dueTime: string;
  priority: TaskPriority;
  recurrence: string | null;
  assignees: string[];
  reminders: number[];
}

function toInput(f: Form): TaskInput | string {
  if (!f.title.trim()) return 'Bitte einen Titel eingeben.';
  let due: string | null = null;
  if (f.dueDate.trim()) {
    const d = parseGermanDate(f.dueDate);
    if (!d) return 'Fälligkeitsdatum bitte als TT.MM.JJJJ eingeben.';
    const t = f.dueTime.trim() ? parseTime(f.dueTime) : { hour: 18, minute: 0 };
    if (!t) return 'Uhrzeit bitte als HH:MM eingeben.';
    due = berlinIso(d.year, d.month, d.day, t.hour, t.minute);
  }
  if (f.recurrence && !due) return 'Wiederkehrende Aufgaben brauchen eine Fälligkeit.';
  return {
    title: f.title.trim(),
    description: f.description.trim() || null,
    due_at: due,
    priority: f.priority,
    recurrence: f.recurrence,
    assignee_ids: f.assignees,
    reminder_minutes: due ? f.reminders.filter((m) => m > 0) : [],
  };
}

export default function TaskEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { can } = useAuth();
  const { members } = useFamily();
  const [task, setTask] = useState<Task | null>(null);
  const [form, setForm] = useState<Form | null>(
    id ? null : { title: '', description: '', dueDate: '', dueTime: '', priority: 'normal', recurrence: null, assignees: [], reminders: [] },
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api<Task>(`/tasks/${id}`)
      .then((t) => {
        setTask(t);
        setForm({
          title: t.title,
          description: t.description ?? '',
          dueDate: t.due_at ? dateText(t.due_at) : '',
          dueTime: t.due_at ? timeText(t.due_at) : '',
          priority: t.priority,
          recurrence: t.recurrence,
          assignees: t.assignee_ids,
          reminders: t.reminder_minutes,
        });
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (!form) return error ? <Screen><ErrorBanner message={error} /></Screen> : <Loading />;
  const editable = id ? can('tasks', 'update') : can('tasks', 'create');
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const toggleIn = (k: 'assignees' | 'reminders', v: string | number) =>
    setForm((f) => {
      if (!f) return f;
      const list = f[k] as (string | number)[];
      return { ...f, [k]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] };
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
    const input = toInput(form);
    if (typeof input === 'string') return setError(input);
    return run('save', async () => {
      await api(id ? `/tasks/${id}` : '/tasks', { method: id ? 'PATCH' : 'POST', json: input });
      router.back();
    });
  };

  return (
    <Screen>
      <Card>
        <Field label="Aufgabe" value={form.title} onChangeText={(v) => set('title', v)} editable={editable} />
        <Field label="Beschreibung" value={form.description} onChangeText={(v) => set('description', v)} multiline editable={editable} />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Fällig am (optional)" value={form.dueDate} onChangeText={(v) => set('dueDate', v)} placeholder="TT.MM.JJJJ" editable={editable} />
          </View>
          <View className="w-36">
            <Field label="Fällig um (Uhrzeit)" value={form.dueTime} onChangeText={(v) => set('dueTime', v)} placeholder="18:00" editable={editable} />
          </View>
        </View>
        <Muted>Priorität</Muted>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {(['low', 'normal', 'high'] as TaskPriority[]).map((p) => (
            <Chip key={p} label={TASK_PRIORITY_LABELS[p]} selected={form.priority === p} onPress={() => editable && set('priority', p)} />
          ))}
        </View>
      </Card>

      <SectionTitle>Wer ist zuständig?</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2">
          {members.map((m) => (
            <Chip key={m.id} label={m.first_name} selected={form.assignees.includes(m.id)} onPress={() => editable && toggleIn('assignees', m.id)} />
          ))}
        </View>
        <Muted>Zuständige erhalten eine Benachrichtigung.</Muted>
      </Card>

      <SectionTitle>Wiederholung und Erinnerung</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {RECURRENCE_OPTIONS.map((r) => (
            <Chip key={r.label} label={r.label} selected={form.recurrence === r.value} onPress={() => editable && set('recurrence', r.value)} />
          ))}
        </View>
        <View className="flex-row flex-wrap gap-2">
          {REMINDER_OPTIONS.filter((r) => r.minutes > 0).map((r) => (
            <Chip key={r.minutes} label={r.label} selected={form.reminders.includes(r.minutes)} onPress={() => editable && toggleIn('reminders', r.minutes)} />
          ))}
        </View>
        <Muted>Bei Fälligkeit gibt es immer eine Meldung; Erinnerungen kommen zusätzlich vorher.</Muted>
      </Card>

      <ErrorBanner message={error} />
      {editable ? <Button label="Speichern" onPress={save} loading={busy === 'save'} /> : null}
      {id && task && can('tasks', 'delete') ? (
        <Button
          label="Aufgabe löschen"
          variant="danger"
          loading={busy === 'delete'}
          onPress={() =>
            run('delete', async () => {
              await api(`/tasks/${id}`, { method: 'DELETE' });
              router.back();
            })
          }
        />
      ) : null}
    </Screen>
  );
}
