/** A closet piece on its tile, a two-column grid of them, and asking before one is removed. */
import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useDeleteWardrobeItem } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { useColors } from '@/hooks/useColors';

function PieceCard({ item, onPress, onLongPress }: { item: ApiWardrobeItem; onPress: () => void; onLongPress: () => void }) {
  const colors = useColors();
  const today = item.lastWorn && new Date(item.lastWorn).toDateString() === new Date().toDateString();
  const away = item.status && item.status !== 'available';
  return (
    <TouchableOpacity onPress={onPress} onLongPress={onLongPress} activeOpacity={0.88} accessibilityLabel={`${item.name}, worn ${item.timesWorn} times`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
      <View style={styles.tile}>
        <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={StyleSheet.absoluteFill} iconSize={22} />
        <View style={[styles.badge, { backgroundColor: away ? colors.marigoldSoft : today ? colors.brass : 'rgba(255,255,255,0.92)' }]}>
          <Text style={[styles.badgeText, { color: away ? colors.marigoldInk : today ? colors.onBrass : '#121215' }]}>
            {away ? (item.status === 'laundry' ? 'In laundry' : 'Not here') : today ? 'Today' : `${item.timesWorn}× worn`}
          </Text>
        </View>
      </View>
      <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
      <View style={styles.meta}>
        <View style={[styles.dot, { backgroundColor: item.color, borderColor: colors.hairline }]} />
        <Text style={[styles.metaText, { color: colors.mutedForeground }]} numberOfLines={1}>{[item.colorName, item.fabric].filter(Boolean).join(' · ')}</Text>
      </View>
    </TouchableOpacity>
  );
}

/** Long-press asks first: removing a piece removes its photo too. */
export function PieceGrid({ items, onOpen, onNote }: { items: ApiWardrobeItem[]; onOpen: (item: ApiWardrobeItem) => void; onNote: (note: string) => void }) {
  const colors = useColors();
  const remove = useDeleteWardrobeItem();
  const [pending, setPending] = useState<ApiWardrobeItem | null>(null);

  const doRemove = async () => {
    if (!pending) return;
    const item = pending;
    setPending(null);
    try {
      await remove.mutateAsync(item.id);
      ReactNativeHapticFeedback.trigger('notificationSuccess');
      onNote(`Removed “${item.name}”.`);
    } catch (err) {
      ReactNativeHapticFeedback.trigger('notificationError');
      onNote(err instanceof Error ? err.message : "Couldn't remove that piece.");
    }
  };

  return (
    <View style={styles.grid}>
      {items.map((item) => (
        <View key={item.id} style={styles.cell}>
          <PieceCard
            item={item}
            onPress={() => onOpen(item)}
            onLongPress={() => {
              ReactNativeHapticFeedback.trigger('impactMedium');
              setPending(item);
            }}
          />
        </View>
      ))}
      <Modal visible={!!pending} transparent animationType="fade" onRequestClose={() => setPending(null)}>
        <View style={styles.backdrop}>
          <View style={[styles.confirm, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.text }]}>Remove “{pending?.name}”?</Text>
            <Text style={[styles.body, { color: colors.mutedForeground }]}>This deletes the photo too, and ZORA will stop styling you with it.</Text>
            <View style={styles.row}>
              <TouchableOpacity style={[styles.btn, { borderColor: colors.border }]} onPress={() => setPending(null)}>
                <Text style={[styles.btnText, { color: colors.text }]}>Keep it</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { backgroundColor: colors.destructive, borderColor: colors.destructive }]} onPress={doRemove}>
                <Text style={[styles.btnText, { color: colors.destructiveForeground }]}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  cell: { width: '48.4%' },
  card: { borderRadius: 18, borderWidth: 1, padding: 7, paddingBottom: 10 },
  tile: { height: 170, borderRadius: 13, overflow: 'hidden' },
  badge: { position: 'absolute', left: 7, top: 7, borderRadius: 8, paddingHorizontal: 8, height: 22, justifyContent: 'center' },
  badgeText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 10.5 },
  name: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14, marginTop: 8, paddingHorizontal: 3, textTransform: 'capitalize' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1, paddingHorizontal: 3 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
  metaText: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, flex: 1, textTransform: 'capitalize' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  confirm: { width: '84%', maxWidth: 340, borderRadius: 20, borderWidth: 1, padding: 22, gap: 12 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 19, lineHeight: 25 },
  body: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 10, marginTop: 6 },
  btn: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 46, borderRadius: 12, borderWidth: 1 },
  btnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
});
