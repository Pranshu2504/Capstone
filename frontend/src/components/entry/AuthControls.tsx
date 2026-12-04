/** The sign-in card, styled as a framed smoked mirror, and the controls on it. */
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';

import { entry, entryFont } from './theme';

const web = Platform.OS === 'web';
/** Browser-only flourishes; Android gets the flat colours underneath. */
const onWeb = (style: object) => (web ? (style as ViewStyle) : null);

/** Gold edge, black band, gold bead, then dark glass with a reflection across it. */
export function MirrorCard({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.edge}>
      <View style={styles.band}>
        <View style={styles.glass}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.sheen]} />
          {children}
        </View>
      </View>
    </View>
  );
}

export function Field({ style, ...props }: TextInputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={entry.muted}
      selectionColor={entry.gold}
      keyboardAppearance="dark"
      {...props}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.control, styles.field, focused && styles.focused, onWeb({ outlineStyle: 'none' }), style]}
    />
  );
}

export function Button({
  label,
  onPress,
  kind,
  disabled,
  icon,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  /** gold: the main action. glass: Google. line: guest. */
  kind: 'gold' | 'glass' | 'line';
  disabled?: boolean;
  icon?: React.ReactNode;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [styles.control, styles.button, kind === 'glass' ? styles.glassButton : styles[kind], { opacity: disabled ? 0.55 : pressed ? 0.8 : 1 }]}
    >
      {icon}
      <Text style={[styles.buttonText, { color: kind === 'gold' ? entry.onGold : kind === 'line' ? entry.gold : entry.ivory }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A line of quiet text with the tappable part picked out in gold. */
export function TextLink({
  lead,
  label,
  onPress,
  disabled,
  quiet,
  style,
}: {
  lead?: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} accessibilityRole="button">
      <Text style={[styles.link, style]}>
        {!!lead && `${lead} `}
        <Text style={quiet || disabled ? null : styles.linkStrong}>{label}</Text>
      </Text>
    </Pressable>
  );
}

export function Divider({ label }: { label?: string }) {
  return (
    <View style={styles.divider}>
      <View style={styles.rule} />
      {!!label && <Text style={styles.dividerText}>{label}</Text>}
      {!!label && <View style={styles.rule} />}
    </View>
  );
}

const styles = StyleSheet.create({
  edge: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    // Lighter above and darker below, as a metal frame catches the light.
    borderTopColor: entry.goldLight,
    borderLeftColor: entry.gold,
    borderRightColor: entry.goldDeep,
    borderBottomColor: entry.gold,
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 16 },
  },
  band: { borderRadius: 20.5, borderWidth: 5, borderColor: 'rgba(11,8,7,0.82)' },
  glass: {
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(217,184,115,0.55)',
    overflow: 'hidden',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 20,
    gap: 12,
    backgroundColor: web ? 'rgba(14,9,6,0.34)' : 'rgba(14,9,6,0.62)',
    ...onWeb({ backdropFilter: 'blur(4px) saturate(1.15)', WebkitBackdropFilter: 'blur(4px) saturate(1.15)' }),
  },
  sheen: {
    ...onWeb({
      backgroundImage:
        'linear-gradient(118deg, rgba(255,255,255,0.13) 0%, rgba(255,255,255,0.03) 24%, transparent 25%, transparent 62%, rgba(255,255,255,0.045) 63%, rgba(255,255,255,0.015) 74%, transparent 75%)',
    }),
  },
  control: { width: '100%', height: 48, borderRadius: 10, borderWidth: 1, borderColor: entry.goldLine },
  field: { paddingHorizontal: 14, fontFamily: entryFont.regular, fontSize: 16, color: entry.ivory, backgroundColor: entry.field },
  focused: { borderColor: entry.gold },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  buttonText: { fontFamily: entryFont.semibold, fontSize: 15, letterSpacing: 0.2 },
  gold: {
    backgroundColor: entry.gold,
    borderColor: entry.goldLight,
    ...onWeb({ backgroundImage: `linear-gradient(180deg, ${entry.goldLight} 0%, ${entry.gold} 45%, #BE9850 100%)` }),
  },
  glassButton: { backgroundColor: entry.wash },
  line: { borderColor: 'rgba(217,184,115,0.62)', backgroundColor: 'transparent' },
  link: { fontFamily: entryFont.regular, fontSize: 14, lineHeight: 20, color: entry.ivory, textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6 },
  linkStrong: { fontFamily: entryFont.semibold, color: entry.gold },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%' },
  rule: { flex: 1, height: 1, backgroundColor: entry.goldLine },
  dividerText: { fontFamily: entryFont.regular, fontSize: 12, color: entry.ivory, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6 },
});
