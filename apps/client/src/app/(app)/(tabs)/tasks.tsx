import type { Task } from '@saanmi/shared-types';
import { TASK_PRIORITY_LABELS } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { Badge, Button, Chip, EmptyState, ErrorBanner, Icon, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useFamily } from '@/lib/family';
import { useLatestRequest } from '@/lib/useLatest';
import { useThemeColors } from '@/theme/theme';

type Filter = 'mine' | 'open' | 'done';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'mine', label: 'Meine' },
  { value: 'open', label: 'Alle offenen' },
  { value: 'done', label: 'Erledigt' },
];

function TaskRow({ t, onToggle, canUpdate }: { t: Task; onToggle: () => void; canUpdate: boolean }) {
  const { byId } = useFamily();
  const { c } = useThemeColors();
  const done = t.status === 'done';
  return (
    <View className="flex-row items-center gap-3 rounded-md bg-light-surface p-3 dark:bg-dark-surface">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done, disabled: !canUpdate }}
        accessibilityLabel={`${t.title} ${done ? 'wieder öffnen' : 'erledigt'}`}
        disabled={!canUpdate}
        onPress={onToggle}
        hitSlop={8}
      >
        <Icon name={done ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={done ? c.success : c.textMuted} />
      </Pressable>
      <Pressable
        accessibilityRole="link"
        className="flex-1 gap-0.5"
        onPress={() => router.push({ pathname: '/tasks/edit', params: { id: t.id } })}
      >
        <Text className={`text-base ${done ? 'text-light-textMuted line-through dark:text-dark-textMuted' : 'text-light-text dark:text-dark-text'}`}>
          {t.title}
        </Text>
        <View className="flex-row flex-wrap items-center gap-2">
          {t.due_at ? (
            <Text className={`text-xs ${t.overdue ? 'font-semibold text-light-danger dark:text-dark-danger' : 'text-light-textMuted dark:text-dark-textMuted'}`}>
              {t.overdue ? 'Überfällig · ' : 'Fällig '}
              {formatDateTime(t.due_at)}
            </Text>
          ) : null}
          {t.priority !== 'normal' ? (
            <Badge label={TASK_PRIORITY_LABELS[t.priority]} tone={t.priority === 'high' ? 'warning' : 'muted'} />
          ) : null}
          {t.recurrence ? <Badge label="wiederkehrend" /> : null}
        </View>
      </Pressable>
      <View className="flex-row">
        {t.assignee_ids.slice(0, 3).map((id) => (byId[id] ? <Avatar key={id} user={byId[id]} size={24} /> : null))}
      </View>
    </View>
  );
}

export default function TasksScreen() {
  const { can } = useAuth();
  const [filter, setFilter] = useState<Filter>('mine');
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const latest = useLatestRequest();
  const load = useCallback(() => {
    const q = filter === 'mine' ? 'status=open&mine=true' : filter === 'open' ? 'status=open' : 'status=done';
    latest(
      api<Task[]>(`/tasks?${q}`),
      (r) => {
        setTasks(r);
        setError(null);
      },
      (e) => setError(e.message),
    );
  }, [filter, latest]);
  useFocusEffect(load);

  if (!can('tasks', 'read')) {
    return (
      <Screen>
        <EmptyState icon="lock-closed-outline" text="Für die Aufgaben fehlt dir die Berechtigung." />
      </Screen>
    );
  }

  const toggle = async (t: Task) => {
    try {
      await api(`/tasks/${t.id}/${t.status === 'done' ? 'reopen' : 'complete'}`, { method: 'POST' });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <View className="flex-row flex-wrap items-center gap-2">
        <View className="flex-1 flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {FILTERS.map((f) => (
            <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />
          ))}
        </View>
        {can('tasks', 'create') ? <Button label="Neue Aufgabe" onPress={() => router.push('/tasks/edit')} /> : null}
      </View>
      <ErrorBanner message={error} />
      {tasks?.length === 0 ? (
        <EmptyState
          icon="checkmark-done-outline"
          text={filter === 'done' ? 'Noch nichts erledigt.' : filter === 'mine' ? 'Keine offenen Aufgaben für dich. 🎉' : 'Keine offenen Aufgaben.'}
        />
      ) : null}
      {tasks?.map((t) => (
        <TaskRow key={t.id} t={t} onToggle={() => toggle(t)} canUpdate={can('tasks', 'update')} />
      ))}
    </Screen>
  );
}
