import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';

import { useAuth } from '@/auth/AuthContext';
import { SideMenuButton } from '@/components/SideMenu';
import type { IconName } from '@/components/ui';
import { useResponsiveLayout } from '@/lib/layout';
import { useUnreadMessages } from '@/lib/notifications';
import { useThemeColors } from '@/theme/theme';

const icon = (name: IconName) => {
  function TabIcon({ color, size }: { color: unknown; size: number }) {
    return <Ionicons name={name} size={size} color={color as string} />;
  }
  return TabIcon;
};

/**
 * Hauptnavigation:
 * - Smartphone: 5 Tabs unten (Start, Kalender, Einkauf, Nachrichten, Mehr) und zusätzlich
 *   ☰ oben links: Seitenmenü mit allen Bereichen
 * - Tablet/Desktop: Seitenleiste links mit allen Bereichen – nur wenn Breite UND Höhe reichen
 *   (Handy quer oder große Systemschrift -> Leiste unten, siehe lib/layout.ts)
 * Bereiche ohne Berechtigung werden ausgeblendet (das Backend prüft zusätzlich).
 */
export default function TabsLayout() {
  const { sidebar: wide } = useResponsiveLayout();
  const { c } = useThemeColors();
  const { can } = useAuth();
  const unreadMessages = useUnreadMessages();
  // Ohne Berechtigung: Route komplett ausblenden (href: null).
  // Am Handy nur unter „Mehr“: Route bleibt erreichbar, nur die Schaltfläche in der Leiste fehlt
  // (href: null würde die Route selbst entfernen – im Browser-Test entdeckt).
  const show = (allowed: boolean) => (allowed ? undefined : null);
  const phoneHidden = wide ? {} : { tabBarItemStyle: { display: 'none' as const } };

  return (
    <Tabs
      screenOptions={{
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.textMuted,
        tabBarActiveBackgroundColor: wide ? c.surfaceMuted : 'transparent',
        tabBarStyle: {
          backgroundColor: c.surface,
          borderColor: c.border,
          ...(wide ? { minWidth: 200, paddingTop: 12 } : {}),
        },
        tabBarLabelPosition: wide ? 'beside-icon' : 'below-icon',
        headerStyle: { backgroundColor: c.surface },
        headerLeft: wide ? undefined : () => <SideMenuButton />,
        headerTintColor: c.text,
        sceneStyle: { backgroundColor: c.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Start', headerTitle: 'SaAnMi APP', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="calendar" options={{ title: 'Kalender', tabBarIcon: icon('calendar'), href: show(can('calendar', 'read')) }} />
      <Tabs.Screen name="tasks" options={{ title: 'Aufgaben', tabBarIcon: icon('checkbox'), href: show(can('tasks', 'read')), ...phoneHidden }} />
      <Tabs.Screen name="shopping" options={{ title: 'Einkauf', tabBarIcon: icon('cart'), href: show(can('shopping', 'read')) }} />
      <Tabs.Screen
        name="messages"
        options={{
          title: 'Nachrichten',
          tabBarIcon: icon('chatbubbles'),
          href: show(can('messages', 'read')),
          tabBarBadge: unreadMessages ? unreadMessages : undefined,
        }}
      />
      <Tabs.Screen
        name="trips"
        options={{ title: 'Urlaub', tabBarIcon: icon('airplane'), href: show(can('trips', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen
        name="documents"
        options={{ title: 'Dokumente', tabBarIcon: icon('folder'), href: show(can('documents', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen
        name="gallery"
        options={{ title: 'Galerie', tabBarIcon: icon('images'), href: show(can('gallery', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen
        name="board"
        options={{ title: 'Pinnwand', tabBarIcon: icon('clipboard'), href: show(can('board', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen
        name="meals"
        options={{ title: 'Essensplan', tabBarIcon: icon('restaurant'), href: show(can('meals', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen
        name="budget"
        options={{ title: 'Budget', tabBarIcon: icon('wallet'), href: show(can('budget', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen
        name="wishlists"
        options={{ title: 'Wunschlisten', tabBarIcon: icon('gift'), href: show(can('wishlists', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen
        name="locator"
        options={{ title: 'Familienkarte', tabBarIcon: icon('map'), href: show(can('locator', 'read')), ...phoneHidden }}
      />
      <Tabs.Screen name="family" options={{ title: 'Familie', tabBarIcon: icon('people'), href: show(can('users', 'read')), ...phoneHidden }} />
      <Tabs.Screen name="settings" options={{ title: 'Einstellungen', tabBarIcon: icon('settings'), ...phoneHidden }} />
      <Tabs.Screen
        name="more"
        options={{ title: 'Mehr', tabBarIcon: icon('menu'), ...(wide ? { tabBarItemStyle: { display: 'none' as const } } : {}) }}
      />
    </Tabs>
  );
}
