import { layoutFor } from '@saanmi/design-system';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import type { IconName } from '@/components/ui';
import { useThemeColors } from '@/theme/theme';

const icon =
  (name: IconName) =>
  ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} size={size} color={color as string} />;

/**
 * Hauptnavigation:
 * - Smartphone: Tab-Leiste unten
 * - Tablet/Desktop: Seitenleiste links
 * Tabs ohne Berechtigung werden ausgeblendet (das Backend prüft zusätzlich).
 */
export default function TabsLayout() {
  const { width } = useWindowDimensions();
  const { c } = useThemeColors();
  const { can } = useAuth();
  const wide = layoutFor(width) !== 'phone';

  return (
    <Tabs
      screenOptions={{
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.textMuted,
        // Dezenter Hintergrund für den aktiven Eintrag (Standard wäre Blau auf Blau)
        tabBarActiveBackgroundColor: wide ? c.surfaceMuted : 'transparent',
        tabBarStyle: {
          backgroundColor: c.surface,
          borderColor: c.border,
          ...(wide ? { minWidth: 200, paddingTop: 12 } : {}),
        },
        tabBarLabelPosition: wide ? 'beside-icon' : 'below-icon',
        headerStyle: { backgroundColor: c.surface },
        headerTintColor: c.text,
        sceneStyle: { backgroundColor: c.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Start', headerTitle: 'SaAnMi APP', tabBarIcon: icon('home') }} />
      <Tabs.Screen
        name="family"
        options={{ title: 'Familie', tabBarIcon: icon('people'), href: can('users', 'read') ? undefined : null }}
      />
      <Tabs.Screen name="settings" options={{ title: 'Einstellungen', tabBarIcon: icon('settings') }} />
      <Tabs.Screen
        name="admin"
        options={{
          title: 'Verwaltung',
          tabBarIcon: icon('shield-checkmark'),
          href: can('users', 'manage') ? undefined : null,
        }}
      />
    </Tabs>
  );
}
