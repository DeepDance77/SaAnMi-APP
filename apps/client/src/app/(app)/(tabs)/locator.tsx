import type { FamilyMemberLocation, FamilyPlaceOut, GeofenceEventOut } from '@saanmi/shared-types';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { Badge, Button, Card, EmptyState, ErrorBanner, ListItem, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { timeText } from '@/lib/berlin';
import { useFamily } from '@/lib/family';
import { useRealtimeEvent } from '@/lib/realtime';
import { useLocationSharing } from '@/locator/LocationSharing';
import LocatorMap from '@/locator/LocatorMap';
import { accuracyLabel, ageLabel } from '@/locator/geo';
import type { MapMember } from '@/locator/geo';
import { BACKGROUND_SUPPORTED, sendNow } from '@/locator/tracking';

const MOTION: Record<string, string> = { moving: 'unterwegs', stationary: 'ruht', unknown: '' };

/** SaAnMi Family Locator: Live-Karte, Familienliste, letzte Ankünfte/Abfahrten. */
export default function LocatorScreen() {
  const { user } = useAuth();
  const { byId, colorOf } = useFamily();
  const { settings, tracking, update } = useLocationSharing();
  const [family, setFamily] = useState<FamilyMemberLocation[]>([]);
  const [places, setPlaces] = useState<FamilyPlaceOut[]>([]);
  const [events, setEvents] = useState<GeofenceEventOut[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([
      api<FamilyMemberLocation[]>('/location/family'),
      api<FamilyPlaceOut[]>('/location/places'),
      api<GeofenceEventOut[]>('/location/events?limit=10'),
    ])
      .then(([f, p, e]) => {
        setFamily(f);
        setPlaces(p);
        setEvents(e);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);
  // Zeitangaben („vor 3 Min.“) und Veraltet-Kennzeichnung aktuell halten
  useEffect(() => {
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);
  useRealtimeEvent((e) => e.type === 'location' || e.type === 'notification', load);

  const mapMembers: MapMember[] = useMemo(
    () =>
      family
        .filter((f) => f.location && byId[f.user_id])
        .map((f) => ({
          id: f.user_id,
          user: byId[f.user_id],
          color: colorOf(f.user_id),
          latitude: f.location!.latitude,
          longitude: f.location!.longitude,
          accuracy_m: f.location!.accuracy_m,
          stale: f.location!.stale,
          simulated: f.location!.simulated,
        })),
    [family, byId, colorOf],
  );
  const mapPlaces = useMemo(
    () => places.map((p) => ({ id: p.id, name: p.name, latitude: p.latitude, longitude: p.longitude, radius_m: p.radius_m, active: p.active })),
    [places],
  );

  const pause = async (hours: number) => {
    setBusy(true);
    try {
      await update({ sharing: 'paused', paused_until: new Date(Date.now() + hours * 3600_000).toISOString() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const resume = async () => {
    setBusy(true);
    try {
      await update({ sharing: 'on' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sharing = settings?.sharing ?? 'off';
  const modeText =
    tracking.mode === 'background'
      ? 'Auch im Hintergrund, solange die Freigabe aktiv ist.'
      : Platform.OS === 'web'
        ? 'Im Browser nur, solange SaAnMi geöffnet ist.'
        : BACKGROUND_SUPPORTED && tracking.permission === 'foreground_only'
          ? 'Nur solange die App geöffnet ist („Immer erlauben“ fehlt).'
          : '';

  return (
    <Screen wide>
      {/* Eigener Freigabestatus: immer sichtbar (keine heimliche Ortung) */}
      <Card>
        <View testID="sharing-status" className="gap-2">
          {sharing === 'on' ? (
            <>
              <Text className="text-base font-semibold text-light-success dark:text-dark-success">● Du teilst deinen Standort</Text>
              {modeText ? <Muted>{modeText}</Muted> : null}
              {settings?.sharing_until ? <Muted>{`Freigabe endet automatisch um ${timeText(settings.sharing_until)} Uhr.`}</Muted> : null}
              {tracking.permission === 'denied' ? (
                <ErrorBanner message="Der Standortzugriff ist auf diesem Gerät nicht erlaubt. Bitte in den Geräteeinstellungen freigeben." />
              ) : null}
              {tracking.lastError ? <Muted>{tracking.lastError}</Muted> : null}
              {tracking.lastSentAt ? <Muted>{`Zuletzt gesendet: ${timeText(tracking.lastSentAt)} Uhr`}</Muted> : null}
              <View className="flex-row flex-wrap gap-2">
                <Button label="1 Std. pausieren" variant="secondary" onPress={() => pause(1)} loading={busy} />
                <Button label="Jetzt aktualisieren" variant="secondary" onPress={() => void sendNow().then(load)} />
              </View>
            </>
          ) : sharing === 'paused' ? (
            <>
              <Text className="text-base font-semibold text-light-warning dark:text-dark-warning">
                {settings?.paused_until ? `Pausiert bis ${timeText(settings.paused_until)} Uhr` : 'Freigabe pausiert'}
              </Text>
              <Muted>Niemand sieht gerade deinen Standort.</Muted>
              <Button label="Fortsetzen" onPress={resume} loading={busy} />
            </>
          ) : (
            <>
              <Text className="text-base font-semibold text-light-text dark:text-dark-text">Du teilst deinen Standort nicht</Text>
              <Muted>
                {settings?.consent_required
                  ? 'Für dein Konto muss zuerst ein Elternteil zustimmen.'
                  : 'Du entscheidest selbst, ob und mit wem du ihn teilst.'}
              </Muted>
            </>
          )}
          <View className="flex-row flex-wrap gap-2">
            <Button label="Standort-Einstellungen" variant="secondary" onPress={() => router.push('/locator/settings')} />
            <Button label="Favoritenorte" variant="secondary" onPress={() => router.push('/locator/places')} />
          </View>
        </View>
      </Card>

      <ErrorBanner message={error} />

      <LocatorMap
        members={mapMembers}
        places={mapPlaces}
        selectedId={selected}
        onSelectMember={setSelected}
        height={Platform.OS === 'web' ? 420 : 340}
      />

      <Card title="Familie">
        {family.length === 0 ? <EmptyState icon="people" text="Noch keine Familienmitglieder." /> : null}
        {family.map((f) => {
          const u = byId[f.user_id];
          if (!u) return null;
          const loc = f.location;
          const own = f.user_id === user?.id;
          let line: string;
          if (loc) {
            const where = f.at_place ?? MOTION[loc.motion] ?? '';
            line = [where, ageLabel(loc.age_seconds), accuracyLabel(loc.accuracy_m)].filter(Boolean).join(' · ');
          } else if (f.status === 'paused') line = 'Freigabe pausiert';
          else if (f.status === 'on') line = 'Noch kein Standort übermittelt';
          else line = own ? 'Du teilst deinen Standort nicht' : 'Teilt den Standort nicht';
          return (
            <Pressable
              key={f.user_id}
              accessibilityRole="button"
              accessibilityLabel={`${u.first_name}: ${line}`}
              testID={`member-${u.username}`}
              onPress={() => loc && setSelected(f.user_id)}
              className={`flex-row items-center gap-3 rounded-md p-2 ${selected === f.user_id ? 'bg-light-surfaceMuted dark:bg-dark-surfaceMuted' : ''}`}
            >
              <Avatar user={u} size={40} />
              <View className="flex-1 gap-1">
                <Text className="text-base font-medium text-light-text dark:text-dark-text">
                  {own ? `${u.first_name} (du)` : u.first_name}
                </Text>
                <Muted>{line}</Muted>
                <View className="flex-row flex-wrap gap-1">
                  {loc?.stale ? <Badge label="veraltet" tone="warning" /> : null}
                  {loc?.simulated ? <Badge label="Simulation – kein echter Standort" tone="warning" /> : null}
                  {loc?.battery_level != null ? (
                    <Badge label={`Akku ${Math.round(loc.battery_level * 100)} %${loc.battery_charging ? ' ⚡' : ''}`} />
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        })}
        <Muted>Standorte werden nicht sekundengenau aktualisiert – iOS und Android begrenzen die Ortung im Hintergrund.</Muted>
      </Card>

      <Card title="Ankünfte und Abfahrten">
        {events.length === 0 ? <EmptyState icon="flag" text="Noch keine Meldungen." /> : null}
        {events.map((e) => (
          <ListItem
            key={e.id}
            icon={e.kind === 'arrival' ? 'enter' : 'exit'}
            title={e.text}
            subtitle={`${timeText(e.occurred_at)} Uhr · ${e.place_name}`}
          />
        ))}
      </Card>
    </Screen>
  );
}
