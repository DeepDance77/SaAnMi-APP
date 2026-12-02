import type {
  NotificationSettings,
  SessionView,
  ThemePreference,
  UserMe,
} from '@saanmi/shared-types';
import { NOTIFICATION_LABELS, ROLE_LABELS } from '@saanmi/shared-types';
import { validatePassword } from '@saanmi/validation';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import {
  Body,
  Button,
  Card,
  Chip,
  ErrorBanner,
  Field,
  Muted,
  Screen,
  SuccessBanner,
  ToggleRow,
} from '@/components/ui';
import { api } from '@/lib/api';
import { pickImageForm } from '@/lib/upload';

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Wie System' },
  { value: 'light', label: 'Hell' },
  { value: 'dark', label: 'Dunkel' },
];

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function ProfileScreen() {
  const { user, setUser, logout } = useAuth();
  const [firstName, setFirstName] = useState(user?.first_name ?? '');
  const [lastName, setLastName] = useState(user?.last_name ?? '');
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, setBusy] = useState<string | null>(null);

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok?: string; err?: string }>({});

  const [sessions, setSessions] = useState<SessionView[]>([]);

  const loadSessions = useCallback(() => {
    api<SessionView[]>('/me/sessions')
      .then(setSessions)
      .catch(() => setSessions([]));
  }, []);
  useEffect(loadSessions, [loadSessions]);

  if (!user) return null;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setMsg({});
    try {
      await fn();
    } catch (e) {
      setMsg({ err: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const patchMe = (body: Partial<Pick<UserMe, 'first_name' | 'last_name' | 'settings' | 'notification_settings'>>) =>
    api<UserMe>('/me', { method: 'PATCH', json: body }).then(setUser);

  const saveName = () =>
    run('name', async () => {
      await patchMe({ first_name: firstName, last_name: lastName });
      setMsg({ ok: 'Name gespeichert.' });
    });

  const changeAvatar = () =>
    run('avatar', async () => {
      const form = await pickImageForm();
      if (!form) return;
      setUser(await api<UserMe>('/me/avatar', { method: 'PUT', form }));
      setMsg({ ok: 'Profilbild aktualisiert.' });
    });

  const removeAvatar = () =>
    run('avatar-del', async () => {
      setUser(await api<UserMe>('/me/avatar', { method: 'DELETE' }));
    });

  const setNotification = (key: keyof NotificationSettings, value: boolean) =>
    run('notify', () => patchMe({ notification_settings: { ...user.notification_settings, [key]: value } }));

  const changePassword = async () => {
    setPwMsg({});
    const v = validatePassword(newPw);
    if (!v.ok) return setPwMsg({ err: v.errors[0] });
    if (newPw !== newPw2) return setPwMsg({ err: 'Die neuen Passwörter stimmen nicht überein.' });
    setBusy('pw');
    try {
      await api('/me/password', {
        method: 'PUT',
        json: { current_password: currentPw, new_password: newPw },
      });
      setCurrentPw('');
      setNewPw('');
      setNewPw2('');
      setPwMsg({ ok: 'Passwort geändert. Alle anderen Geräte wurden abgemeldet.' });
      loadSessions();
    } catch (e) {
      setPwMsg({ err: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const revoke = (id: string) =>
    run('session', async () => {
      await api(`/me/sessions/${id}`, { method: 'DELETE' });
      loadSessions();
    });

  return (
    <Screen>
      <Card>
        <View className="flex-row items-center gap-4">
          <Avatar user={user} size={72} />
          <View className="flex-1 gap-1">
            <Body>{user.display_name}</Body>
            <Muted>
              @{user.username} · {ROLE_LABELS[user.role]}
            </Muted>
            <Muted>{user.email}</Muted>
          </View>
        </View>
        <View className="flex-row flex-wrap gap-2">
          <Button label="Profilbild ändern" variant="secondary" onPress={changeAvatar} loading={busy === 'avatar'} />
          {user.has_avatar ? (
            <Button label="Profilbild entfernen" variant="secondary" onPress={removeAvatar} loading={busy === 'avatar-del'} />
          ) : null}
        </View>
      </Card>

      <ErrorBanner message={msg.err} />
      <SuccessBanner message={msg.ok} />

      <Card title="Persönliche Daten">
        <Field label="Vorname" value={firstName} onChangeText={setFirstName} />
        <Field label="Nachname" value={lastName} onChangeText={setLastName} />
        <Muted>Benutzername, E-Mail und Rolle kann nur ein Administrator ändern.</Muted>
        <Button label="Speichern" onPress={saveName} loading={busy === 'name'} />
      </Card>

      <Card title="Darstellung">
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {THEMES.map((t) => (
            <Chip
              key={t.value}
              label={t.label}
              selected={user.settings.theme === t.value}
              onPress={() => run('theme', () => patchMe({ settings: { ...user.settings, theme: t.value } }))}
            />
          ))}
        </View>
        <Muted>Wird gespeichert; die manuelle Umschaltung wird in Phase 3 aktiv. Bis dahin gilt die Systemeinstellung.</Muted>
      </Card>

      <Card title="Benachrichtigungen">
        {(Object.keys(NOTIFICATION_LABELS) as (keyof NotificationSettings)[]).map((key) => (
          <ToggleRow
            key={key}
            label={NOTIFICATION_LABELS[key]}
            value={user.notification_settings[key]}
            onChange={(v) => setNotification(key, v)}
            disabled={busy === 'notify'}
          />
        ))}
        <Muted>Push-Nachrichten werden ab Phase 4 verschickt.</Muted>
      </Card>

      <Card title="Passwort ändern">
        <Field label="Aktuelles Passwort" value={currentPw} onChangeText={setCurrentPw} secureTextEntry autoComplete="current-password" />
        <Field label="Neues Passwort (mind. 10 Zeichen)" value={newPw} onChangeText={setNewPw} secureTextEntry autoComplete="new-password" />
        <Field label="Neues Passwort wiederholen" value={newPw2} onChangeText={setNewPw2} secureTextEntry autoComplete="new-password" />
        <ErrorBanner message={pwMsg.err} />
        <SuccessBanner message={pwMsg.ok} />
        <Button label="Passwort ändern" onPress={changePassword} loading={busy === 'pw'} />
      </Card>

      <Card title="Angemeldete Geräte">
        {sessions.map((s) => (
          <View key={s.id} className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Body>
                {s.device_name ?? (s.client_type === 'web' ? 'Browser' : 'App')}
                {s.current ? ' (dieses Gerät)' : ''}
              </Body>
              <Muted>Zuletzt aktiv: {formatDate(s.last_used_at)}</Muted>
            </View>
            {!s.current ? (
              <Button label="Abmelden" variant="secondary" onPress={() => revoke(s.id)} />
            ) : null}
          </View>
        ))}
      </Card>

      <Button label="Abmelden" variant="danger" onPress={logout} />
    </Screen>
  );
}
