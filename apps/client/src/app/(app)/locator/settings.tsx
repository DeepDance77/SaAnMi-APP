import type { LocationSettingsOut, UserPublic } from '@saanmi/shared-types';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import {
  Button,
  Card,
  Chip,
  ErrorBanner,
  Muted,
  Screen,
  SectionTitle,
  SuccessBanner,
  ToggleRow,
} from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useFamily } from '@/lib/family';
import { useLocationSharing } from '@/locator/LocationSharing';

const DURATIONS: { label: string; hours: number | null }[] = [
  { label: 'Unbegrenzt', hours: null },
  { label: '1 Stunde', hours: 1 },
  { label: '8 Stunden', hours: 8 },
  { label: '24 Stunden', hours: 24 },
];
const RETENTION = [1, 7, 30, 90];

function inHours(h: number) {
  return new Date(Date.now() + h * 3600_000).toISOString();
}

/** Zweistufige Bestätigung ohne Browser-Dialog. */
function ConfirmButton({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm: () => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!armed) return <Button label={label} variant="secondary" onPress={() => setArmed(true)} />;
  return (
    <View className="flex-row flex-wrap gap-2">
      <Button
        label={confirm}
        variant="danger"
        loading={busy}
        onPress={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setArmed(false);
          }
        }}
      />
      <Button label="Abbrechen" variant="secondary" onPress={() => setArmed(false)} />
    </View>
  );
}

export default function LocatorSettingsScreen() {
  const { user, can } = useAuth();
  const { members } = useFamily();
  const { settings, update, reload } = useLocationSharing();
  const [duration, setDuration] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, success?: string) => {
    setError(null);
    setDone(null);
    try {
      await fn();
      if (success) setDone(success);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!settings) return <Screen><Muted>Wird geladen …</Muted></Screen>;
  const s = settings;
  const others = members.filter((m) => m.id !== user?.id && m.is_active);
  const selectedIds = new Set(s.viewers.map((v) => v.user_id));
  const isChild = user?.role === 'child';

  const toggleViewer = (id: string, on: boolean) => {
    const next = on ? [...selectedIds, id] : [...selectedIds].filter((x) => x !== id);
    void run(() => update({ viewers: next.map((user_id) => ({ user_id })) }));
  };

  return (
    <Screen>
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />

      <Card title="Standortfreigabe">
        <ToggleRow
          label="Meinen Standort mit der Familie teilen"
          value={s.sharing !== 'off'}
          disabled={s.consent_required}
          onChange={(on) =>
            void run(() =>
              update(on ? { sharing: 'on', sharing_until: duration ? inHours(duration) : null } : { sharing: 'off' }),
            )
          }
        />
        {s.consent_required ? (
          <Muted>Für Kinderkonten muss ein Elternteil zuerst zustimmen. Deine Eltern finden das in ihren Standort-Einstellungen.</Muted>
        ) : null}
        {s.sharing === 'off' && !s.consent_required ? (
          <>
            <SectionTitle>Dauer der Freigabe</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              {DURATIONS.map((d) => (
                <Chip key={d.label} label={d.label} selected={duration === d.hours} onPress={() => setDuration(d.hours)} />
              ))}
            </View>
          </>
        ) : null}
        {s.sharing_until ? <Muted>{`Endet automatisch: ${formatDateTime(s.sharing_until)}`}</Muted> : null}
        {s.sharing === 'on' ? (
          <>
            <SectionTitle>Pausieren</SectionTitle>
            <View className="flex-row flex-wrap gap-2">
              <Button label="1 Stunde" variant="secondary" onPress={() => void run(() => update({ sharing: 'paused', paused_until: inHours(1) }))} />
              <Button label="8 Stunden" variant="secondary" onPress={() => void run(() => update({ sharing: 'paused', paused_until: inHours(8) }))} />
              <Button label="Bis ich fortsetze" variant="secondary" onPress={() => void run(() => update({ sharing: 'paused', paused_until: null }))} />
            </View>
          </>
        ) : null}
        {s.sharing === 'paused' ? (
          <>
            <Muted>{s.paused_until ? `Pausiert bis ${formatDateTime(s.paused_until)}` : 'Pausiert bis du fortsetzt'}</Muted>
            <Button label="Fortsetzen" onPress={() => void run(() => update({ sharing: 'on' }))} />
          </>
        ) : null}
        <Muted>
          {Platform.OS === 'web'
            ? 'Im Browser wird dein Standort nur übertragen, solange SaAnMi geöffnet ist.'
            : 'Für Meldungen bei Ankunft und Abfahrt erlaube den Standortzugriff „Immer“. Android zeigt während der Freigabe eine dauerhafte Benachrichtigung, iOS einen Standortindikator.'}
        </Muted>
      </Card>

      <Card title="Wer darf meinen Standort sehen?">
        <View className="flex-row flex-wrap gap-2">
          <Chip label="Ganze Familie" selected={s.visibility === 'family'} onPress={() => void run(() => update({ visibility: 'family' }))} />
          <Chip label="Nur ausgewählte" selected={s.visibility === 'selected'} onPress={() => void run(() => update({ visibility: 'selected' }))} />
        </View>
        {s.visibility === 'selected'
          ? others.map((m: UserPublic) => (
              <ToggleRow key={m.id} label={m.display_name} value={selectedIds.has(m.id)} onChange={(on) => toggleViewer(m.id, on)} />
            ))
          : null}
        {isChild ? <Muted>Deine Eltern sehen deinen Standort immer, solange du ihn teilst.</Muted> : null}
        <ToggleRow label="Akkustand mitteilen" value={s.share_battery} onChange={(v) => void run(() => update({ share_battery: v }))} />
      </Card>

      <Card title="Standortverlauf">
        <ToggleRow label="Verlauf speichern" value={s.history_enabled} onChange={(v) => void run(() => update({ history_enabled: v }))} />
        <Muted>Ohne Verlauf wird nur dein letzter Standort gespeichert. Den Verlauf siehst nur du.</Muted>
        <SectionTitle>Automatisch löschen nach</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {RETENTION.map((d) => (
            <Chip
              key={d}
              label={d === 1 ? '1 Tag' : `${d} Tagen`}
              selected={s.history_retention_days === d}
              onPress={() => void run(() => update({ history_retention_days: d }))}
            />
          ))}
        </View>
        <ConfirmButton
          label="Verlauf löschen"
          confirm="Verlauf endgültig löschen"
          onConfirm={() => run(() => api('/location/history', { method: 'DELETE' }), 'Verlauf gelöscht.')}
        />
        <ConfirmButton
          label="Alle meine Standortdaten löschen"
          confirm="Alles endgültig löschen"
          onConfirm={() =>
            run(async () => {
              await api('/location/data', { method: 'DELETE' });
              await reload();
            }, 'Alle Standortdaten gelöscht (letzter Standort, Verlauf, Ankünfte/Abfahrten und Meldungen).')
          }
        />
      </Card>

      {can('users', 'manage') ? <ChildConsent onError={setError} /> : null}
    </Screen>
  );
}

/** Eltern: Zustimmung für Kinderkonten. Die Freigabe selbst schaltet das Kind ein. */
function ChildConsent({ onError }: { onError: (m: string) => void }) {
  const { members } = useFamily();
  const children = members.filter((m) => m.role === 'child' && m.is_active);
  const [state, setState] = useState<Record<string, LocationSettingsOut>>({});
  const childIds = children.map((c) => c.id).join(',');

  useEffect(() => {
    const ids = childIds ? childIds.split(',') : [];
    Promise.all(ids.map((id) => api<LocationSettingsOut>(`/location/settings/${id}`)))
      .then((list) => setState(Object.fromEntries(list.map((x) => [x.user_id, x]))))
      .catch((e: Error) => onError(e.message));
  }, [childIds, onError]);

  if (children.length === 0) return null;
  const label = { on: 'teilt', paused: 'pausiert', off: 'teilt nicht' } as const;
  return (
    <Card title="Kinderkonten">
      <Muted>
        Kinder können ihren Standort erst teilen, wenn ein Elternteil zustimmt. Einschalten muss das Kind selbst auf seinem
        Gerät. Bitte die rechtlichen Vorgaben für Minderjährige beachten.
      </Muted>
      {children.map((c) => {
        const s = state[c.id];
        const consent = !!s?.guardian_consent_at;
        return (
          <ToggleRow
            key={c.id}
            label={`${c.first_name}: Zustimmung${s ? ` (${label[s.sharing]})` : ''}`}
            value={consent}
            onChange={(v) =>
              void api<LocationSettingsOut>(`/location/consent/${c.id}`, { method: 'PUT', json: { consent: v } })
                .then((x) => setState((p) => ({ ...p, [c.id]: x })))
                .catch((e: Error) => onError(e.message))
            }
          />
        );
      })}
    </Card>
  );
}
