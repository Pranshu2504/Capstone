import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { useSaveBrandSize, useUpdateWardrobeItem } from '@/api/hooks';
import type { ApiWardrobeItem, Fit } from '@/api/types';
import { useColors } from '@/hooks/useColors';

const CHOICES: Record<NonNullable<Fit['area']>, string[]> = {
  top: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', 'Free Size'],
  bottom: ['28', '30', '32', '34', '36', '38', 'M', 'L'],
  shoes: ['UK 5', 'UK 6', 'UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'],
};

/** Records a garment's size (and brand); optionally what the person wears in that brand. */
export function SizeEditor({ item, area, onSaved }: { item: ApiWardrobeItem; area: NonNullable<Fit['area']>; onSaved?: (item: ApiWardrobeItem) => void }) {
  const colors = useColors();
  const update = useUpdateWardrobeItem();
  const brandSave = useSaveBrandSize();
  const [size, setSize] = useState(item.sizeLabel ?? '');
  const [brand, setBrand] = useState(item.brand ?? '');
  const [mine, setMine] = useState('');
  const [error, setError] = useState<string | null>(null);
  const busy = update.isPending || brandSave.isPending;

  const save = async () => {
    setError(null);
    try {
      if (brand.trim() && mine.trim()) await brandSave.mutateAsync({ brand: brand.trim(), area, size: mine.trim() });
      const saved = await update.mutateAsync({ id: item.id, sizeLabel: size.trim() || null, brand: brand.trim() || null });
      onSaved?.(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the size.");
    }
  };

  const input = [styles.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }];
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.chips}>
        {CHOICES[area].map((c) => (
          <TouchableOpacity
            key={c}
            onPress={() => setSize(c)}
            accessibilityRole="button"
            accessibilityState={{ selected: size === c }}
            style={[styles.chip, { borderColor: size === c ? colors.brass : colors.hairline, backgroundColor: size === c ? colors.brass : colors.card }]}
          >
            <Text style={[styles.chipText, { color: size === c ? colors.onBrass : colors.text }]}>{c}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.row}>
        <TextInput value={size} onChangeText={(v) => setSize(v.slice(0, 24))} placeholder="Or type it: 40, 32W, EU 42" placeholderTextColor={colors.mutedForeground} style={input} accessibilityLabel="Garment size" />
        <TextInput value={brand} onChangeText={(v) => setBrand(v.slice(0, 40))} placeholder="Brand (optional)" placeholderTextColor={colors.mutedForeground} style={input} accessibilityLabel="Brand" />
      </View>
      {brand.trim() ? (
        <TextInput value={mine} onChangeText={(v) => setMine(v.slice(0, 24))} placeholder={`The size you wear in ${brand.trim()} (optional)`} placeholderTextColor={colors.mutedForeground} style={input} accessibilityLabel="Your size in this brand" />
      ) : null}
      {error && <Text style={[styles.chipText, { color: colors.danger }]}>{error}</Text>}
      <TouchableOpacity onPress={save} disabled={!size.trim() || busy} style={[styles.save, { backgroundColor: colors.brass, opacity: !size.trim() || busy ? 0.5 : 1 }]} accessibilityRole="button">
        <Text style={[styles.saveText, { color: colors.onBrass }]}>{busy ? 'Saving…' : 'Check the fit'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minWidth: 44, height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  row: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14 },
  save: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
});
