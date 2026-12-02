import type { NotificationSettings, SessionView, ThemePreference, UserMe } from '@saanmi/shared-types';
import { NOTIFICATION_LABELS } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { ServerStatus } from '@/components/ServerStatus';
import {
  Button,
  Card,
  Chip,
  ErrorBanner,
  ListItem,
  Muted,
  Screen,
  SectionTitle,
  ToggleRow,
} from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useNotifications } from '@/lib/notifications';

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Wie System' },
  { value: 'light', label: 'Hell' },
  { value: 'dark', label: 'Dunkel' },
];

export default function SettingsScreen() {
  const { user, setUser, logout, can } = useAuth();
  const { push, retryPush } = useNotifications();
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSessions = useCallback(() => {
    api<SessionView[]>('/me/sessions')
      .then(setSessions)
      .catch(() => setSessions([]));
  }, []);
  useFocusEffect(loadSessions);

  if (!user) return null;

  const patch = async (body: Partial<Pick<UserMe, 'settings' | 'notification_settings'>>) => {
    setBusy(true);
    setError(null);
    try {
      setUser(await api<UserMe>('/me', { method: 'PATCH', json: body }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    try {
      await api(`/me/sessions/${id}`, { method: 'DELETE' });
      loadSessions();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <ErrorBanner message={error} />

      <SectionTitle>Konto</SectionTitle>
      <Card>
        <ListItem icon="person-circle" title="Mein Profil" subtitle="Name, Profilbild, Passwort" onPress={() => router.push('/profile')} />
        <ListItem icon="grid" title="Startseite anpassen" subtitle="Kacheln und Reihenfolge" onPress={() => router.push('/dashboard-edit')} />
        <ListItem icon="notifications" title="Benachrichtigungsverlauf" onPress={() => router.push('/notifications')} />
        {can('users', 'manage') ? (
          <ListItem
            icon="shield-checkmark"
            title="Benutzerverwaltung"
            subtitle="Familienmitglieder, Rollen, Berechtigungen"
            onPress={() => router.push('/admin/users')}
          />
        ) : null}
      </Card>

      <SectionTitle>Darstellung</SectionTitle>
      <Card>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {THEMES.map((t) => (
            <Chip
              key={t.value}
              label={t.label}
              selected={user.settings.theme === t.value}
              onPress={() => patch({ settings: { ...user.settings, theme: t.value } })}
            />
          ))}
        </View>
        <Muted>Gilt sofort und auf allen deinen Geräten.</Muted>
      </Card>

      <SectionTitle>Benachrichtigungen</SectionTitle>
      <Card>
        {(Object.keys(NOTIFICATION_LABELS) as (keyof NotificationSettings)[]).map((key) => (
          <ToggleRow
            key={key}
            label={NOTIFICATION_LABELS[key]}
            value={user.notification_settings[key]}
            disabled={busy}
            onChange={(v) => patch({ notification_settings: { ...user.notification_settings, [key]: v } })}
          />
        ))}
        <Muted>Abgeschaltete Arten erscheinen weiterhin im Verlauf in der App, aber ohne Push.</Muted>
      </Card>

      <SectionTitle>Push auf diesem Gerät</SectionTitle>
      <Card>
        <Muted testID="push-status">
          {push === null
            ? 'Wird geprüft …'
            : push.status === 'active'
              ? 'Aktiv – dieses Gerät erhält Push-Nachrichten.'
              : push.reason}
        </Muted>
        {push && (push.status === 'denied' || push.status === 'error') ? (
          <Button label="Erneut versuchen" variant="secondary" onPress={retryPush} />
        ) : null}
      </Card>

      <SectionTitle>Angemeldete Geräte</SectionTitle>
      <Card>
        {sessions.map((s) => (
          <ListItem
            key={s.id}
            icon={s.client_type === 'web' ? 'desktop-outline' : 'phone-portrait-outline'}
            title={`${s.device_name ?? (s.client_type === 'web' ? 'Browser' : 'App')}${s.current ? ' (dieses Gerät)' : ''}`}
            subtitle={`Zuletzt aktiv: ${formatDateTime(s.last_used_at)}`}
            right={!s.current ? <Button label="Abmelden" variant="secondary" onPress={() => revoke(s.id)} /> : undefined}
          />
        ))}
      </Card>

      <SectionTitle>System</SectionTitle>
      <ServerStatus />

      <Button label="Abmelden" variant="danger" onPress={logout} />
    </Screen>
  );
}
