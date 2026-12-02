import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/auth/AuthContext';
import { Loading } from '@/components/ui';
import { FamilyProvider } from '@/lib/family';
import { NotificationsProvider } from '@/lib/notifications';
import { RealtimeProvider } from '@/lib/realtime';
import { useThemeColors } from '@/theme/theme';

/** Alle Bildschirme in (app) sind nur angemeldet erreichbar. */
export default function AppLayout() {
  const { state } = useAuth();

  if (state.status === 'loading') return <Loading />;
  if (state.status === 'signedOut') return <Redirect href="/login" />;

  return (
    <FamilyProvider>
      <RealtimeProvider>
        <NotificationsProvider>
          <AppStack />
        </NotificationsProvider>
      </RealtimeProvider>
    </FamilyProvider>
  );
}

function AppStack() {
  const { c } = useThemeColors();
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
      <Stack.Screen name="notifications" options={{ title: 'Benachrichtigungen' }} />
      <Stack.Screen name="calendar/edit" options={{ title: 'Termin' }} />
      <Stack.Screen name="tasks/edit" options={{ title: 'Aufgabe' }} />
      <Stack.Screen name="shopping/[id]" options={{ title: 'Einkaufsliste' }} />
      <Stack.Screen name="shopping/stores" options={{ title: 'Geschäfte' }} />
      <Stack.Screen name="messages/new" options={{ title: 'Neue Unterhaltung' }} />
      <Stack.Screen name="messages/[id]" options={{ title: 'Unterhaltung' }} />
    </Stack>
  );
}
