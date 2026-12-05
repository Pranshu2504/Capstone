/** Pick one of your own pieces: a grid of the wardrobe's photos in a sheet. */
import React from 'react';
import { ActivityIndicator, Image, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { useWardrobe } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { API_BASE_URL } from '@/config/api';
import { useColors } from '@/hooks/useColors';
import { garmentPhoto } from '@/mirror/garment';
import type { PickedImage } from '@/utils/pickImage';

const photoOf = (item: ApiWardrobeItem) => {
  const img = garmentPhoto(item);
  return img?.startsWith('/') ? `${API_BASE_URL}${img}` : img;
};

export function WardrobePicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (garment: PickedImage) => void }) {
  const colors = useColors();
  const { data: wardrobe, isLoading, isError, refetch } = useWardrobe();
  // A try-on needs a picture of the piece: ones without a photo can't be used.
  const pieces = wardrobe.filter((item) => photoOf(item));
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <View style={styles.head}>
          <Text style={[styles.title, { color: colors.text }]}>My wardrobe</Text>
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Feather name="x" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>
        {isLoading ? (
          <ActivityIndicator color={colors.brass} />
        ) : isError ? (
          <TouchableOpacity onPress={() => refetch()}>
            <Text style={[styles.note, { color: colors.danger }]}>Couldn't load your wardrobe. Tap to retry.</Text>
          </TouchableOpacity>
        ) : !pieces.length ? (
          <Text style={[styles.note, { color: colors.mutedForeground }]}>No pieces with a photo yet. Add one in your Closet first.</Text>
        ) : (
          <ScrollView contentContainerStyle={styles.grid}>
            {pieces.map((item) => (
              <TouchableOpacity
                key={item.id}
                style={styles.tile}
                accessibilityRole="button"
                accessibilityLabel={item.name}
                onPress={() => {
                  onPick({ uri: photoOf(item)!, name: 'garment.jpg', type: 'image/jpeg' });
                  onClose();
                }}
              >
                <Image source={{ uri: photoOf(item) }} style={[styles.photo, { backgroundColor: colors.muted }]} resizeMode="cover" />
                <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { marginTop: 'auto', maxHeight: '80%', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 16 },
  note: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, paddingVertical: 16, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 20 },
  tile: { width: '31%', gap: 4 },
  photo: { width: '100%', aspectRatio: 3 / 4, borderRadius: 12 },
  name: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12 },
});
