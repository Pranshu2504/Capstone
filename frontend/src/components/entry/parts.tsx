/** Static pieces of the entry scene, shared by the web and Android motion files. */
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { brandHeading } from '@/constants/brand';
import { entry, HANDLE } from './theme';

const DOORS = {
  left: require('../../../assets/images/closet_door_left.jpg'),
  right: require('../../../assets/images/closet_door_right.jpg'),
};

/** One door leaf: the wood, plus the darker edge that shows its thickness. */
export function DoorFace({ side }: { side: 'left' | 'right' }) {
  return (
    <View style={styles.fill}>
      <Image source={DOORS[side]} style={styles.image} resizeMode="stretch" />
      <View style={[styles.edge, side === 'left' ? { right: 0 } : { left: 0 }]} />
    </View>
  );
}

/** The tap target over both handles. */
export function HandleButton({ onPress, children }: { onPress: () => void; children?: React.ReactNode }) {
  return (
    <>
      {children}
      <Pressable onPress={onPress} style={styles.handleHit} accessibilityRole="button" accessibilityLabel="Open the closet" />
    </>
  );
}

/** Soft gold light around each handle; the motion files make it breathe. */
export function HandleGlow({ side, style }: { side: 'left' | 'right'; style?: StyleProp<ViewStyle> }) {
  // Half-door measurements, expressed as fractions of the whole closet.
  const near = `${parseFloat(HANDLE.inset) / 2}%` as const;
  const width = `${parseFloat(HANDLE.width) / 2}%` as const;
  return (
    <View
      pointerEvents="none"
      style={[styles.glow, { top: HANDLE.top, height: HANDLE.height, width }, side === 'left' ? { right: '50%', marginRight: near } : { left: '50%', marginLeft: near }, style]}
    />
  );
}

/** A four-point star drawn with views, so it looks the same everywhere. */
export function Star({ size }: { size: number }) {
  const ray = Math.max(1.5, size * 0.12);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={[styles.ray, { width: ray, height: size, borderRadius: ray }]} />
      <View style={[styles.ray, { width: size, height: ray, borderRadius: ray }]} />
      <View style={[styles.ray, { width: size * 0.32, height: size * 0.32, borderRadius: size, transform: [{ rotate: '45deg' }] }]} />
    </View>
  );
}

export function Wordmark({ size }: { size: number }) {
  const spacing = size * 0.14;
  return (
    <Text
      accessibilityRole="header"
      style={[brandHeading, styles.wordmark, { fontSize: size, lineHeight: size * 1.3, letterSpacing: spacing, paddingLeft: spacing }]}
    >
      ZORA
    </Text>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#8A5A2E', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  edge: { position: 'absolute', top: 0, bottom: 0, width: 4, backgroundColor: '#5E3B1F' },
  handleHit: { position: 'absolute', left: '30%', width: '40%', top: '31%', height: '51%' },
  glow: { position: 'absolute', borderRadius: 6, borderWidth: 1, borderColor: entry.goldLight, shadowColor: entry.goldLight, shadowOpacity: 1, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
  ray: { position: 'absolute', backgroundColor: '#FFF3CF', shadowColor: entry.goldLight, shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
  wordmark: { color: entry.gold, textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.65)', textShadowRadius: 14, textShadowOffset: { width: 0, height: 3 } },
});
