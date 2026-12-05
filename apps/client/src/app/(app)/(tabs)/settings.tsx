import type { NotificationSettings, SessionView, ThemePreference, UserMe } from '@saanmi/shared-types';
import { NOTIFICATION_LABELS } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { AndroidAppCard } from '@/components/AndroidApp';
import { FamilyLogoSettings } from '@/components/FamilyLogo';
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
import { disableWebPush, enableWebPush, webPushState } from '@/lib/webpush';
import type { WebPushState } from '@/lib/webpush';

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

      {can('users', 'manage') ? (
        <>
          <SectionTitle>Familienlogo (Startseite)</SectionTitle>
          <FamilyLogoSettings />
        </>
      ) : null}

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

      <SectionTitle>Chat</SectionTitle>
      <Card>
        <ToggleRow
          label="Online-Status zeigen"
          value={user.settings.show_online !== false}
          disabled={busy}
          onChange={(v) => patch({ settings: { ...user.settings, show_online: v } })}
        />
        <Muted>
          Andere sehen, wann du in der App bist und wann zuletzt. Ausgeschaltet sieht niemand deinen Status. Nachrichten
          verschwinden nach 72 Stunden – auch auf dem Server.
        </Muted>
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
      {Platform.OS === 'web' ? (
        <WebPushCard />
      ) : (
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
      )}

      {Platform.OS !== 'ios' ? (
        <>
          <SectionTitle>Android-App</SectionTitle>
          <AndroidAppCard />
        </>
      ) : null}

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

const WEB_PUSH_TEXT: Record<WebPushState, string> = {
  enabled: 'Aktiv – dieser Browser erhält Push-Nachrichten.',
  available: 'Push-Nachrichten sind für diesen Browser möglich.',
  needs_home_screen:
    'iPhone/iPad: Push gibt es kostenlos, wenn SaAnMi als App auf dem Home-Bildschirm liegt (iOS 16.4 oder neuer).',
  not_configured: 'Push im Browser ist auf dem Server noch nicht eingerichtet (VAPID-Schlüssel fehlen).',
  denied: 'Benachrichtigungen sind in diesem Browser blockiert. Bitte in den Browser- bzw. Systemeinstellungen erlauben.',
  unsupported: 'Dieser Browser unterstützt keine Push-Nachrichten. Der Verlauf in der App zeigt alle Meldungen.',
};

/** Web-Push: kostenlos, auch für iPhones (als Web-App auf dem Home-Bildschirm). */
function WebPushCard() {
  const [state, setState] = useState<WebPushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    webPushState()
      .then((s) => {
        if (!cancelled) setState(s);
      })
      .catch(() => {
        if (!cancelled) setState('unsupported');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (fn: () => Promise<WebPushState | void>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      setState(next ?? (await webPushState()));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Muted testID="push-status">{state ? WEB_PUSH_TEXT[state] : 'Wird geprüft …'}</Muted>
      {state === 'needs_home_screen' ? (
        <Muted>
          {'So geht es: In Safari unten auf „Teilen“ tippen → „Zum Home-Bildschirm“ → „Hinzufügen“. ' +
            'Dann SaAnMi über das neue Symbol öffnen, anmelden und hier „Push aktivieren“ tippen.'}
        </Muted>
      ) : null}
      {state === 'available' ? (
        <Button label="Push aktivieren" loading={busy} onPress={() => run(enableWebPush)} />
      ) : null}
      {state === 'enabled' ? (
        <Button label="Push in diesem Browser abschalten" variant="secondary" loading={busy} onPress={() => run(disableWebPush)} />
      ) : null}
      <ErrorBanner message={error} />
    </Card>
  );
}
