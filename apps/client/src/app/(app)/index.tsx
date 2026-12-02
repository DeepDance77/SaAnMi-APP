import type { UserPublic } from '@saanmi/shared-types';
import { FEATURE_AREA_LABELS, FEATURE_AREAS } from '@saanmi/shared-types';
import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { ServerStatus } from '@/components/ServerStatus';
import { Card, Muted, Screen, Title } from '@/components/ui';
import { api } from '@/lib/api';

function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Hallo';
  return 'Guten Abend';
}

/**
 * Startseite (Phase 2): persönliche Begrüßung, Familie, eigene Module.
 * Das vollständige, anpassbare Dashboard folgt in Phase 3.
 */
export default function HomeScreen() {
  const { user, can } = useAuth();
  const [family, setFamily] = useState<UserPublic[] | null>(null);

  useEffect(() => {
    if (!can('users', 'read')) return;
    api<UserPublic[]>('/users')
      .then(setFamily)
      .catch(() => setFamily(null));
  }, [can]);

  if (!user) return null;

  // Nur Module, für die der Benutzer mindestens Leserecht hat
  const modules = FEATURE_AREAS.filter(
    (a) => a !== 'users' && a !== 'dashboard' && can(a, 'read'),
  );

  return (
    <Screen>
      <View className="flex-row items-center gap-3">
        <Avatar user={user} size={56} />
        <View className="flex-1">
          <Title>
            {greeting()}, {user.first_name}!
          </Title>
          <Muted>Willkommen bei SaAnMi APP</Muted>
        </View>
      </View>

      <View className="flex-row flex-wrap gap-2">
        <Link href="/profile" asChild>
          <Pressable
            accessibilityRole="link"
            className="rounded-md bg-light-surfaceMuted px-3 py-2 dark:bg-dark-surfaceMuted"
          >
            <Text className="text-light-text dark:text-dark-text">Mein Profil</Text>
          </Pressable>
        </Link>
        {can('users', 'manage') ? (
          <Link href="/admin/users" asChild>
            <Pressable
              accessibilityRole="link"
              className="rounded-md bg-light-surfaceMuted px-3 py-2 dark:bg-dark-surfaceMuted"
            >
              <Text className="text-light-text dark:text-dark-text">Benutzerverwaltung</Text>
            </Pressable>
          </Link>
        ) : null}
      </View>

      {family ? (
        <Card title="Familie">
          <View className="flex-row flex-wrap gap-4">
            {family.map((m) => (
              <View key={m.id} className="items-center gap-1">
                <Avatar user={m} size={44} />
                <Text className="text-sm text-light-text dark:text-dark-text">{m.first_name}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <Card title="Deine Module">
        {modules.length === 0 ? (
          <Muted>Für dich sind noch keine Module freigegeben.</Muted>
        ) : (
          <View className="flex-row flex-wrap gap-2">
            {modules.map((area) => (
              <View
                key={area}
                className="rounded-md bg-light-surfaceMuted px-3 py-2 dark:bg-dark-surfaceMuted"
              >
                <Text className="text-sm text-light-textMuted dark:text-dark-textMuted">
                  {FEATURE_AREA_LABELS[area]}
                </Text>
              </View>
            ))}
          </View>
        )}
        <Muted>Die Module werden in den nächsten Phasen nach und nach freigeschaltet.</Muted>
      </Card>

      <ServerStatus />
    </Screen>
  );
}
