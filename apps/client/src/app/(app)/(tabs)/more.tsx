import { router } from 'expo-router';

import { useAuth } from '@/auth/AuthContext';
import { Card, ListItem, Screen } from '@/components/ui';

/** „Mehr“ (nur Smartphone): weitere Bereiche, die nicht in die Tab-Leiste passen. */
export default function MoreScreen() {
  const { can } = useAuth();
  return (
    <Screen>
      <Card>
        {can('board', 'read') ? <ListItem icon="clipboard" title="Pinnwand" onPress={() => router.push('/board')} /> : null}
        {can('meals', 'read') ? <ListItem icon="restaurant" title="Essensplan und Rezepte" onPress={() => router.push('/meals')} /> : null}
        {can('budget', 'read') ? <ListItem icon="wallet" title="Haushaltsbudget" onPress={() => router.push('/budget')} /> : null}
        {can('wishlists', 'read') ? <ListItem icon="gift" title="Wunschlisten" onPress={() => router.push('/wishlists')} /> : null}
        {can('trips', 'read') ? <ListItem icon="airplane" title="Urlaub" onPress={() => router.push('/trips')} /> : null}
        {can('documents', 'read') ? <ListItem icon="folder" title="Dokumente" onPress={() => router.push('/documents')} /> : null}
        {can('gallery', 'read') ? <ListItem icon="images" title="Galerie" onPress={() => router.push('/gallery')} /> : null}
        {can('locator', 'read') ? <ListItem icon="map" title="Familienkarte" onPress={() => router.push('/locator')} /> : null}
        {can('tasks', 'read') ? <ListItem icon="checkbox" title="Aufgaben" onPress={() => router.push('/tasks')} /> : null}
        {can('users', 'read') ? <ListItem icon="people" title="Familie" onPress={() => router.push('/family')} /> : null}
        <ListItem icon="notifications" title="Benachrichtigungen" onPress={() => router.push('/notifications')} />
        <ListItem icon="settings" title="Einstellungen" onPress={() => router.push('/settings')} />
        {can('users', 'manage') ? (
          <ListItem icon="shield-checkmark" title="Benutzerverwaltung" onPress={() => router.push('/admin/users')} />
        ) : null}
      </Card>
    </Screen>
  );
}
