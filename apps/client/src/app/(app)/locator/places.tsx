import { PLACE_CATEGORY_LABELS } from '@saanmi/shared-types';
import type { FamilyPlaceOut } from '@saanmi/shared-types';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/auth/AuthContext';
import { Badge, Button, Card, EmptyState, ErrorBanner, ListItem, Screen } from '@/components/ui';
import { api } from '@/lib/api';

export default function PlacesScreen() {
  const { can, user } = useAuth();
  const [places, setPlaces] = useState<FamilyPlaceOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      api<FamilyPlaceOut[]>('/location/places')
        .then(setPlaces)
        .catch((e: Error) => setError(e.message));
    }, []),
  );

  return (
    <Screen>
      <ErrorBanner message={error} />
      {can('locator', 'create') ? (
        <Button label="Neuen Ort anlegen" onPress={() => router.push('/locator/place')} />
      ) : null}
      <Card>
        {places && places.length === 0 ? (
          <EmptyState icon="location" text="Noch keine Favoritenorte. Lege z. B. „Zuhause“ oder deine Arbeitsstelle an." />
        ) : null}
        {(places ?? []).map((p) => {
          const mine = p.rules.find((r) => r.user_id === user?.id);
          const subtitle = [
            PLACE_CATEGORY_LABELS[p.category],
            `${p.radius_m} m`,
            mine ? 'Meldungen für mich aktiv' : null,
            p.rules.length ? `${p.rules.length} überwacht` : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <ListItem
              key={p.id}
              icon={p.category === 'home' ? 'home' : p.category === 'work' ? 'briefcase' : 'location'}
              title={p.name}
              subtitle={subtitle}
              right={p.active ? undefined : <Badge label="deaktiviert" />}
              onPress={() => router.push({ pathname: '/locator/place', params: { id: p.id } })}
            />
          );
        })}
      </Card>
    </Screen>
  );
}
