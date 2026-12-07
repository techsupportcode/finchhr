import { Feather } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { radius, space, statusLabel, statusTone, type, useColors } from '../theme/tokens';

export type IconName = ComponentProps<typeof Feather>['name'];

export function Screen({
  children,
  scroll = true,
  refreshing,
  onRefresh,
  edges = ['top'],
  padded = true,
}: {
  children: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: Edge[];
  padded?: boolean;
}) {
  const c = useColors();
  const content = padded ? { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 } : undefined;
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: c.bg }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={content}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.primary} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, content]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

type TextVariant = keyof typeof type;

export function T({
  children,
  v = 'body',
  muted,
  faint,
  color,
  style,
  numberOfLines,
  center,
}: {
  children: ReactNode;
  v?: TextVariant;
  muted?: boolean;
  faint?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  center?: boolean;
}) {
  const c = useColors();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[type[v], { color: color ?? (faint ? c.textFaint : muted ? c.textMuted : c.text) }, center && { textAlign: 'center' }, style]}
    >
      {children}
    </Text>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const c = useColors();
  const base: ViewStyle = {
    backgroundColor: c.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
    padding: space.lg,
    gap: space.md,
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.85 }, style]}>
      {children}
    </Pressable>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xs }}>
      <T v="heading">{title}</T>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <T v="label" color={c.primary}>
            {action}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const palette = {
    primary: { bg: c.primary, fg: c.onPrimary, border: c.primary },
    secondary: { bg: c.card, fg: c.text, border: c.border },
    ghost: { bg: 'transparent', fg: c.primary, border: 'transparent' },
    danger: { bg: c.dangerSoft, fg: c.danger, border: c.dangerSoft },
  }[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        {
          minHeight: 50,
          borderRadius: radius.md,
          paddingHorizontal: space.lg,
          backgroundColor: palette.bg,
          borderWidth: 1,
          borderColor: palette.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.sm,
          opacity: isDisabled ? 0.55 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={palette.fg} /> : icon ? <Feather name={icon} size={18} color={palette.fg} /> : null}
      <Text style={[type.heading, { color: palette.fg, fontSize: 16 }]}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, error, ...props }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  const c = useColors();
  return (
    <View style={{ gap: space.xs + 2 }}>
      <T v="label" muted>
        {label}
      </T>
      <TextInput
        placeholderTextColor={c.textFaint}
        {...props}
        style={[
          type.body,
          {
            minHeight: 50,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: error ? c.danger : c.border,
            backgroundColor: c.card,
            color: c.text,
            paddingHorizontal: space.md,
            paddingVertical: space.md,
          },
          props.multiline && { minHeight: 96, textAlignVertical: 'top' },
          props.style,
        ]}
      />
      {error ? (
        <T v="caption" color={c.danger}>
          {error}
        </T>
      ) : hint ? (
        <T v="caption" faint>
          {hint}
        </T>
      ) : null}
    </View>
  );
}

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'primary';

export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const c = useColors();
  const map: Record<Tone, [string, string]> = {
    success: [c.successSoft, c.success],
    warning: [c.warningSoft, c.warning],
    danger: [c.dangerSoft, c.danger],
    info: [c.infoSoft, c.info],
    primary: [c.primarySoft, c.primary],
    neutral: [c.cardAlt, c.textMuted],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
      {icon ? <Feather name={icon} size={12} color={fg} /> : null}
      <Text style={[type.caption, { color: fg, fontWeight: '600' }]}>{label}</Text>
    </View>
  );
}

export function StatusPill({ status }: { status: string }) {
  const tone = (statusTone as Record<string, Tone>)[status] ?? 'neutral';
  return <Pill label={statusLabel[status] ?? status} tone={tone} />;
}

export function Avatar({ name, size = 40, color }: { name: string; size?: number; color?: string | null }) {
  const c = useColors();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color ?? c.primarySoft,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: color ? '#FFFFFF' : c.primary, fontWeight: '700', fontSize: size * 0.38 }}>{name}</Text>
    </View>
  );
}

export function Row({ icon, label, value, onPress, last }: { icon?: IconName; label: string; value?: string | null; onPress?: () => void; last?: boolean }) {
  const c = useColors();
  const body = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingVertical: space.md,
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: c.border,
      }}
    >
      {icon ? <Feather name={icon} size={18} color={c.textMuted} /> : null}
      <T style={{ flex: 1 }}>{label}</T>
      {value ? (
        <T muted numberOfLines={1} style={{ maxWidth: '55%', textAlign: 'right' }}>
          {value}
        </T>
      ) : null}
      {onPress ? <Feather name="chevron-right" size={18} color={c.textFaint} /> : null}
    </View>
  );
  return onPress ? <Pressable onPress={onPress}>{body}</Pressable> : body;
}

export function Empty({ icon, title, body }: { icon: IconName; title: string; body?: string }) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxl, gap: space.sm }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Feather name={icon} size={22} color={c.primary} />
      </View>
      <T v="heading" center>
        {title}
      </T>
      {body ? (
        <T muted center style={{ maxWidth: 280 }}>
          {body}
        </T>
      ) : null}
    </View>
  );
}

export function Loading() {
  const c = useColors();
  return (
    <View style={{ paddingVertical: space.xxl, alignItems: 'center' }}>
      <ActivityIndicator color={c.primary} />
    </View>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: c.dangerSoft, borderRadius: radius.md, padding: space.md, gap: space.sm }}>
      <T color={c.danger}>{message}</T>
      {onRetry ? (
        <Pressable onPress={onRetry}>
          <T v="label" color={c.danger}>
            Try again
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Notice({ tone = 'info', icon = 'info', children }: { tone?: Tone; icon?: IconName; children: ReactNode }) {
  const c = useColors();
  const map: Record<Tone, [string, string]> = {
    success: [c.successSoft, c.success],
    warning: [c.warningSoft, c.warning],
    danger: [c.dangerSoft, c.danger],
    info: [c.primarySoft, c.primary],
    primary: [c.primarySoft, c.primary],
    neutral: [c.cardAlt, c.textMuted],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, backgroundColor: bg, borderRadius: radius.md, padding: space.md, alignItems: 'flex-start' }}>
      <Feather name={icon} size={16} color={fg} style={{ marginTop: 2 }} />
      <Text style={[type.body, { color: fg, flex: 1, fontSize: 14 }]}>{children}</Text>
    </View>
  );
}
