import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/auth/AuthContext';
import { Loading } from '@/components/ui';
import { useThemeColors } from '@/theme/theme';

/** Alle Bildschirme in (app) sind nur angemeldet erreichbar. */
export default function AppLayout() {
  const { state } = useAuth();
  const { c } = useThemeColors();

  if (state.status === 'loading') return <Loading />;
  if (state.status === 'signedOut') return <Redirect href="/login" />;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: c.surface },
        headerTintColor: c.text,
        contentStyle: { backgroundColor: c.background },
        headerBackTitle: 'Zurück',
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="profile" options={{ title: 'Mein Profil' }} />
      <Stack.Screen name="dashboard-edit" options={{ title: 'Startseite anpassen' }} />
      <Stack.Screen name="admin/users/index" options={{ title: 'Benutzerverwaltung' }} />
      <Stack.Screen name="admin/users/new" options={{ title: 'Neues Familienmitglied' }} />
      <Stack.Screen name="admin/users/[id]" options={{ title: 'Benutzer bearbeiten' }} />
    </Stack>
  );
}
