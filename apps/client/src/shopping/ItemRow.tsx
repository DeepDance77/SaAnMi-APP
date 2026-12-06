import type { ShoppingItem } from '@saanmi/shared-types';
import { Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Icon, IconButton, Muted } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { formatDateTime } from '@/lib/format';
import { useThemeColors } from '@/theme/theme';

/** Ein Artikel: Kreis zum Abhaken, Menge + Name, optional Löschen. */
export function ItemRow({
  item,
  onToggle,
  onDelete,
  canUpdate,
  canDelete,
}: {
  item: ShoppingItem;
  onToggle: () => void;
  onDelete: () => void;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const { c } = useThemeColors();
  const { byId } = useFamily();
  return (
    <View className="min-h-12 flex-row items-center gap-3">
      <Pressable
        accessibilityRole="checkbox"
        aria-checked={item.checked}
        aria-disabled={!canUpdate}
        accessibilityLabel={item.name}
        disabled={!canUpdate}
        onPress={onToggle}
        hitSlop={8}
      >
        <Icon
          name={item.checked ? 'checkmark-circle' : 'ellipse-outline'}
          size={26}
          color={item.checked ? c.success : c.textMuted}
        />
      </Pressable>
      <View className="flex-1">
        <Text
          className={`text-base ${item.checked ? 'text-light-textMuted line-through dark:text-dark-textMuted' : 'text-light-text dark:text-dark-text'}`}
        >
          {item.quantity ? `${item.quantity} ` : ''}
          {item.name}
        </Text>
        {item.note || item.category ? <Muted>{[item.category, item.note].filter(Boolean).join(' · ')}</Muted> : null}
        {item.checked && item.checked_at ? (
          <Muted>
            Erledigt {formatDateTime(item.checked_at)}
            {item.checked_by && byId[item.checked_by] ? ` von ${byId[item.checked_by].first_name}` : ''}
          </Muted>
        ) : null}
      </View>
      {item.checked_by && byId[item.checked_by] && item.checked ? <Avatar user={byId[item.checked_by]} size={22} /> : null}
      {canDelete ? <IconButton icon="trash-outline" label={`${item.name} löschen`} onPress={onDelete} /> : null}
    </View>
  );
}
