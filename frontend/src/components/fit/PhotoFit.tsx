import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import type { Fit } from '@/api/types';
import { useColors } from '@/hooks/useColors';
import { checkDescribedFit } from '@/lib/fit/api';
import { FitBadge } from './FitBadge';

const KINDS = [
  { label: 'Top', name: 'Top', category: 'Tops' },
  { label: 'Bottom', name: 'Trousers', category: 'Bottoms' },
  { label: 'Dress', name: 'Dress', category: 'Dresses' },
  { label: 'Shoes', name: 'Shoes', category: 'Shoes' },
  { label: 'Saree', name: 'Saree', category: 'Dresses' },
];

/** Fit check for a photo that isn't in the closet: say what it is and its size. */
export function PhotoFit({ photoKey }: { photoKey: string }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(KINDS[0]);
  const [size, setSize] = useState('');
  const [brand, setBrand] = useState('');
  const [fit, setFit] = useState<Fit | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOpen(false);
    setFit(null);
    setSize('');
    setBrand('');
    setError(null);
  }, [photoKey]);

  const check = async (k = kind) => {
    setError(null);
    try {
      setFit(await checkDescribedFit({ name: k.name, category: k.category, sizeLabel: size.trim() || undefined, brand: brand.trim() || undefined }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't check the fit.");
    }
  };

  if (!open) {
    return (
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityRole="button" style={styles.open}>
        <Text style={[styles.link, { color: colors.brassText }]}>Will it fit? Check the size</Text>
      </TouchableOpacity>
    );
  }
  const input = [styles.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.card }];
  return (
    <View style={{ gap: 10, marginTop: 10 }}>
      <View style={styles.row}>
        {KINDS.map((k) => (
          <TouchableOpacity
            key={k.label}
            onPress={() => {
              setKind(k);
              setFit(null);
              if (k.label === 'Saree') void check(k);
            }}
            style={[styles.chip, { borderColor: kind === k ? colors.brass : colors.hairline, backgroundColor: kind === k ? colors.brass : colors.card }]}
          >
            <Text style={[styles.link, { color: kind === k ? colors.onBrass : colors.text }]}>{k.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {kind.label !== 'Saree' && (
        <View style={styles.row}>
          <TextInput value={size} onChangeText={setSize} placeholder="Size: M, 40, UK 8" placeholderTextColor={colors.mutedForeground} style={input} accessibilityLabel="Size" />
          <TextInput value={brand} onChangeText={setBrand} placeholder="Brand (optional)" placeholderTextColor={colors.mutedForeground} style={input} accessibilityLabel="Brand" />
          <TouchableOpacity onPress={() => check()} style={[styles.chip, { backgroundColor: colors.brass, borderColor: colors.brass, height: 44 }]}>
            <Text style={[styles.link, { color: colors.onBrass }]}>Check</Text>
          </TouchableOpacity>
        </View>
      )}
      {fit && <FitBadge fit={fit} />}
      {error && <Text style={[styles.link, { color: colors.danger }]}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  open: { paddingVertical: 10, alignSelf: 'center' },
  link: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minWidth: 100, height: 44, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14 },
});
