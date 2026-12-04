import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';

import { ClosetIcon, MirrorIcon } from '@/components/NavIcons';
import { Orb, OrbWord } from '@/components/ui';
import { AskZoraTab, MicTab, SHEET_TUCK, useSheetColors } from '@/components/voice/AskZoraTab';
import { useVoice } from '@/components/voice/VoiceAgent';
import { useColors } from '@/hooks/useColors';
import { setClosetMenu, useClosetMenu } from '@/lib/closetStore';

const ICONS: Record<string, string> = {
  mirror: 'home',
  profile: 'user',
};

function TabIcon({ name, color }: { name: string; color: string }) {
  if (name === 'wardrobe') return <ClosetIcon color={color} />;
  if (name === 'lens') return <MirrorIcon color={color} />;
  return <Feather name={ICONS[name] ?? 'circle'} size={22} color={color} />;
}

/**
 * Four tabs with the ZORA orb in the middle (the "ask" chat). On Home the edge
 * of the Ask ZORA sheet shows behind them; on other tabs, a mic at the right
 * end. Everything sits in normal layout flow, so
 * screens need no extra padding.
 */
export function ZoraTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const colors = useColors();
  const sheet = useSheetColors();
  const voice = useVoice();
  const menuOpen = useClosetMenu();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, Platform.OS === 'web' ? 14 : 10);
  const current = state.routes[state.index]?.name;
  const home = current === 'mirror';
  // The chat tab has its own mic, so neither shows there.
  const mic = !home && current !== 'ask';

  return (
    <View style={{ backgroundColor: colors.background }}>
      {home && (
        <View style={styles.peek}>
          <AskZoraTab onPress={voice.listen} live={voice.handsFree} />
        </View>
      )}
      {mic && (
        <MicTab
          onPress={() => {
            setClosetMenu(false);
            voice.listen();
          }}
          live={voice.handsFree}
          menu={current === 'wardrobe' ? { open: menuOpen, toggle: () => setClosetMenu(!menuOpen) } : undefined}
        />
      )}
      {/* The sheet's colour shows around the bar's rounded corners: it runs on behind. */}
      <View style={{ backgroundColor: home || voice.open ? sheet.sheet : colors.background }}>
        <View
          onLayout={(e) => voice.setBarHeight(e.nativeEvent.layout.height)}
          style={[styles.bar, { paddingBottom: bottom, backgroundColor: colors.glass, borderColor: colors.hairline }]}
        >
          {state.routes.map((route, index) => {
            const { options } = descriptors[route.key];
            const label = typeof options.title === 'string' ? options.title : route.name;
            const focused = state.index === index;

            const onPress = () => {
              voice.dismiss();
              setClosetMenu(false);
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
            };

            if (route.name === 'ask') {
              return (
                <Pressable key={route.key} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel="Ask ZORA" style={styles.item}>
                  <Orb size={46}>
                    <OrbWord size={46} />
                  </Orb>
                </Pressable>
              );
            }

            const tint = focused ? colors.brassText : colors.mutedForeground;
            return (
              <Pressable key={route.key} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label} style={styles.item}>
                <TabIcon name={route.name} color={tint} />
                <Text style={[styles.label, { color: tint, fontFamily: focused ? 'SchibstedGrotesk_600SemiBold' : 'SchibstedGrotesk_500Medium' }]} numberOfLines={1}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Pulled down so the bar meets the sheet's lower edge.
  peek: { marginBottom: -1, paddingTop: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingTop: 10, paddingHorizontal: 8, borderTopWidth: 1, borderTopLeftRadius: SHEET_TUCK, borderTopRightRadius: SHEET_TUCK },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 52 },
  label: { fontSize: 11 },
});
