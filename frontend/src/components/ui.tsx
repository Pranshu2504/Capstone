import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { brandHeading } from '@/constants/brand';
import { useColors } from '@/hooks/useColors';

/**
 * Shared building blocks for the redesign. Every tab and stack screen uses
 * the same header, icon button, section header and segmented control, so the
 * app reads as one product in both themes.
 */

export const type = {
  display: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 34, lineHeight: 36, letterSpacing: -1.2 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 30, lineHeight: 33, letterSpacing: -0.9 },
  h2: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 19, lineHeight: 24, letterSpacing: -0.4 },
  h3: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 16, lineHeight: 21, letterSpacing: -0.15 },
  body: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 15, lineHeight: 22 },
  meta: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, lineHeight: 18 },
  small: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, lineHeight: 16 },
  label: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13, lineHeight: 18 },
} as const;

export function IconButton({
  name,
  onPress,
  dot,
  accessibilityLabel,
  size = 42,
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
      <Feather name={name} size={19} color={c.text} />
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
  titleSize,
}: {
  title: string;
  /** For a title that needs to be smaller to stay on its line. */
  titleSize?: number;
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
          <Text style={[onBack ? type.title : type.display, { color: c.text }, onBack && { fontSize: 26 }, !!titleSize && { fontSize: titleSize, lineHeight: titleSize * 1.15 }]} numberOfLines={1}>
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

/** The arched mirror frame: the Neel signature shape. */
export function Arch({ children, style, radius = 26 }: { children?: React.ReactNode; style?: StyleProp<ViewStyle>; radius?: number }) {
  return (
    <View style={[{ borderTopLeftRadius: 999, borderTopRightRadius: 999, borderBottomLeftRadius: radius, borderBottomRightRadius: radius, overflow: 'hidden' }, style]}>
      {children}
    </View>
  );
}

/** Small rounded label. tone: accent (indigo), marigold (festival), glass (over photos). */
export function Pill({ label, icon, tone = 'accent', style }: { label: string; icon?: string; tone?: 'accent' | 'marigold' | 'glass' | 'ink'; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const t = {
    accent: { bg: c.brassSubtle, fg: c.brassText },
    marigold: { bg: c.marigoldSoft, fg: c.marigoldInk },
    glass: { bg: c.glass, fg: c.text },
    ink: { bg: c.text, fg: c.background },
  }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }, style]}>
      {!!icon && <Feather name={icon} size={13} color={t.fg} />}
      <Text style={[styles.pillText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

/** Ink for icons drawn on the orb. */
export const ON_ORB = '#1B1208';

/** "ZORA" written across an orb of the given size. */
export function OrbWord({ size }: { size: number }) {
  return (
    <Text style={[brandHeading, { color: ON_ORB, fontSize: size * 0.22, letterSpacing: size * 0.008 }]} numberOfLines={1}>
      ZORA
    </Text>
  );
}

/** The ZORA orb: the gold sphere that stands for the stylist. */
export function Orb({ size = 62, children, style }: { size?: number; children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: '#C9A45C',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          shadowColor: '#000',
          shadowOpacity: 0.22,
          shadowRadius: 9,
          shadowOffset: { width: 0, height: 8 },
          elevation: 6,
        },
        style,
      ]}
    >
      {/* soft highlight + depth, drawn with two offset circles */}
      <View style={{ position: 'absolute', width: size * 0.9, height: size * 0.9, borderRadius: size, backgroundColor: '#F1DCA6', top: -size * 0.28, left: -size * 0.22, opacity: 0.85 }} />
      <View style={{ position: 'absolute', width: size, height: size, borderRadius: size, backgroundColor: '#8C6A2F', bottom: -size * 0.55, right: -size * 0.35, opacity: 0.75 }} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 26, paddingHorizontal: 10, borderRadius: 13, alignSelf: 'flex-start' },
  pillText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 12 },
  iconBtn: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  dot: { position: 'absolute', top: 7, right: 7, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 18 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  seg: { flexDirection: 'row', borderRadius: 24, padding: 4 },
  segItem: { flex: 1, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
