import type { UserPublic } from '@saanmi/shared-types';
import { ROLE_LABELS } from '@saanmi/shared-types';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { Card, EmptyState, ErrorBanner, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';

/** Familienübersicht. Später ergänzt um Standort, Akkustand und letzte Aktivität (Phase 6). */
export default function FamilyScreen() {
  const { user, can } = useAuth();
  const [members, setMembers] = useState<UserPublic[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = can('users', 'read');

  useFocusEffect(
    useCallback(() => {
      if (!allowed) return;
      api<UserPublic[]>('/users')
        .then((m) => {
          setMembers(m);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, [allowed]),
  );

  if (!allowed) {
    return (
      <Screen>
        <EmptyState icon="lock-closed-outline" text="Für die Familienübersicht fehlt dir die Berechtigung." />
      </Screen>
    );
  }

  return (
    <Screen>
      <ErrorBanner message={error} />
      <Card>
        {members?.map((m) => (
          <View key={m.id} className="flex-row items-center gap-3 py-2">
            <Avatar user={m} size={48} />
            <View className="flex-1">
              <Text className="text-base text-light-text dark:text-dark-text">
                {m.display_name}
                {m.id === user?.id ? ' (du)' : ''}
              </Text>
              <Muted>{ROLE_LABELS[m.role]}</Muted>
            </View>
          </View>
        ))}
        {members?.length === 0 ? <Muted>Noch keine Familienmitglieder.</Muted> : null}
      </Card>
    </Screen>
  );
}
