/** "Colour palette" of the outfit in the photo the person just added. */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/useColors';
import { paletteOf, paletteSupported, type Swatch } from '@/lib/palette';

export function PhotoPalette({ uri, from }: { uri: string; /** Which photo was read. */ from: string }) {
  const c = useColors();
  const [swatches, setSwatches] = useState<Swatch[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSwatches(null);
    paletteOf(uri)
      .then((s) => !cancelled && setSwatches(s))
      .catch(() => !cancelled && setSwatches([]));
    return () => {
      cancelled = true;
    };
  }, [uri]);

  if (!paletteSupported) return null;
  return (
    <View style={[styles.box, { backgroundColor: c.card, borderColor: c.hairline }]}>
      <Text style={[styles.title, { color: c.text }]}>Colour palette</Text>
      <Text style={[styles.note, { color: c.mutedForeground }]}>
        {swatches === null ? 'Reading the colours…' : swatches.length ? `From ${from}` : "Couldn't read the colours in that photo."}
      </Text>
      {!!swatches?.length && (
        <View style={styles.row}>
          {swatches.map((s) => (
            <View key={s.hex} style={styles.swatch} accessible accessibilityLabel={`${s.name}, ${s.hex}`}>
              <View style={[styles.dot, { backgroundColor: s.hex, borderColor: c.hairline }]} />
              <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>{s.name}</Text>
              <Text style={[styles.hex, { color: c.mutedForeground }]}>{s.hex}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginHorizontal: 20, marginTop: 16, borderRadius: 20, borderWidth: 1, padding: 16, gap: 4 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 17 },
  note: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12 },
  row: { flexDirection: 'row', justifyContent: 'flex-start', gap: 6, marginTop: 10 },
  swatch: { flex: 1, maxWidth: 66, alignItems: 'center', gap: 3 },
  dot: { width: 40, height: 40, borderRadius: 20, borderWidth: 1 },
  name: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 11 },
  hex: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 9.5 },
});
