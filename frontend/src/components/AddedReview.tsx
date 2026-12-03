import React, { useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { useFit, useUpdateWardrobeItem } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { BackgroundToggle } from '@/components/BackgroundToggle';
import { FitBadge } from '@/components/fit/FitBadge';
import { SizeEditor } from '@/components/fit/SizeEditor';
import GarmentPhoto from '@/components/GarmentPhoto';
import { useColors } from '@/hooks/useColors';
import { onAdded } from '@/lib/added';

const CATEGORIES = ['Tops', 'Bottoms', 'Dresses', 'Outerwear', 'Shoes', 'Accessories'];

/**
 * Shown after clothes are added, however they arrived: fix what was read
 * wrongly, record the size, see whether it should fit. Always skippable.
 */
export function AddedReview() {
  const [queue, setQueue] = useState<ApiWardrobeItem[]>([]);
  useEffect(() => onAdded((items) => setQueue((q) => [...q, ...items])), []);
  if (!queue.length) return null;
  return <Review key={queue[0].id} item={queue[0]} left={queue.length - 1} onNext={() => setQueue((q) => q.slice(1))} onSkipAll={() => setQueue([])} />;
}

function Review({ item, left, onNext, onSkipAll }: { item: ApiWardrobeItem; left: number; onNext: () => void; onSkipAll: () => void }) {
  const colors = useColors();
  const update = useUpdateWardrobeItem();
  const [saved, setSaved] = useState(item);
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(item.category);
  const [colour, setColour] = useState(item.colorName);
  const [error, setError] = useState<string | null>(null);
  const fit = useFit(saved);
  const f = fit.data;
  const changed = name.trim() !== saved.name || category !== saved.category || colour.trim() !== saved.colorName;
  const valid = Boolean(name.trim() && colour.trim());

  const save = async () => {
    setError(null);
    try {
      setSaved(await update.mutateAsync({ id: item.id, name: name.trim(), category, colorName: colour.trim() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that.");
    }
  };

  const input = [styles.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }];
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onNext}>
      <View style={styles.backdrop} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
          <View style={styles.head}>
            <GarmentPhoto uri={saved.image} color={saved.color} label={saved.colorName} style={styles.photo} iconSize={14} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>Added to your closet</Text>
              <Text style={[styles.small, { color: colors.mutedForeground }]}>Check the details{left ? ` · ${left} more after this` : ''}</Text>
            </View>
          </View>
          <BackgroundToggle item={saved} onChange={setSaved} />
          <TextInput value={name} onChangeText={(v) => setName(v.slice(0, 80))} style={input} accessibilityLabel="Name" placeholder="Name" placeholderTextColor={colors.mutedForeground} />
          <View style={styles.chips}>
            {CATEGORIES.map((c) => (
              <TouchableOpacity
                key={c}
                onPress={() => setCategory(c)}
                accessibilityRole="button"
                accessibilityState={{ selected: category === c }}
                style={[styles.chip, { borderColor: category === c ? colors.brass : colors.hairline, backgroundColor: category === c ? colors.brass : colors.card }]}
              >
                <Text style={[styles.small, { color: category === c ? colors.onBrass : colors.text }]}>{c}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput value={colour} onChangeText={(v) => setColour(v.slice(0, 40))} style={input} accessibilityLabel="Colour" placeholder="Colour" placeholderTextColor={colors.mutedForeground} />
          {changed && (
            <TouchableOpacity onPress={save} disabled={!valid || update.isPending} accessibilityRole="button" style={[styles.button, { backgroundColor: colors.brass, borderColor: colors.brass, opacity: valid ? 1 : 0.5 }]}>
              <Text style={[styles.buttonText, { color: colors.onBrass }]}>{update.isPending ? 'Saving…' : 'Save details'}</Text>
            </TouchableOpacity>
          )}
          {error && <Text style={[styles.small, { color: colors.danger }]}>{error}</Text>}
          {f && (
            <FitBadge fit={f}>
              {f.area && (f.status === 'need_size' || f.status === 'unreadable') ? <SizeEditor item={saved} area={f.area} onSaved={setSaved} /> : null}
            </FitBadge>
          )}
          <TouchableOpacity onPress={onNext} disabled={update.isPending} accessibilityRole="button" style={[styles.button, { borderColor: colors.hairline }]}>
            <Text style={[styles.buttonText, { color: colors.text }]}>{changed ? 'Discard changes' : left ? 'Looks good, next' : 'Done'}</Text>
          </TouchableOpacity>
          {left > 1 && (
            <TouchableOpacity onPress={onSkipAll} hitSlop={8}>
              <Text style={[styles.small, { color: colors.mutedForeground, textAlign: 'center' }]}>Skip the rest</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { position: 'absolute', bottom: 0, left: 0, right: 0, maxHeight: '90%', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, paddingBottom: Platform.OS === 'web' ? 24 : 40 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo: { width: 64, height: 78, borderRadius: 12 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 18 },
  small: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13 },
  input: { height: 44, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, justifyContent: 'center' },
  button: { height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
});
