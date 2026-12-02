import type { TripOut } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/auth/AuthContext';
import { Badge, Button, Card, EmptyState, ErrorBanner, ListItem, Loading, Screen, SectionTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { dateRangeLabel, tripStatus } from '@/trips/form';

/** Urlaubsplaner: kommende und vergangene Urlaube. */
export default function TripsScreen() {
  const { can } = useAuth();
  const [trips, setTrips] = useState<TripOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<TripOut[]>('/trips')
      .then((t) => {
        setTrips(t);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useFocusEffect(load);
  useRealtimeEvent((e) => e.type === 'trip', load);

  if (!trips) return error ? <ErrorBanner message={error} /> : <Loading />;
  const withStatus = trips.map((t) => ({ t, s: tripStatus(t) }));
  const current = withStatus.filter((x) => x.s.kind !== 'past').sort((a, b) => a.t.start_date.localeCompare(b.t.start_date));
  const past = withStatus.filter((x) => x.s.kind === 'past');

  const item = ({ t, s }: (typeof withStatus)[number]) => (
    <ListItem
      key={t.id}
      icon="airplane"
      title={t.title}
      subtitle={[t.destination, dateRangeLabel(t), t.packing_total ? `Packliste ${t.packing_total - t.packing_open}/${t.packing_total}` : null]
        .filter(Boolean)
        .join(' · ')}
      right={<Badge label={s.label} tone={s.kind === 'running' ? 'primary' : 'muted'} />}
      onPress={() => router.push({ pathname: '/trips/[id]', params: { id: t.id } })}
    />
  );

  return (
    <Screen>
      <ErrorBanner message={error} />
      {can('trips', 'create') ? <Button label="Neuen Urlaub planen" onPress={() => router.push('/trips/edit')} /> : null}
      <SectionTitle>Geplant</SectionTitle>
      <Card>
        {current.length === 0 ? <EmptyState icon="airplane-outline" text="Noch kein Urlaub geplant." /> : current.map(item)}
      </Card>
      {past.length ? (
        <>
          <SectionTitle>Vergangen</SectionTitle>
          <Card>{past.map(item)}</Card>
        </>
      ) : null}
    </Screen>
  );
}
