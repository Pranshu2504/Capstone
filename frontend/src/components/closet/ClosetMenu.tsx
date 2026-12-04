/** The Closet's menu: unrolls from the hamburger tab at the left end of the bottom bar. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { useSheetColors } from '@/components/voice/AskZoraTab';
import { Unroll } from '@/components/voice/Unroll';

export interface MenuAction {
  icon: string;
  label: string;
  run: () => void;
}

export function ClosetMenu({ open, actions, onClose }: { open: boolean; actions: MenuAction[]; onClose: () => void }) {
  const s = useSheetColors();
  return (
    <View style={styles.slot} pointerEvents="box-none">
      {open && <Pressable style={[StyleSheet.absoluteFill, styles.dim]} onPress={onClose} accessibilityLabel="Close menu" />}
      <Unroll open={open} style={styles.roll}>
        {() => (
          <View style={[styles.panel, { backgroundColor: s.sheet, borderColor: s.line, shadowColor: s.glow }]}>
            {actions.map((a) => (
              <Pressable
                key={a.label}
                onPress={() => {
                  onClose();
                  a.run();
                }}
                accessibilityRole="menuitem"
                style={({ pressed }) => [styles.item, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Feather name={a.icon} size={17} color={s.mic} />
                <Text style={[styles.label, { color: s.ink }]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </Unroll>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', alignItems: 'flex-start', overflow: 'hidden' },
  dim: { backgroundColor: 'rgba(0,0,0,0.45)' },
  roll: { marginLeft: 12 },
  panel: { width: 238, borderWidth: 1, borderBottomWidth: 0, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingVertical: 8, shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, height: 46 },
  label: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
});
