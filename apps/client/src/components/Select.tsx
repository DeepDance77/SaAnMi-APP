import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui';
import { useThemeColors } from '@/theme/theme';

export interface SelectOption {
  value: string | null;
  label: string;
}

/**
 * Auswahlfeld (Dropdown): zeigt den gewählten Eintrag, Antippen öffnet die Liste.
 * Eigene Umsetzung mit Modal – läuft gleich auf Android, iPhone (PWA) und im Browser.
 */
export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = 'Bitte wählen',
  testID,
}: {
  label: string;
  value: string | null;
  options: SelectOption[];
  onChange: (value: string | null) => void;
  placeholder?: string;
  testID?: string;
}) {
  const { c } = useThemeColors();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View className="gap-1">
      <Text className="text-sm font-medium text-light-text dark:text-dark-text">{label}</Text>
      <Pressable
        testID={testID}
        accessibilityRole="combobox"
        accessibilityLabel={`${label}: ${current?.label ?? placeholder}`}
        aria-expanded={open}
        onPress={() => setOpen(true)}
        className="min-h-11 flex-row items-center rounded-md border border-light-border bg-light-surface px-3 dark:border-dark-border dark:bg-dark-surfaceMuted"
      >
        <Text
          numberOfLines={1}
          className={`flex-1 text-base ${current ? 'text-light-text dark:text-dark-text' : 'text-light-textMuted dark:text-dark-textMuted'}`}
        >
          {current?.label ?? placeholder}
        </Text>
        <Icon name="chevron-down" size={18} color={c.textMuted} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          accessibilityLabel="Auswahl schließen"
          onPress={() => setOpen(false)}
          className="flex-1 justify-center bg-black/40 p-6"
          style={{ paddingBottom: insets.bottom + 24, paddingTop: insets.top + 24 }}
        >
          <Pressable
            onPress={() => {}}
            className="mx-auto max-h-full w-full max-w-sm rounded-lg bg-light-surface dark:bg-dark-surface"
          >
            <Text className="border-b border-light-border p-4 text-base font-semibold text-light-text dark:border-dark-border dark:text-dark-text">
              {label}
            </Text>
            <ScrollView accessibilityRole="list">
              {options.map((o) => {
                const selected = o.value === value;
                return (
                  <Pressable
                    key={o.value ?? '__none'}
                    accessibilityRole="radio"
                    aria-checked={selected}
                    accessibilityLabel={o.label}
                    onPress={() => {
                      onChange(o.value);
                      setOpen(false);
                    }}
                    className="min-h-12 flex-row items-center gap-3 px-4 active:opacity-70"
                  >
                    <Text className="flex-1 text-base text-light-text dark:text-dark-text">{o.label}</Text>
                    {selected ? <Icon name="checkmark" size={20} color={c.primary} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
