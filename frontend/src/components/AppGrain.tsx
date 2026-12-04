/** The texture over the app: leather grain when dark, linen when light. Touches pass straight through. */
import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { useTheme } from '@/context/ThemeContext';

const TILES = {
  dark: require('../../assets/images/grain.png'),
  light: require('../../assets/images/grain_light.png'),
};

export function AppGrain({ route }: { route: string }) {
  const { theme } = useTheme();
  // The closet entry has real wood of its own.
  if (route === 'Door' || route === '') return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={TILES[theme]} style={styles.tile} resizeMode="repeat" />
    </View>
  );
}

const styles = StyleSheet.create({ tile: { width: '100%', height: '100%' } });
