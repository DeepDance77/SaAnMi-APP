/**
 * Kleine UI-Bausteine für Phase 2. Das vollständige Designsystem
 * (Navigation, Dashboard-Kacheln, manueller Hell/Dunkel-Schalter) folgt in Phase 3.
 */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { TextInputProps } from 'react-native';

export function Screen({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      className="flex-1 bg-light-background dark:bg-dark-background"
      contentContainerClassName="mx-auto w-full max-w-3xl gap-4 p-4"
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View className="gap-3 rounded-lg border border-light-border bg-light-surface p-4 dark:border-dark-border dark:bg-dark-surface">
      {title ? (
        <Text className="text-base font-semibold text-light-text dark:text-dark-text">{title}</Text>
      ) : null}
      {children}
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text className="text-2xl font-bold text-light-text dark:text-dark-text">{children}</Text>;
}

export function Body({ children }: { children: ReactNode }) {
  return <Text className="text-base text-light-text dark:text-dark-text">{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text className="text-sm text-light-textMuted dark:text-dark-textMuted">{children}</Text>;
}

type Variant = 'primary' | 'secondary' | 'danger';

const VARIANT: Record<Variant, { box: string; text: string }> = {
  primary: {
    box: 'bg-light-primary dark:bg-dark-primary',
    text: 'text-light-primaryText dark:text-dark-primaryText',
  },
  secondary: {
    box: 'border border-light-border bg-light-surfaceMuted dark:border-dark-border dark:bg-dark-surfaceMuted',
    text: 'text-light-text dark:text-dark-text',
  },
  danger: { box: 'bg-light-danger dark:bg-dark-danger', text: 'text-white' },
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
}) {
  const v = VARIANT[variant];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: loading }}
      disabled={off}
      onPress={onPress}
      className={`min-h-11 flex-row items-center justify-center gap-2 rounded-md px-4 py-2 ${v.box} ${off ? 'opacity-50' : ''}`}
    >
      {loading ? <ActivityIndicator size="small" /> : null}
      <Text className={`font-medium ${v.text}`}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  error,
  ...input
}: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View className="gap-1">
      <Text className="text-sm font-medium text-light-text dark:text-dark-text">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#8A93A6"
        className="min-h-11 rounded-md border border-light-border bg-light-surface px-3 text-base text-light-text dark:border-dark-border dark:bg-dark-surfaceMuted dark:text-dark-text"
        {...input}
      />
      {error ? <Text className="text-sm text-light-danger dark:text-dark-danger">{error}</Text> : null}
    </View>
  );
}

export function ErrorBanner({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <View
      accessibilityRole="alert"
      className="rounded-md border border-light-danger bg-light-surface p-3 dark:border-dark-danger dark:bg-dark-surface"
    >
      <Text testID="error-banner" className="text-light-danger dark:text-dark-danger">
        {message}
      </Text>
    </View>
  );
}

export function SuccessBanner({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <View className="rounded-md border border-light-success bg-light-surface p-3 dark:border-dark-success dark:bg-dark-surface">
      <Text className="text-light-success dark:text-dark-success">{message}</Text>
    </View>
  );
}

export function ToggleRow({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="flex-1 text-base text-light-text dark:text-dark-text">{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} />
    </View>
  );
}

export function Loading() {
  return (
    <View className="flex-1 items-center justify-center bg-light-background p-8 dark:bg-dark-background">
      <ActivityIndicator size="large" />
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      className={`rounded-md px-3 py-2 ${
        selected
          ? 'bg-light-primary dark:bg-dark-primary'
          : 'bg-light-surfaceMuted dark:bg-dark-surfaceMuted'
      }`}
    >
      <Text
        className={
          selected
            ? 'text-light-primaryText dark:text-dark-primaryText'
            : 'text-light-text dark:text-dark-text'
        }
      >
        {label}
      </Text>
    </Pressable>
  );
}
