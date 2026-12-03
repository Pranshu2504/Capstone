import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';

import { Orb } from '@/components/ui';
import { useColors } from '@/hooks/useColors';

const ICONS: Record<string, string> = {
  mirror: 'home',
  wardrobe: 'grid',
  lens: 'monitor',
  profile: 'user',
};

/**
 * Neel tab bar: four tabs with the ZORA orb raised in the middle (the "ask"
 * route). It sits in normal layout flow, so screens need no extra padding.
 */
export function ZoraTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, Platform.OS === 'web' ? 16 : 10);

  return (
    <View style={[styles.bar, { paddingBottom: bottom, backgroundColor: colors.glass, borderTopColor: colors.hairline }]}>
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const label = typeof options.title === 'string' ? options.title : route.name;
        const focused = state.index === index;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };

        if (route.name === 'ask') {
          return (
            <Pressable key={route.key} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel="Ask ZORA" style={styles.orbSlot}>
              <View style={[styles.orbRing, { backgroundColor: colors.background }]}>
                <Orb size={58}>
                  <Feather name="star" size={22} color="#FFFFFF" />
                </Orb>
              </View>
            </Pressable>
          );
        }

        const tint = focused ? colors.text : colors.mutedForeground;
        return (
          <Pressable key={route.key} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label} style={styles.item}>
            <Feather name={ICONS[route.name] ?? 'circle'} size={22} color={tint} />
            <Text style={[styles.label, { color: tint, fontFamily: focused ? 'SchibstedGrotesk_600SemiBold' : 'SchibstedGrotesk_500Medium' }]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingTop: 10, paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 52 },
  label: { fontSize: 11 },
  orbSlot: { flex: 1, alignItems: 'center' },
  orbRing: { marginTop: -34, padding: 4, borderRadius: 40 },
});
