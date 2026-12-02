import { PLACE_CATEGORY_LABELS } from '@saanmi/shared-types';
import type {
  FamilyMemberLocation,
  FamilyPlaceOut,
  GeocodeResult,
  PlaceCategory,
  PlaceRuleOut,
  ShortcutLinks,
  UserPublic,
} from '@saanmi/shared-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import {
  Button,
  Card,
  Chip,
  ErrorBanner,
  Field,
  ListItem,
  Muted,
  Screen,
  SectionTitle,
  SuccessBanner,
  ToggleRow,
} from '@/components/ui';
import * as Clipboard from 'expo-clipboard';

import { absoluteApiUrl, api } from '@/lib/api';
import { parseTime } from '@/lib/berlin';
import { useFamily } from '@/lib/family';
import LocatorMap from '@/locator/LocatorMap';
import type { MapMember } from '@/locator/geo';

const RADII = [100, 200, 500];
const CATEGORIES = Object.keys(PLACE_CATEGORY_LABELS) as PlaceCategory[];

/** Favoritenort anlegen/bearbeiten: über die Karte oder die Adresssuche. */
export default function PlaceScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { can, user } = useAuth();
  const [place, setPlace] = useState<FamilyPlaceOut | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('home');
  const [address, setAddress] = useState('');
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [radius, setRadius] = useState(150);
  const [customRadius, setCustomRadius] = useState('');
  const [active, setActive] = useState(true);
  const [results, setResults] = useState<GeocodeResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const apply = useCallback((p: FamilyPlaceOut) => {
    setPlace(p);
    setName(p.name);
    setCategory(p.category);
    setAddress(p.address ?? '');
    setPoint({ latitude: p.latitude, longitude: p.longitude });
    setRadius(p.radius_m);
    setActive(p.active);
  }, []);

  useEffect(() => {
    if (!id) return;
    api<FamilyPlaceOut>(`/location/places/${id}`)
      .then(apply)
      .catch((e: Error) => setError(e.message));
  }, [id, apply]);

  // Neuer Ort: eigenen Standort zeigen, damit man „hier“ direkt antippen kann
  const { byId, colorOf } = useFamily();
  const [me, setMe] = useState<MapMember[]>([]);
  useEffect(() => {
    if (id || !user) return;
    api<FamilyMemberLocation[]>('/location/family')
      .then((list) => {
        const own = list.find((f) => f.user_id === user.id)?.location;
        const u = byId[user.id] ?? user;
        if (own)
          setMe([
            {
              id: user.id,
              user: u,
              color: colorOf(user.id),
              latitude: own.latitude,
              longitude: own.longitude,
              accuracy_m: own.accuracy_m,
              stale: own.stale,
              simulated: own.simulated,
            },
          ]);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  const editable = place ? place.can_edit : can('locator', 'create');

  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      const r = await api<GeocodeResult[]>(`/location/geocode?q=${encodeURIComponent(address.trim())}`);
      setResults(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };

  const effectiveRadius = customRadius ? Number(customRadius) : radius;
  const radiusError =
    customRadius && (!Number.isFinite(effectiveRadius) || effectiveRadius < 50 || effectiveRadius > 5000)
      ? 'Radius zwischen 50 und 5000 Metern'
      : null;

  const save = async () => {
    if (!name.trim()) return setError('Bitte einen Namen eingeben');
    if (!point) return setError('Bitte den Ort auf der Karte antippen oder eine Adresse suchen');
    if (radiusError) return setError(radiusError);
    setSaving(true);
    setError(null);
    const body = {
      name: name.trim(),
      category,
      address: address.trim() || null,
      latitude: point.latitude,
      longitude: point.longitude,
      radius_m: Math.round(effectiveRadius),
      active,
    };
    try {
      if (place) {
        apply(await api<FamilyPlaceOut>(`/location/places/${place.id}`, { method: 'PATCH', json: body }));
        setDone('Gespeichert.');
      } else {
        const created = await api<FamilyPlaceOut>('/location/places', { method: 'POST', json: body });
        router.replace({ pathname: '/locator/place', params: { id: created.id } });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!place) return;
    try {
      await api(`/location/places/${place.id}`, { method: 'DELETE' });
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const pick = useMemo(() => (point ? { ...point, radius_m: radiusError ? radius : effectiveRadius } : null), [point, radius, effectiveRadius, radiusError]);

  return (
    <Screen>
      <ErrorBanner message={error} />
      <SuccessBanner message={done} />
      <Card title={place ? 'Ort bearbeiten' : 'Neuer Ort'}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="z. B. Arbeitsstelle Andreas" editable={editable} />
        <SectionTitle>Art des Ortes</SectionTitle>
        <View className="flex-row flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <Chip key={c} label={PLACE_CATEGORY_LABELS[c]} selected={category === c} onPress={() => editable && setCategory(c)} />
          ))}
        </View>
        <Field label="Adresse" value={address} onChangeText={setAddress} placeholder="Straße, Ort" editable={editable} />
        {editable ? (
          <Button label="Adresse suchen" variant="secondary" loading={searching} disabled={address.trim().length < 3} onPress={search} />
        ) : null}
        {results && results.length === 0 ? <Muted>Nichts gefunden. Du kannst den Ort auch auf der Karte antippen.</Muted> : null}
        {(results ?? []).map((r) => (
          <ListItem
            key={`${r.latitude},${r.longitude}`}
            icon="pin"
            title={r.label}
            onPress={() => {
              setPoint({ latitude: r.latitude, longitude: r.longitude });
              setAddress(r.label);
              setResults(null);
            }}
          />
        ))}
        <Muted>Adresssuche: © OpenStreetMap-Mitwirkende (Nominatim)</Muted>
      </Card>

      <LocatorMap
        members={me}
        places={[]}
        pick={pick}
        onPressMap={editable ? (latitude, longitude) => setPoint({ latitude, longitude }) : undefined}
        height={300}
      />
      <Muted testID="place-point">
        {point
          ? `Mittelpunkt: ${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`
          : 'Tippe auf die Karte, um den Mittelpunkt zu setzen.'}
      </Muted>

      <Card title="Radius">
        <View className="flex-row flex-wrap gap-2">
          {RADII.map((r) => (
            <Chip
              key={r}
              label={`${r} m`}
              selected={!customRadius && radius === r}
              onPress={() => {
                if (!editable) return;
                setRadius(r);
                setCustomRadius('');
              }}
            />
          ))}
        </View>
        <Field
          label="Eigener Radius (Meter)"
          keyboardType="number-pad"
          value={customRadius}
          onChangeText={(t) => setCustomRadius(t.replace(/[^0-9]/g, ''))}
          placeholder={RADII.includes(radius) ? '' : String(radius)}
          error={radiusError}
          editable={editable}
        />
        <Muted>Kleinere Radien melden genauer, brauchen aber guten GPS-Empfang. Empfohlen: 150–200 m.</Muted>
        {place ? <ToggleRow label="Ort aktiv" value={active} onChange={setActive} disabled={!editable} /> : null}
        {editable ? <Button label="Speichern" onPress={save} loading={saving} /> : null}
        {place && editable ? (
          armedDelete ? (
            <View className="flex-row flex-wrap gap-2">
              <Button label="Ort endgültig löschen" variant="danger" onPress={remove} />
              <Button label="Abbrechen" variant="secondary" onPress={() => setArmedDelete(false)} />
            </View>
          ) : (
            <Button label="Ort löschen" variant="secondary" onPress={() => setArmedDelete(true)} />
          )
        ) : null}
      </Card>

      {place ? <Rules place={place} onChanged={apply} onError={setError} meId={user?.id} /> : null}
    </Screen>
  );
}

/** Meldungen an diesem Ort: für mich selbst (und als Elternteil für Kinder). */
function Rules({
  place,
  onChanged,
  onError,
  meId,
}: {
  place: FamilyPlaceOut;
  onChanged: (p: FamilyPlaceOut) => void;
  onError: (m: string) => void;
  meId?: string;
}) {
  const { members } = useFamily();
  const { user } = useAuth();
  const subjects = members.filter(
    (m) => m.is_active && (m.id === meId || (user?.role === 'admin' && m.role === 'child')),
  );
  return (
    <>
      {subjects.map((s) => (
        <RuleEditor
          key={s.id}
          place={place}
          subject={s}
          isMe={s.id === meId}
          rule={place.rules.find((r) => r.user_id === s.id) ?? null}
          others={members.filter((m) => m.id !== s.id && m.is_active && m.role !== 'guest')}
          onChanged={onChanged}
          onError={onError}
        />
      ))}
    </>
  );
}

const STATE_LABEL = { inside: 'ist gerade dort', outside: 'ist gerade nicht dort', unknown: 'noch unbekannt' } as const;

function RuleEditor({
  place,
  subject,
  isMe,
  rule,
  others,
  onChanged,
  onError,
}: {
  place: FamilyPlaceOut;
  subject: UserPublic;
  isMe: boolean;
  rule: PlaceRuleOut | null;
  others: UserPublic[];
  onChanged: (p: FamilyPlaceOut) => void;
  onError: (m: string) => void;
}) {
  const [arrival, setArrival] = useState(rule?.notify_arrival ?? true);
  const [departure, setDeparture] = useState(rule?.notify_departure ?? true);
  const [arrIds, setArrIds] = useState<string[]>(rule?.arrival_recipient_ids ?? others.map((o) => o.id));
  const [depIds, setDepIds] = useState<string[]>(rule?.departure_recipient_ids ?? others.map((o) => o.id));
  const [quietStart, setQuietStart] = useState(rule?.quiet_start?.slice(0, 5) ?? '');
  const [quietEnd, setQuietEnd] = useState(rule?.quiet_end?.slice(0, 5) ?? '');
  const [saved, setSaved] = useState(false);
  const who = isMe ? 'mich' : subject.first_name;
  const url = `/location/places/${place.id}/rules/${subject.id}`;

  const save = async () => {
    setSaved(false);
    const qs = quietStart ? parseTime(quietStart) : null;
    const qe = quietEnd ? parseTime(quietEnd) : null;
    if ((quietStart && !qs) || (quietEnd && !qe) || !!qs !== !!qe) {
      onError('Ruhezeit bitte als Beginn und Ende im Format HH:MM angeben');
      return;
    }
    const fmt = (t: { hour: number; minute: number } | null) =>
      t ? `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}` : null;
    try {
      onChanged(
        await api<FamilyPlaceOut>(url, {
          method: 'PUT',
          json: {
            notify_arrival: arrival,
            notify_departure: departure,
            arrival_recipient_ids: arrIds,
            departure_recipient_ids: depIds,
            quiet_start: fmt(qs),
            quiet_end: fmt(qe),
          },
        }),
      );
      setSaved(true);
    } catch (e) {
      onError((e as Error).message);
    }
  };

  const toggle = (list: string[], set: (l: string[]) => void, id: string, on: boolean) =>
    set(on ? [...new Set([...list, id])] : list.filter((x) => x !== id));

  return (
    <Card title={isMe ? 'Meldungen für mich' : `Meldungen für ${subject.first_name}`}>
      <ToggleRow
        label={`${isMe ? 'Mich' : subject.first_name} an diesem Ort erkennen`}
        value={!!rule}
        onChange={(on) =>
          void (on ? save() : api<FamilyPlaceOut>(url, { method: 'DELETE' }).then(onChanged).catch((e: Error) => onError(e.message)))
        }
      />
      {rule ? (
        <>
          <Muted>{`Zustand: ${subject.first_name} ${STATE_LABEL[rule.state]}`}</Muted>
          <ToggleRow label="Ankunft melden" value={arrival} onChange={setArrival} />
          {arrival ? (
            <>
              <SectionTitle>Ankunft erhalten</SectionTitle>
              {others.map((o) => (
                <ToggleRow
                  key={o.id}
                  label={`${o.first_name} (Ankunft)`}
                  value={arrIds.includes(o.id)}
                  onChange={(on) => toggle(arrIds, setArrIds, o.id, on)}
                />
              ))}
            </>
          ) : null}
          <ToggleRow label="Abfahrt melden" value={departure} onChange={setDeparture} />
          {departure ? (
            <>
              <SectionTitle>Abfahrt erhalten</SectionTitle>
              {others.map((o) => (
                <ToggleRow
                  key={o.id}
                  label={`${o.first_name} (Abfahrt)`}
                  value={depIds.includes(o.id)}
                  onChange={(on) => toggle(depIds, setDepIds, o.id, on)}
                />
              ))}
            </>
          ) : null}
          <SectionTitle>Keine Meldungen in dieser Zeit (optional)</SectionTitle>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Field label="Ruhezeit von" value={quietStart} onChangeText={setQuietStart} placeholder="22:00" />
            </View>
            <View className="flex-1">
              <Field label="Ruhezeit bis" value={quietEnd} onChangeText={setQuietEnd} placeholder="06:00" />
            </View>
          </View>
          <Button label={`Meldungen für ${who} speichern`} onPress={save} />
          {saved ? <Text className="text-light-success dark:text-dark-success">Gespeichert.</Text> : null}
          <IphoneShortcut place={place} subject={subject} rule={rule} onChanged={onChanged} onError={onError} />
        </>
      ) : (
        <Muted>Bei Ankunft und Abfahrt werden die ausgewählten Familienmitglieder benachrichtigt.</Muted>
      )}
    </Card>
  );
}

/**
 * iPhone ohne Apple Developer Program: Die Kurzbefehle-App erkennt Ankommen/Verlassen selbst
 * und ruft einen geheimen Link auf. Kostenlos, einmal pro Ort einzurichten.
 */
function IphoneShortcut({
  place,
  subject,
  rule,
  onChanged,
  onError,
}: {
  place: FamilyPlaceOut;
  subject: UserPublic;
  rule: PlaceRuleOut;
  onChanged: (p: FamilyPlaceOut) => void;
  onError: (m: string) => void;
}) {
  const [links, setLinks] = useState<ShortcutLinks | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const url = `/location/places/${place.id}/rules/${subject.id}/shortcut`;

  const create = async () => {
    try {
      setLinks(await api<ShortcutLinks>(url, { method: 'POST' }));
      onChanged(await api<FamilyPlaceOut>(`/location/places/${place.id}`));
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const remove = async () => {
    try {
      await api(url, { method: 'DELETE' });
      setLinks(null);
      onChanged(await api<FamilyPlaceOut>(`/location/places/${place.id}`));
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const copy = async (label: string, text: string) => {
    await Clipboard.setStringAsync(text);
    setCopied(label);
  };

  return (
    <View className="gap-2" testID="iphone-shortcut">
      <SectionTitle>iPhone: Ankunft und Abfahrt per Kurzbefehl (kostenlos)</SectionTitle>
      <Muted>
        Auf dem iPhone meldet die Kurzbefehle-App das Ankommen und Verlassen dieses Ortes – auch wenn SaAnMi
        geschlossen ist. Vorausgesetzt, die Standortfreigabe ist aktiv.
      </Muted>
      {rule.has_shortcut && !links ? <Muted>Eingerichtet. Neue Links machen die alten ungültig.</Muted> : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={rule.has_shortcut ? 'Neue Links erstellen' : 'Links für Kurzbefehl erstellen'}
          variant="secondary"
          onPress={create}
        />
        {rule.has_shortcut ? <Button label="Links löschen" variant="secondary" onPress={remove} /> : null}
      </View>
      {links ? (
        <View className="gap-2">
          <Muted>Diese Links werden nur jetzt angezeigt. Behandle sie wie ein Passwort.</Muted>
          {(
            [
              ['Ankommen', absoluteApiUrl(links.arrive_path)],
              ['Verlassen', absoluteApiUrl(links.leave_path)],
            ] as const
          ).map(([label, value]) => (
            <View key={label} className="gap-1">
              <Text selectable className="text-sm text-light-text dark:text-dark-text" testID={`shortcut-${label}`}>
                {`${label}: ${value}`}
              </Text>
              <Button
                label={copied === label ? `Link „${label}“ kopiert ✓` : `Link „${label}“ kopieren`}
                variant="secondary"
                onPress={() => void copy(label, value)}
              />
            </View>
          ))}
          <Muted>
            {[
              'So richtest du es auf dem iPhone ein (je einmal für „Ankommen“ und „Verlassen“):',
              '1. App „Kurzbefehle“ öffnen → „Automation“ → „+“.',
              `2. „Ankommen“ bzw. „Verlassen“ wählen, Ort „${place.name}“ suchen und den Kreis anpassen.`,
              '3. „Sofort ausführen“ wählen (ältere iOS-Versionen fragen jedes Mal nach).',
              '4. Aktion „Inhalte von URL abrufen“ hinzufügen, den passenden Link einfügen, Methode „POST“.',
              '5. Fertig. Bei Ankunft bzw. Abfahrt erhalten die eingestellten Familienmitglieder eine Meldung.',
            ].join('\n')}
          </Muted>
        </View>
      ) : null}
    </View>
  );
}
