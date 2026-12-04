/** Where the favourites are kept: a sheet from the bottom, with each piece openable or removable. */
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { APP_FRAME_WIDTH } from '@/constants/layout';
import { useColors } from '@/hooks/useColors';

export function FavouritesSheet<T extends { id: string; name: string }>({
  visible,
  title,
  items,
  picture,
  onClose,
  onOpen,
  onRemove,
}: {
  visible: boolean;
  title: string;
  items: T[];
  picture: (item: T) => React.ReactNode;
  onClose: () => void;
  onOpen: (item: T) => void;
  onRemove: (id: string) => void;
}) {
  const c = useColors();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close favourites" />
        <View style={[styles.sheet, { backgroundColor: c.background, borderColor: c.brass }]}>
          <View style={styles.head}>
            <Text style={[styles.title, { color: c.text }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Feather name="x" size={20} color={c.text} />
            </TouchableOpacity>
          </View>
          {items.length ? (
            <ScrollView contentContainerStyle={styles.grid}>
              {items.map((item) => (
                <View key={item.id} style={styles.cell}>
                  <TouchableOpacity onPress={() => onOpen(item)} accessibilityLabel={item.name}>
                    {picture(item)}
                    <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>{item.name}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => onRemove(item.id)} style={styles.remove} accessibilityRole="button" accessibilityLabel={`Remove ${item.name} from favourites`}>
                    <Feather name="x" size={13} color="#16100C" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          ) : (
            <View style={styles.empty}>
              <Feather name="heart" size={22} color={c.brassText} />
              <Text style={[styles.note, { color: c.mutedForeground }]}>No favourites yet. Swipe a card up to add it.</Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { width: '100%', maxWidth: APP_FRAME_WIDTH, maxHeight: '75%', minHeight: 260, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderBottomWidth: 0, padding: 18, gap: 14 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 8 },
  cell: { width: '31%' },
  name: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12, marginTop: 5, textTransform: 'capitalize' },
  remove: { position: 'absolute', top: 5, right: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 34, paddingHorizontal: 20 },
  note: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, textAlign: 'center' },
});
