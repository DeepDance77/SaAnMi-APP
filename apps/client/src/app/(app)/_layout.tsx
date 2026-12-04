import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/auth/AuthContext';
import { Loading } from '@/components/ui';
import { FamilyProvider } from '@/lib/family';
import { NotificationsProvider } from '@/lib/notifications';
import { RealtimeProvider } from '@/lib/realtime';
import { LocationSharingProvider } from '@/locator/LocationSharing';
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
          <LocationSharingProvider>
            <AppStack />
          </LocationSharingProvider>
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
      <Stack.Screen name="admin/android" options={{ title: 'Android-App bereitstellen' }} />
      <Stack.Screen name="notifications" options={{ title: 'Benachrichtigungen' }} />
      <Stack.Screen name="calendar/edit" options={{ title: 'Termin' }} />
      <Stack.Screen name="tasks/edit" options={{ title: 'Aufgabe' }} />
      <Stack.Screen name="shopping/[id]" options={{ title: 'Einkaufsliste' }} />
      <Stack.Screen name="shopping/stores" options={{ title: 'Geschäfte' }} />
      <Stack.Screen name="trips/[id]" options={{ title: 'Urlaub' }} />
      <Stack.Screen name="trips/edit" options={{ title: 'Urlaub planen' }} />
      <Stack.Screen name="documents/[id]" options={{ title: 'Dokument' }} />
      <Stack.Screen name="documents/upload" options={{ title: 'Dokument hochladen' }} />
      <Stack.Screen name="gallery/[id]" options={{ title: 'Album' }} />
      <Stack.Screen name="gallery/photo" options={{ title: 'Foto' }} />
      <Stack.Screen name="gallery/album-edit" options={{ title: 'Album' }} />
      <Stack.Screen name="wishlists/[id]" options={{ title: 'Wunschliste' }} />
      <Stack.Screen name="wishlists/edit" options={{ title: 'Wunschliste' }} />
      <Stack.Screen name="wishlists/item" options={{ title: 'Wunsch' }} />
      <Stack.Screen name="meals/recipes" options={{ title: 'Rezepte' }} />
      <Stack.Screen name="meals/recipe" options={{ title: 'Rezept' }} />
      <Stack.Screen name="meals/recipe-edit" options={{ title: 'Rezept bearbeiten' }} />
      <Stack.Screen name="meals/plan-entry" options={{ title: 'Essen planen' }} />
      <Stack.Screen name="board/new" options={{ title: 'Neuer Beitrag' }} />
      <Stack.Screen name="board/[id]" options={{ title: 'Beitrag' }} />
      <Stack.Screen name="budget/entry" options={{ title: 'Buchung' }} />
      <Stack.Screen name="budget/book" options={{ title: 'Haushaltsbuch' }} />
      <Stack.Screen name="budget/recurring" options={{ title: 'Daueraufträge' }} />
      <Stack.Screen name="locator/settings" options={{ title: 'Standort-Einstellungen' }} />
      <Stack.Screen name="locator/places" options={{ title: 'Favoritenorte' }} />
      <Stack.Screen name="locator/place" options={{ title: 'Ort' }} />
      <Stack.Screen name="messages/new" options={{ title: 'Neue Unterhaltung' }} />
      <Stack.Screen name="messages/[id]" options={{ title: 'Unterhaltung' }} />
    </Stack>
  );
}
