import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';

import { useColors } from '@/hooks/useColors';

const ICONS: Record<string, string> = {
  mirror: 'sun',
  wardrobe: 'grid',
  lens: 'camera',
  calendar: 'calendar',
  profile: 'user',
};

/**
 * Floating pill tab bar. It sits in normal layout flow (not absolutely
 * positioned), so no screen needs extra bottom padding to stay clear of it.
 */
export function ZoraTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, Platform.OS === 'web' ? 14 : 10);

  return (
    <View style={[styles.wrap, { paddingBottom: bottom, backgroundColor: colors.background }]}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: colors.glass,
            borderColor: colors.hairline,
            shadowColor: '#000',
          },
        ]}
      >
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const label = typeof options.title === 'string' ? options.title : route.name;
          const focused = state.index === index;
          const tint = focused ? colors.brassText : colors.mutedForeground;

          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              style={styles.item}
            >
              <View style={[styles.iconPill, focused && { backgroundColor: colors.brassSubtle }]}>
                <Feather name={ICONS[route.name] ?? 'circle'} size={20} color={tint} />
              </View>
              <Text style={[styles.label, { color: tint }]} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 6 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 66,
    borderRadius: 33,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 8,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 56 },
  iconPill: { width: 46, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Inter_500Medium', fontSize: 11, letterSpacing: 0.1 },
});
