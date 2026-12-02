import { FEATURE_AREA_LABELS, FEATURE_AREAS } from '@saanmi/shared-types';
import { ScrollView, Text, View } from 'react-native';

import { ServerStatus } from '@/components/ServerStatus';

/**
 * Phase-1-Startseite: technischer Nachweis, dass Web/iOS/Android, Designsystem
 * und Backend-Verbindung funktionieren. Das echte Dashboard folgt in Phase 3.
 */
export default function HomeScreen() {
  const modules = FEATURE_AREAS.filter((a) => a !== 'users' && a !== 'dashboard');

  return (
    <ScrollView
      className="flex-1 bg-light-background dark:bg-dark-background"
      contentContainerClassName="mx-auto w-full max-w-3xl gap-4 p-4"
    >
      <View className="gap-1">
        <Text className="text-3xl font-bold text-light-text dark:text-dark-text">
          Willkommen bei SaAnMi APP
        </Text>
        <Text className="text-base text-light-textMuted dark:text-dark-textMuted">
          Eure Familienplattform – Projektgrundlage (Phase 1)
        </Text>
      </View>

      <ServerStatus />

      <View className="rounded-lg border border-light-border bg-light-surface p-4 dark:border-dark-border dark:bg-dark-surface">
        <Text className="mb-3 text-base font-semibold text-light-text dark:text-dark-text">
          Geplante Module
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {modules.map((area) => (
            <View
              key={area}
              className="rounded-md bg-light-surfaceMuted px-3 py-2 dark:bg-dark-surfaceMuted"
            >
              <Text className="text-sm text-light-textMuted dark:text-dark-textMuted">
                {FEATURE_AREA_LABELS[area]}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
