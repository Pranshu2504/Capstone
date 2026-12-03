import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { useColors } from '@/hooks/useColors';

/**
 * Shared building blocks for the redesign. Every tab and stack screen uses
 * the same header, icon button, section header and segmented control, so the
 * app reads as one product in both themes.
 */

export const type = {
  title: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 30, lineHeight: 35, letterSpacing: -0.4 },
  h2: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 20, lineHeight: 25, letterSpacing: -0.2 },
  h3: { fontFamily: 'Inter_600SemiBold', fontSize: 15, lineHeight: 20 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22 },
  meta: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18 },
  small: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 16 },
  label: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18 },
} as const;

export function IconButton({
  name,
  onPress,
  dot,
  accessibilityLabel,
  size = 40,
  style,
}: {
  name: string;
  onPress?: () => void;
  /** Small status dot in the corner: true = connected (green), false = muted. */
  dot?: boolean;
  accessibilityLabel?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? name}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconBtn,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: c.card, borderColor: c.hairline, opacity: pressed ? 0.7 : 1 },
        style,
      ]}
    >
      <Feather name={name} size={18} color={c.text} />
      {dot !== undefined && (
        <View style={[styles.dot, { backgroundColor: dot ? c.success : c.mutedForeground, borderColor: c.card }]} />
      )}
    </Pressable>
  );
}

export function ScreenHeader({
  title,
  eyebrow,
  subtitle,
  onBack,
  right,
  style,
}: {
  title: string;
  /** Small line above the title (date, count…). Sentence case. */
  eyebrow?: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  return (
    <View style={[styles.header, style]}>
      <View style={styles.headerLeft}>
        {onBack && <IconButton name="arrow-left" onPress={onBack} accessibilityLabel="Back" style={{ marginRight: 12 }} />}
        <View style={{ flex: 1 }}>
          {!!eyebrow && <Text style={[type.meta, { color: c.mutedForeground }]} numberOfLines={1}>{eyebrow}</Text>}
          <Text style={[type.title, { color: c.text, fontSize: onBack ? 26 : 30 }]} numberOfLines={1}>
            {title}
          </Text>
          {!!subtitle && <Text style={[type.meta, { color: c.mutedForeground, marginTop: 2 }]}>{subtitle}</Text>}
        </View>
      </View>
      {!!right && <View style={styles.headerRight}>{right}</View>}
    </View>
  );
}

export function SectionHeader({
  title,
  meta,
  action,
  onAction,
  style,
}: {
  title: string;
  meta?: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  return (
    <View style={[styles.section, style]}>
      <Text style={[type.h2, { color: c.text, flexShrink: 1 }]} numberOfLines={1}>
        {title}
        {!!meta && <Text style={[type.meta, { color: c.mutedForeground }]}>{'  '}{meta}</Text>}
      </Text>
      {!!action && (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
          <Text style={[type.label, { color: c.brassText }]}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  return (
    <View style={[styles.seg, { backgroundColor: c.isDark ? c.card : c.secondary }, style]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.segItem, on && { backgroundColor: c.surfaceRaised, shadowColor: '#000', shadowOpacity: c.isDark ? 0 : 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } }]}
          >
            <Text style={[type.label, { color: on ? c.text : c.mutedForeground }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Rounded surface card with a hairline edge. */
export function Card({ children, style, padded = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const c = useColors();
  return (
    <View style={[{ backgroundColor: c.card, borderColor: c.hairline, borderWidth: 1, borderRadius: 20 }, padded && { padding: 16 }, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  iconBtn: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  dot: { position: 'absolute', top: 7, right: 7, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 18 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  seg: { flexDirection: 'row', borderRadius: 14, padding: 4 },
  segItem: { flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
