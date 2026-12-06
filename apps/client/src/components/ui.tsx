/**
 * UI-Bausteine – Basis des SaAnMi-Designsystems.
 * Farben/Abstände: @saanmi/design-system (Tokens). Hier: wiederverwendbare Komponenten.
 */
import { Ionicons } from '@expo/vector-icons';
import type React from 'react';
import type { ReactNode } from 'react';
import { cssInterop } from 'nativewind';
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
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useThemeColors } from '@/theme/theme';

// NativeWind kennt className nur für eingebaute Bausteine – hier für die Tastatur-Scrollansicht anmelden
cssInterop(KeyboardAwareScrollView, { className: 'style', contentContainerClassName: 'contentContainerStyle' });

/**
 * Scrollbarer Bildschirm mit begrenzter Breite; `wide` für Dashboards (mehr Platz am Desktop).
 * Android zeichnet edge-to-edge: Das Fenster schrumpft beim Tippen nicht mehr, deshalb schiebt
 * KeyboardAwareScrollView das aktive Eingabefeld selbst deutlich über die Tastatur, und unten
 * bleibt Platz für die Navigationsleiste.
 */
export function Screen({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAwareScrollView
      bottomOffset={KEYBOARD_GAP}
      style={{ paddingLeft: insets.left, paddingRight: insets.right }}
      className="flex-1 bg-light-background dark:bg-dark-background"
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      contentContainerClassName={`mx-auto w-full gap-4 p-4 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </KeyboardAwareScrollView>
  );
}

/** Abstand zwischen aktivem Eingabefeld und Tastatur (Pixel) */
export const KEYBOARD_GAP = 72;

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

export function Muted({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <Text testID={testID} className="text-sm text-light-textMuted dark:text-dark-textMuted">
      {children}
    </Text>
  );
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
      aria-disabled={off}
      aria-busy={loading}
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
  a11yLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Eindeutige Beschriftung für Screenreader, wenn derselbe Text mehrfach vorkommt */
  a11yLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      accessibilityLabel={a11yLabel ?? label}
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

// ------------------------------------------------------------ Phase 3: weitere Bausteine

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Einheitliche Symbole (Ionicons, in Expo enthalten – keine externe Abhängigkeit). */
export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color?: string }) {
  const { c } = useThemeColors();
  return <Ionicons name={name} size={size} color={color ?? c.text} />;
}

export function IconButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { c } = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      className={`h-10 w-10 items-center justify-center rounded-md ${disabled ? 'opacity-30' : ''}`}
    >
      <Ionicons name={icon} size={22} color={c.text} />
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text className="mt-2 text-xs font-semibold uppercase tracking-wide text-light-textMuted dark:text-dark-textMuted">
      {children}
    </Text>
  );
}

/** Zeile in Listen/Einstellungen; mit onPress als Link dargestellt (Pfeil rechts). */
export function ListItem({
  icon,
  title,
  subtitle,
  onPress,
  right,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const { c } = useThemeColors();
  const content = (
    <View className="min-h-12 flex-row items-center gap-3 py-2">
      {icon ? <Ionicons name={icon} size={22} color={c.primary} /> : null}
      <View className="flex-1">
        <Text className="text-base text-light-text dark:text-dark-text">{title}</Text>
        {subtitle ? <Muted>{subtitle}</Muted> : null}
      </View>
      {right}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={c.textMuted} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={title} onPress={onPress}>
      {content}
    </Pressable>
  );
}

export function EmptyState({ icon, text }: { icon: IconName; text: string }) {
  const { c } = useThemeColors();
  return (
    <View className="items-center gap-2 py-4">
      <Ionicons name={icon} size={28} color={c.textMuted} />
      <Text className="text-center text-sm text-light-textMuted dark:text-dark-textMuted">{text}</Text>
    </View>
  );
}

export function Badge({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'primary' | 'warning' }) {
  const cls = {
    muted: 'bg-light-surfaceMuted dark:bg-dark-surfaceMuted text-light-textMuted dark:text-dark-textMuted',
    primary: 'bg-light-primary dark:bg-dark-primary text-light-primaryText dark:text-dark-primaryText',
    warning: 'bg-light-warning dark:bg-dark-warning text-white',
  }[tone];
  return <Text className={`self-start overflow-hidden rounded-sm px-2 py-0.5 text-xs ${cls}`}>{label}</Text>;
}
