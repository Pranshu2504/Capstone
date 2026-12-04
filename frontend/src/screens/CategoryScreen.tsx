/**
 * One category: every piece in its own box, then "Add favourites", a pile of the
 * same pieces to swipe through, and a pill that keeps the favourites.
 */
import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';

import { useUpdateWardrobeItem, useUploadGarments, useWardrobe } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { FavouritesSheet } from '@/components/closet/FavouritesSheet';
import { PieceGrid } from '@/components/closet/Pieces';
import GarmentPhoto from '@/components/GarmentPhoto';
import { SwipeDeck } from '@/components/closet/SwipeDeck';
import { ScreenHeader, SectionHeader } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { categoryLabel, itemsIn } from '@/lib/categories';
import { useClosetMemory } from '@/lib/closetStore';
import { pickImages } from '@/utils/pickImage';

export default function CategoryScreen() {
  const c = useColors();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const category: string = useRoute<any>().params?.category ?? 'Tops';
  const { data: wardrobe, isLoading } = useWardrobe();
  const memory = useClosetMemory();
  const upload = useUploadGarments();
  const update = useUpdateWardrobeItem();
  const [held, setHeld] = useState(false);
  const [showFavourites, setShowFavourites] = useState(false);
  const [note, setNote] = useState('');

  const items = itemsIn(wardrobe, category);
  const favourites = items.filter((i) => memory.favourites.includes(i.id));
  const label = categoryLabel(category);
  const open = (item: ApiWardrobeItem) => navigation.navigate('ClothingCategory', { itemId: item.id });

  /** Photos added from here are filed here, whatever the photo reader guessed. */
  const addHere = async () => {
    const images = await pickImages('gallery');
    if (!images.length) return;
    setNote('Reading your photo…');
    try {
      const added = await upload.mutateAsync(images);
      await Promise.all(added.map((item) => update.mutateAsync({ id: item.id, category })));
      setNote(`Added to ${label}.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Couldn't add that photo.");
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <ScrollView scrollEnabled={!held} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingTop: Platform.OS === 'web' ? 28 : insets.top + 8 }]}>
        <ScreenHeader title={label} eyebrow={`${items.length} ${items.length === 1 ? 'piece' : 'pieces'}`} onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main'))} />
        {!!note && <Text style={[styles.note, { color: c.brassText }]}>{note}</Text>}

        {items.length ? (
          <>
            <PieceGrid items={items} onOpen={open} onNote={setNote} />
            <View style={[styles.rule, { backgroundColor: c.hairline }]} />
            <SectionHeader title="Add favourites" />
            <SwipeDeck key={category} items={items} memory={memory} onDragging={setHeld} picture={(item) => <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={styles.face} iconSize={24} />} />
          </>
        ) : (
          <View style={[styles.empty, { borderColor: c.hairline }]}>
            <Feather name="inbox" size={22} color={c.mutedForeground} />
            <Text style={[styles.emptyText, { color: c.mutedForeground }]}>
              {isLoading ? 'Opening the drawer…' : `Nothing in ${label} yet. Add a photo here, or open a piece and change its category.`}
            </Text>
            {!isLoading && (
              <Pressable onPress={addHere} disabled={upload.isPending} style={[styles.add, { backgroundColor: c.brass, opacity: upload.isPending ? 0.6 : 1 }]} accessibilityRole="button">
                <Text style={[styles.addText, { color: c.onBrass }]}>Add a piece here</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>

      <View style={styles.pillRow} pointerEvents="box-none">
        <Pressable onPress={() => setShowFavourites(true)} style={[styles.pill, { backgroundColor: c.brass }]} accessibilityRole="button" accessibilityLabel={`Favourites, ${favourites.length}`}>
          <Feather name="heart" size={16} color={c.onBrass} />
          <Text style={[styles.pillText, { color: c.onBrass }]}>Favourites · {favourites.length}</Text>
        </Pressable>
      </View>

      <FavouritesSheet
        visible={showFavourites}
        title={`Favourite ${label.toLowerCase()}`}
        items={favourites}
        picture={(item) => <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={styles.thumb} iconSize={16} />}
        onClose={() => setShowFavourites(false)}
        onOpen={(item) => {
          setShowFavourites(false);
          open(item);
        }}
        onRemove={memory.unfavourite}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 92 },
  face: { flex: 1, borderRadius: 13 },
  thumb: { width: '100%', aspectRatio: 0.82, borderRadius: 12 },
  note: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13, marginBottom: 10 },
  rule: { height: 1, marginTop: 26, marginBottom: 20 },
  empty: { alignItems: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, paddingVertical: 36, paddingHorizontal: 22 },
  emptyText: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  add: { height: 44, paddingHorizontal: 20, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  addText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
  pillRow: { position: 'absolute', left: 0, right: 0, bottom: 10, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 22, borderRadius: 23, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  pillText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
});
