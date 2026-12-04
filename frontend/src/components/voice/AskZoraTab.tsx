/**
 * "Ask ZORA", resting as the edge of a sheet tucked behind the bottom bar: the
 * full edge on Home, a small mic tab elsewhere. Tapping either unrolls the
 * assistant from the same place.
 */
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { brandHeading } from '@/constants/brand';
import { useColors } from '@/hooks/useColors';

/** The assistant's sheet: warm dark brown edged in gold (cream in light mode). */
export function useSheetColors() {
  const { isDark } = useColors();
  return isDark
    ? { sheet: '#221912', line: 'rgba(217,184,115,0.55)', glow: '#C9A45C', ink: '#E8CC8E', mic: '#D9B873', onMic: '#1B1208' }
    : { sheet: '#F3E9D6', line: 'rgba(156,119,56,0.5)', glow: '#C9A45C', ink: '#5C4318', mic: '#9C7738', onMic: '#FFF8EA' };
}

/** How far the sheet reaches down behind whatever sits below it. */
export const SHEET_TUCK = 22;

export function AskZoraTab({ onPress, live }: { onPress: () => void; /** Hands-free is listening. */ live?: boolean }) {
  const s = useSheetColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Talk to ZORA"
      style={({ pressed }) => [styles.tab, edge(s), { opacity: pressed ? 0.85 : 1 }]}
    >
      <Text style={[brandHeading, styles.label, { color: s.ink }]}>Ask ZORA</Text>
      <Mic live={live} />
    </Pressable>
  );
}

/**
 * Away from Home: just the mic, on a small tab at the right end of the bottom
 * bar. A screen with a menu gets its twin at the left end.
 */
export function MicTab({ onPress, live, menu }: { onPress: () => void; live?: boolean; menu?: { open: boolean; toggle: () => void } }) {
  const s = useSheetColors();
  const tab = ({ pressed }: { pressed: boolean }) => [styles.micTab, edge(s), { opacity: pressed ? 0.85 : 1 }];
  return (
    <View style={[styles.micRow, menu && { justifyContent: 'space-between' }]} pointerEvents="box-none">
      {menu && (
        <Pressable onPress={menu.toggle} accessibilityRole="button" accessibilityState={{ expanded: menu.open }} accessibilityLabel="Closet menu" style={tab}>
          <View style={[styles.mic, { backgroundColor: s.mic }]}>
            <Feather name={menu.open ? 'x' : 'menu'} size={16} color={s.onMic} />
          </View>
        </Pressable>
      )}
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Talk to ZORA" style={tab}>
        <Mic live={live} />
      </Pressable>
    </View>
  );
}

function edge(s: ReturnType<typeof useSheetColors>): StyleProp<ViewStyle> {
  return [
    { backgroundColor: s.sheet, borderColor: s.line, shadowColor: s.glow },
    Platform.OS === 'web' ? ({ boxShadow: `0 -4px 14px -7px ${s.glow}` } as ViewStyle) : null,
  ];
}

function Mic({ live }: { live?: boolean }) {
  const colors = useColors();
  const s = useSheetColors();
  return (
    <View style={[styles.mic, { backgroundColor: s.mic }]}>
      <Feather name="mic" size={15} color={s.onMic} />
      {live && <View style={[styles.live, { backgroundColor: colors.success, borderColor: s.sheet }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10, height: 42, paddingRight: 14, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0, shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: -3 } },
  label: { fontSize: 15, letterSpacing: 0.3 },
  // Kept in from the corner so it stands on the flat part of the bar's edge.
  micRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 24, paddingTop: 4, marginBottom: -1 },
  micTab: { width: 54, height: 40, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderBottomWidth: 0, shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: -3 } },
  mic: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  live: { position: 'absolute', right: -2, top: -2, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
});
