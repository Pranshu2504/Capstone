import React, { useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useFit } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { useColors } from '@/hooks/useColors';
import { checkFit } from '@/lib/fit/api';
import { onSizesWanted } from '@/lib/fit/ask';
import { FitBadge } from './FitBadge';
import { SizeEditor } from './SizeEditor';

/**
 * After clothes are added: asks for any size that wasn't in the link or photo,
 * and shows a warning for any that might not fit. Sarees and other unsized
 * pieces are never asked about. Always skippable.
 */
export function SizePrompt() {
  const [queue, setQueue] = useState<ApiWardrobeItem[]>([]);

  useEffect(
    () =>
      onSizesWanted((items) => {
        checkFit(items.map((i) => i.id))
          .then((results) => {
            const wanted = items.filter((i) => results.some((r) => r.itemId === i.id && ['need_size', 'unreadable', 'warning'].includes(r.status)));
            setQueue((q) => [...q, ...wanted]);
          })
          .catch(() => {});
      }),
    [],
  );

  if (!queue.length) return null;
  return <Ask key={queue[0].id} item={queue[0]} left={queue.length - 1} onNext={() => setQueue((q) => q.slice(1))} />;
}

function Ask({ item, left, onNext }: { item: ApiWardrobeItem; left: number; onNext: () => void }) {
  const colors = useColors();
  const [saved, setSaved] = useState<ApiWardrobeItem>(item);
  const fit = useFit(saved);
  const f = fit.data;
  const asking = f?.area && (f.status === 'need_size' || f.status === 'unreadable');
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onNext}>
      <View style={styles.backdrop} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={styles.head}>
            <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={styles.photo} iconSize={14} />
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>{item.name}</Text>
          </View>
          {f && <FitBadge fit={f} />}
          {asking && f?.area ? (
            <SizeEditor item={saved} area={f.area} onSaved={setSaved} />
          ) : null}
          {!f && !fit.isError ? <Text style={[styles.skip, { color: colors.mutedForeground }]}>Checking…</Text> : null}
          <TouchableOpacity onPress={onNext} accessibilityRole="button" style={[styles.next, { borderColor: colors.hairline }]}>
            <Text style={[styles.skip, { color: colors.text }]}>{asking ? 'Skip for now' : left ? `OK, next (${left})` : 'OK'}</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { position: 'absolute', bottom: 0, left: 0, right: 0, maxHeight: '86%', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, paddingBottom: Platform.OS === 'web' ? 24 : 40 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo: { width: 56, height: 68, borderRadius: 12 },
  title: { flex: 1, fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 18 },
  next: { height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  skip: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14, textAlign: 'center' },
});
