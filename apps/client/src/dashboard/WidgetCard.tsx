import type { UserPublic } from '@saanmi/shared-types';
import { ROLE_LABELS } from '@saanmi/shared-types';
import { Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { EmptyState, Icon } from '@/components/ui';
import { useThemeColors } from '@/theme/theme';

import type { WidgetId } from './widgets';
import { WIDGETS } from './widgets';

function FamilyContent({ family }: { family: UserPublic[] | null }) {
  if (!family) return <EmptyState icon="people-outline" text="Familie wird geladen …" />;
  return (
    <View className="flex-row flex-wrap gap-4">
      {family.map((m) => (
        <View key={m.id} className="w-16 items-center gap-1">
          <Avatar user={m} size={44} />
          <Text numberOfLines={1} className="text-sm text-light-text dark:text-dark-text">
            {m.first_name}
          </Text>
          <Text numberOfLines={1} className="text-xs text-light-textMuted dark:text-dark-textMuted">
            {ROLE_LABELS[m.role]}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Eine Dashboard-Kachel. Noch nicht gebaute Module zeigen ehrlich ihren Status. */
export function WidgetCard({ id, family }: { id: WidgetId; family: UserPublic[] | null }) {
  const def = WIDGETS[id];
  const { c } = useThemeColors();
  return (
    <View
      testID={`widget-${id}`}
      className="h-full gap-3 rounded-lg border border-light-border bg-light-surface p-4 dark:border-dark-border dark:bg-dark-surface"
    >
      <View className="flex-row items-center gap-2">
        <Icon name={def.icon} size={20} color={c.primary} />
        <Text className="text-base font-semibold text-light-text dark:text-dark-text">{def.title}</Text>
      </View>
      {id === 'family' ? (
        <FamilyContent family={family} />
      ) : (
        <EmptyState
          icon={`${def.icon}-outline` as never}
          text={`Wird in Phase ${def.availableFrom} freigeschaltet.`}
        />
      )}
    </View>
  );
}
