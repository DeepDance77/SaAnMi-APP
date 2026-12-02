import { colors } from '@saanmi/design-system';
import { Redirect, Stack } from 'expo-router';
import { useColorScheme } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Loading } from '@/components/ui';

/** Alle Bildschirme in (app) sind nur angemeldet erreichbar. */
export default function AppLayout() {
  const { state } = useAuth();
  const c = colors[useColorScheme() === 'dark' ? 'dark' : 'light'];

  if (state.status === 'loading') return <Loading />;
  if (state.status === 'signedOut') return <Redirect href="/login" />;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: c.surface },
        headerTintColor: c.text,
        contentStyle: { backgroundColor: c.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'SaAnMi APP' }} />
      <Stack.Screen name="profile" options={{ title: 'Mein Profil' }} />
      <Stack.Screen name="admin/users/index" options={{ title: 'Benutzerverwaltung' }} />
      <Stack.Screen name="admin/users/new" options={{ title: 'Neues Familienmitglied' }} />
      <Stack.Screen name="admin/users/[id]" options={{ title: 'Benutzer bearbeiten' }} />
    </Stack>
  );
}
