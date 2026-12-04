/** The texture over the dark theme. Purely visual: touches pass straight through. */
import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { useTheme } from '@/context/ThemeContext';

export function AppGrain({ route }: { route: string }) {
  const { theme } = useTheme();
  // The closet entry has real wood of its own.
  if (theme !== 'dark' || route === 'Door' || route === '') return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={require('../../assets/images/grain.png')} style={styles.tile} resizeMode="repeat" />
    </View>
  );
}

const styles = StyleSheet.create({ tile: { width: '100%', height: '100%' } });
