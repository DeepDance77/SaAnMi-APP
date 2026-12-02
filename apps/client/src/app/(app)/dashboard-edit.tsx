import type { UserMe } from '@saanmi/shared-types';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { Button, Card, ErrorBanner, Icon, IconButton, Muted, Screen } from '@/components/ui';
import type { WidgetId } from '@/dashboard/widgets';
import { DEFAULT_WIDGETS, WIDGETS, allowedWidgets, move, visibleWidgets } from '@/dashboard/widgets';
import { api } from '@/lib/api';
import { useThemeColors } from '@/theme/theme';

/** Kacheln ein-/ausblenden und Reihenfolge festlegen. Gespeichert im Benutzerprofil (alle Geräte). */
export default function DashboardEditScreen() {
  const { user, can, setUser } = useAuth();
  const { c } = useThemeColors();
  const allowed = allowedWidgets(can);
  const initialVisible = visibleWidgets(user?.settings.dashboard_widgets, can);
  // Reihenfolge: zuerst sichtbare (in ihrer Reihenfolge), dann ausgeblendete
  const [order, setOrder] = useState<WidgetId[]>([
    ...initialVisible,
    ...allowed.filter((id) => !initialVisible.includes(id)),
  ]);
  const [visible, setVisible] = useState<Set<WidgetId>>(new Set(initialVisible));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

  const save = async (widgets: WidgetId[] | null) => {
    setBusy(true);
    setError(null);
    try {
      const me = await api<UserMe>('/me', {
        method: 'PATCH',
        json: { settings: { ...user.settings, dashboard_widgets: widgets } },
      });
      setUser(me);
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Muted>Wähle aus, welche Kacheln auf deiner Startseite erscheinen, und lege die Reihenfolge fest.</Muted>
      <Card>
        {order.map((id, index) => (
          <View key={id} className="min-h-12 flex-row items-center gap-2">
            <Icon name={WIDGETS[id].icon} size={20} color={c.primary} />
            <Text className="flex-1 text-base text-light-text dark:text-dark-text">{WIDGETS[id].title}</Text>
            <IconButton icon="arrow-up" label={`${WIDGETS[id].title} nach oben`} disabled={index === 0} onPress={() => setOrder(move(order, id, -1))} />
            <IconButton
              icon="arrow-down"
              label={`${WIDGETS[id].title} nach unten`}
              disabled={index === order.length - 1}
              onPress={() => setOrder(move(order, id, 1))}
            />
            <Switch
              accessibilityLabel={`${WIDGETS[id].title} anzeigen`}
              value={visible.has(id)}
              onValueChange={(on) =>
                setVisible((prev) => {
                  const next = new Set(prev);
                  if (on) next.add(id);
                  else next.delete(id);
                  return next;
                })
              }
            />
          </View>
        ))}
      </Card>
      <ErrorBanner message={error} />
      <View className="flex-row flex-wrap gap-2">
        <Button label="Speichern" loading={busy} onPress={() => save(order.filter((id) => visible.has(id)))} />
        <Button label="Standard wiederherstellen" variant="secondary" disabled={busy} onPress={() => save(null)} />
      </View>
      <Muted>
        Es werden nur Kacheln angeboten, für die du eine Berechtigung hast ({allowed.length} von {DEFAULT_WIDGETS.length}).
      </Muted>
    </Screen>
  );
}
