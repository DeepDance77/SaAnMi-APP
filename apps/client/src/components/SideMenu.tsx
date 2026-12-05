import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/AuthContext';
import { Icon } from '@/components/ui';
import { isActive, menuFor } from '@/navigation/menu';
import { useThemeColors } from '@/theme/theme';

/**
 * Seitenmenü für das Handy: ☰ oben links öffnet alle Bereiche als Liste von links.
 * Am Tablet/Computer gibt es stattdessen die feste Seitenleiste.
 */
export function SideMenuButton() {
  const [open, setOpen] = useState(false);
  const { c } = useThemeColors();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Menü öffnen"
        testID="side-menu-button"
        onPress={() => setOpen(true)}
        hitSlop={8}
        className="ml-2 h-11 w-11 items-center justify-center"
      >
        <Icon name="menu" size={26} color={c.text} />
      </Pressable>
      <SideMenu open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can, user } = useAuth();
  const { c } = useThemeColors();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const go = (href: string) => {
    onClose();
    router.navigate(href as never);
  };
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View className="flex-1 flex-row">
        <View
          accessibilityViewIsModal
          testID="side-menu"
          style={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8, paddingLeft: insets.left }}
          className="w-4/5 max-w-xs bg-light-surface shadow-lg dark:bg-dark-surface"
        >
          <View className="flex-row items-center justify-between px-4 pb-3">
            <View className="flex-1">
              <Text className="text-xl font-bold text-light-text dark:text-dark-text">SaAnMi APP</Text>
              {user ? (
                <Text numberOfLines={1} className="text-sm text-light-textMuted dark:text-dark-textMuted">
                  {user.first_name} {user.last_name}
                </Text>
              ) : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Menü schließen" onPress={onClose} hitSlop={8} className="h-11 w-11 items-center justify-center">
              <Icon name="close" size={26} color={c.text} />
            </Pressable>
          </View>
          <ScrollView>
            {menuFor(can).map((m) => {
              const active = isActive(m.href, pathname);
              return (
                <Pressable
                  key={m.href}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => go(m.href)}
                  className={`mx-2 min-h-12 flex-row items-center gap-3 rounded-md px-3 ${
                    active ? 'bg-light-surfaceMuted dark:bg-dark-surfaceMuted' : ''
                  }`}
                >
                  <Icon name={m.icon} size={22} color={active ? c.primary : c.textMuted} />
                  <Text
                    className={`flex-1 text-base ${active ? 'font-semibold text-light-primary dark:text-dark-primary' : 'text-light-text dark:text-dark-text'}`}
                  >
                    {m.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
        <Pressable accessibilityLabel="Menü schließen" onPress={onClose} className="flex-1 bg-black/40" />
      </View>
    </Modal>
  );
}
