/** The Closet's heading: the welcome on one line, and the two counts running up from zero. */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { APP_FRAME_WIDTH } from '@/constants/layout';
import { useColors } from '@/hooks/useColors';

const COUNT_MS = 1200;

/** Runs from 0 to `target`; starts over each time the screen is opened. */
function useCountUp(target: number): number {
  const focused = useIsFocused();
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!focused) {
      setValue(0);
      return;
    }
    let frame = 0;
    const start = Date.now();
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / COUNT_MS);
      setValue(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, focused]);
  return value;
}

function Count({ target, one, many }: { target: number; one: string; many: string }) {
  const c = useColors();
  const value = useCountUp(target);
  return (
    <View style={styles.count} accessible accessibilityLabel={`${target} ${target === 1 ? one : many}`}>
      <Text style={[styles.number, { color: c.brassText }]}>{value}</Text>
      <Text style={[styles.unit, { color: c.mutedForeground }]}>{target === 1 ? one : many}</Text>
    </View>
  );
}

export function Welcome({ pieces, outfits }: { pieces: number; outfits: number }) {
  const c = useColors();
  const width = Math.min(useWindowDimensions().width, APP_FRAME_WIDTH);
  // As large as the screen allows while the sentence stays on one line.
  const size = Math.min(30, (width - 40) / 11.8);
  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: c.text, fontSize: size, lineHeight: size * 1.25 }]}>
        Welcome to your closet
      </Text>
      <View style={styles.counts}>
        <Count target={pieces} one="piece" many="pieces" />
        <View style={[styles.rule, { backgroundColor: c.hairline }]} />
        <Count target={outfits} one="outfit" many="outfits" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 12, marginBottom: 18 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', letterSpacing: -0.8, textAlign: 'center' },
  counts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28 },
  count: { alignItems: 'center', minWidth: 72 },
  number: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 32, lineHeight: 36, fontVariant: ['tabular-nums'] },
  unit: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12, letterSpacing: 0.4 },
  rule: { width: 1, height: 34 },
});
