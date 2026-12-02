import { colors } from '@saanmi/design-system';
import type { ColorScheme } from '@saanmi/design-system';
import type { ThemePreference } from '@saanmi/shared-types';
import { colorScheme, useColorScheme } from 'nativewind';
import { useEffect } from 'react';
import { Appearance } from 'react-native';

import { useAuth } from '@/auth/AuthContext';

/** Löst „Wie System“ in hell/dunkel auf. */
export function resolveTheme(pref: ThemePreference, system: string | null | undefined): 'light' | 'dark' {
  if (pref === 'system') return system === 'dark' ? 'dark' : 'light';
  return pref;
}

/**
 * Setzt Hell/Dunkel. „system“ wird bewusst selbst aufgelöst: NativeWind entfernt
 * im Web bei colorScheme.set('system') immer die Dunkel-Klasse und würde dadurch
 * ein dunkles System ignorieren (im Browser-Test festgestellt).
 */
export function applyTheme(pref: ThemePreference) {
  colorScheme.set(resolveTheme(pref, Appearance.getColorScheme()));
}

/** Unsichtbare Komponente: übernimmt die Designeinstellung nach Login, Änderung und Logout. */
export function ThemeController() {
  const { user } = useAuth();
  const pref = user?.settings.theme ?? 'system';
  useEffect(() => {
    applyTheme(pref);
    if (pref !== 'system') return;
    // Bei „Wie System“ auch auf spätere Systemwechsel reagieren
    const sub = Appearance.addChangeListener(() => applyTheme('system'));
    return () => sub.remove();
  }, [pref]);
  return null;
}

/** Aktuell wirksames Schema und passende Farben (z. B. für Navigationsleisten). */
export function useThemeColors(): { scheme: 'light' | 'dark'; c: ColorScheme } {
  const { colorScheme: current } = useColorScheme();
  const scheme = current === 'dark' ? 'dark' : 'light';
  return { scheme, c: colors[scheme] };
}
