/**
 * A closet and a standing mirror, drawn with views so they work on web and
 * Android alike. The icon font has neither.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

interface Props {
  size?: number;
  color: string;
}

/** Two doors with their handles, on short feet. */
export function ClosetIcon({ size = 22, color }: Props) {
  const u = size / 22;
  const line = 2 * u;
  const bar = { position: 'absolute' as const, backgroundColor: color, borderRadius: line };
  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.abs, { left: 2.5 * u, top: u, width: 17 * u, height: 18 * u, borderWidth: line, borderColor: color, borderRadius: 2.5 * u }]} />
      <View style={[bar, { left: 11 * u - line / 2, top: 2 * u, width: line, height: 16 * u }]} />
      <View style={[bar, { left: 7.4 * u, top: 8 * u, width: line, height: 4 * u }]} />
      <View style={[bar, { left: 13 * u, top: 8 * u, width: line, height: 4 * u }]} />
      <View style={[bar, { left: 4.6 * u, top: 19 * u, width: line, height: 2.6 * u }]} />
      <View style={[bar, { left: 15.6 * u, top: 19 * u, width: line, height: 2.6 * u }]} />
    </View>
  );
}

/** An oval glass with a glint, on a stand. */
export function MirrorIcon({ size = 22, color }: Props) {
  const u = size / 22;
  const line = 2 * u;
  const bar = { position: 'absolute' as const, backgroundColor: color, borderRadius: line };
  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.abs, { left: 4.5 * u, top: 0.5 * u, width: 13 * u, height: 17 * u, borderWidth: line, borderColor: color, borderRadius: 7 * u }]} />
      <View style={[bar, { left: 8 * u, top: 6 * u, width: 5 * u, height: 1.4 * u, transform: [{ rotate: '-48deg' }] }]} />
      <View style={[bar, { left: 10.4 * u, top: 8.8 * u, width: 2.8 * u, height: 1.4 * u, transform: [{ rotate: '-48deg' }] }]} />
      <View style={[bar, { left: 11 * u - line / 2, top: 17 * u, width: line, height: 3.4 * u }]} />
      <View style={[bar, { left: 6.5 * u, top: 20 * u, width: 9 * u, height: line }]} />
    </View>
  );
}

const styles = StyleSheet.create({ abs: { position: 'absolute' } });
