import type { UserAdmin } from '@saanmi/shared-types';
import { ROLE_LABELS } from '@saanmi/shared-types';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/Avatar';
import { Button, Card, ErrorBanner, Muted, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { router } from 'expo-router';

export default function UsersScreen() {
  const { can } = useAuth();
  const [users, setUsers] = useState<UserAdmin[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      api<UserAdmin[]>('/admin/users')
        .then((u) => {
          setUsers(u);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, []),
  );

  if (!can('users', 'manage')) {
    return (
      <Screen>
        <ErrorBanner message="Dafür fehlt dir die Berechtigung." />
      </Screen>
    );
  }

  return (
    <Screen>
      <Button label="Familienmitglied hinzufügen" onPress={() => router.push('/admin/users/new')} />
      <ErrorBanner message={error} />
      <Card>
        {users?.map((u) => (
          <Link key={u.id} href={{ pathname: '/admin/users/[id]', params: { id: u.id } }} asChild>
            <Pressable accessibilityRole="link" className="flex-row items-center gap-3 py-2">
              <Avatar user={u} size={40} />
              <View className="flex-1">
                <Text className="text-base text-light-text dark:text-dark-text">
                  {u.display_name}
                </Text>
                <Muted>
                  @{u.username} · {ROLE_LABELS[u.role]}
                  {!u.is_active ? ' · deaktiviert' : ''}
                  {u.locked_until && new Date(u.locked_until) > new Date() ? ' · gesperrt' : ''}
                </Muted>
              </View>
            </Pressable>
          </Link>
        ))}
        {users?.length === 0 ? <Muted>Noch keine Benutzer.</Muted> : null}
      </Card>
    </Screen>
  );
}
