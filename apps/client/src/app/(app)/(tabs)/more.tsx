import { router } from 'expo-router';

import { useAuth } from '@/auth/AuthContext';
import { Card, ListItem, Screen } from '@/components/ui';
import { menuFor } from '@/navigation/menu';

/** Hauptleiste unten am Handy */
const IN_TAB_BAR = new Set(['/', '/calendar', '/shopping', '/messages']);

/** „Mehr“ (nur Smartphone): alle Bereiche, die nicht in der Leiste unten stehen. */
export default function MoreScreen() {
  const { can } = useAuth();
  return (
    <Screen>
      <Card>
        {menuFor(can)
          .filter((m) => !IN_TAB_BAR.has(m.href))
          .map((m) => (
            <ListItem key={m.href} icon={m.icon} title={m.title} onPress={() => router.push(m.href as never)} />
          ))}
      </Card>
    </Screen>
  );
}
