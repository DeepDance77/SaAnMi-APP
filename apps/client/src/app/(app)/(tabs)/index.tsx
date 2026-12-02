import { columnsFor } from '@saanmi/design-system';
import type { UserPublic } from '@saanmi/shared-types';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { EmptyState, IconButton, Muted, Screen, Title } from '@/components/ui';
import { WidgetCard } from '@/dashboard/WidgetCard';
import { visibleWidgets } from '@/dashboard/widgets';
import { api } from '@/lib/api';
import { greeting, todayLabel } from '@/lib/format';

/** Familien-Dashboard: persönliche Begrüßung und anpassbare Kacheln je Berechtigung. */
export default function DashboardScreen() {
  const { user, can } = useAuth();
  const { width } = useWindowDimensions();
  const [family, setFamily] = useState<UserPublic[] | null>(null);

  const canReadFamily = can('users', 'read');
  useEffect(() => {
    if (!canReadFamily) return;
    api<UserPublic[]>('/users')
      .then(setFamily)
      .catch(() => setFamily([]));
  }, [canReadFamily]);

  if (!user) return null;
  const widgets = visibleWidgets(user.settings.dashboard_widgets, can);
  const columns = columnsFor(width);
  const basis = `${100 / columns}%` as const;

  return (
    <Screen wide>
      <View className="flex-row items-center gap-3">
        <Avatar user={user} size={56} />
        <View className="flex-1">
          <Title>
            {greeting()}, {user.first_name}!
          </Title>
          <Muted>{todayLabel()}</Muted>
        </View>
        <IconButton icon="options" label="Startseite anpassen" onPress={() => router.push('/dashboard-edit')} />
      </View>

      {widgets.length === 0 ? (
        <EmptyState icon="grid-outline" text="Keine Kacheln ausgewählt. Tippe oben rechts auf „Startseite anpassen“." />
      ) : (
        <View className="-m-2 flex-row flex-wrap">
          {widgets.map((id) => (
            <View key={id} style={{ width: basis }} className="p-2">
              <WidgetCard id={id} family={family} />
            </View>
          ))}
        </View>
      )}
      <Text className="text-center text-xs text-light-textMuted dark:text-dark-textMuted">
        Die Inhalte der Kacheln werden mit den nächsten Phasen nach und nach freigeschaltet.
      </Text>
    </Screen>
  );
}
