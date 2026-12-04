/**
 * The Closet: a welcome with running counts, search, the pieces worn least and
 * most beside the top picks, and the categories as a deck of cards. Adding and
 * trying on live in the menu on the bottom bar.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useLaundryDone, useOutfits, useUploadGarments, useWardrobe } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { CategoryDeck } from '@/components/closet/CategoryDeck';
import { ClosetMenu } from '@/components/closet/ClosetMenu';
import { FavouritesSheet } from '@/components/closet/FavouritesSheet';
import { Highlights } from '@/components/closet/Highlights';
import { OutfitGrid, OutfitsTab } from '@/components/closet/Outfits';
import { PieceGrid } from '@/components/closet/Pieces';
import { SearchBar } from '@/components/closet/SearchBar';
import { Welcome } from '@/components/closet/Welcome';
import GarmentPhoto from '@/components/GarmentPhoto';
import { LinkImportSheet } from '@/components/LinkImportSheet';
import { Segmented } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { allCategories, categoryLabel, matches, sameCategory } from '@/lib/categories';
import { outfitMatches } from '@/lib/outfitGroups';
import { setClosetMenu, useClosetMemory, useClosetMenu } from '@/lib/closetStore';
import { pickImage, pickImages, type PickSource } from '@/utils/pickImage';

export default function WardrobeScreen() {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { data: wardrobe } = useWardrobe();
  const { data: outfits } = useOutfits();
  const memory = useClosetMemory();
  const upload = useUploadGarments();
  const laundry = useLaundryDone();
  const menuOpen = useClosetMenu();

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'pieces' | 'outfits'>('pieces');
  const [note, setNote] = useState('');
  const [importing, setImporting] = useState(false);
  const [showFavourites, setShowFavourites] = useState(false);
  const [newCategory, setNewCategory] = useState<string | null>(null);

  // Where the card deck sits, so its cards can flip as they scroll into view.
  const scrollY = useRef(new Animated.Value(0)).current;
  const [deckTop, setDeckTop] = useState(0);
  const [viewport, setViewport] = useState(0);

  // The menu belongs to this screen: leaving closes it.
  useFocusEffect(useCallback(() => () => setClosetMenu(false), []));

  const categories = allCategories(wardrobe, memory.categories);
  const openItem = (item: ApiWardrobeItem) => navigation.navigate('ClothingCategory', { itemId: item.id });
  const showAll = (category: string) => navigation.navigate('Category', { category });

  // The voice assistant asks for a category or a search.
  const asked = useRoute<any>().params as { filter?: string; search?: string; at?: number } | undefined;
  useEffect(() => {
    if (!asked?.at) return;
    setTab('pieces');
    setQuery(asked.search ?? '');
    const filter = asked.filter;
    if (filter && filter !== 'all' && !asked.search) showAll(categories.find((c) => sameCategory(c, filter)) ?? 'Shoes');
  }, [asked?.at]);

  const searching = query.trim().length > 0;
  const found = searching ? wardrobe.filter((i) => matches(i, query)) : [];
  const foundLooks = searching ? outfits.filter((o) => outfitMatches(o, query)) : [];
  const favourites = memory.favourites.map((id) => wardrobe.find((i) => i.id === id)).filter((i): i is ApiWardrobeItem => Boolean(i));
  const washing = wardrobe.filter((i) => i.status === 'laundry').length;

  /** A captured garment is uploaded, read server-side and filed as a real piece. */
  const capture = async (source: PickSource) => {
    ReactNativeHapticFeedback.trigger('impactLight');
    const garments = source === 'gallery' ? await pickImages('gallery') : [await pickImage('camera')].filter((g) => g !== null);
    if (!garments.length) return;
    setNote('Reading your photo…');
    try {
      const items = await upload.mutateAsync(garments);
      ReactNativeHapticFeedback.trigger('notificationSuccess');
      setNote(`Added ${items.length} ${items.length === 1 ? 'piece' : 'pieces'} to your closet.`);
    } catch (err) {
      ReactNativeHapticFeedback.trigger('notificationError');
      setNote(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const tryOnImage = async () => {
    const garment = await pickImage('gallery');
    if (garment) navigation.navigate('lens', { garment });
  };

  const actions = [
    { icon: 'folder-plus', label: 'Add new category', run: () => setNewCategory('') },
    { icon: 'camera', label: 'Add new piece', run: () => void capture('camera') },
    { icon: 'image', label: 'Add from photos', run: () => void capture('gallery') },
    { icon: 'link', label: 'Add from a link', run: () => setImporting(true) },
    { icon: 'user-check', label: 'Try on from image', run: () => void tryOnImage() },
    { icon: 'external-link', label: 'Try on from link', run: () => navigation.navigate('lens', { mode: 'link' }) },
  ];

  const typed = newCategory?.trim() ?? '';
  const taken = categories.some((c) => sameCategory(c, typed) || sameCategory(categoryLabel(c), typed));
  const saveCategory = () => {
    if (!typed || taken) return;
    memory.addCategory(typed);
    setNewCategory(null);
    setNote(`“${typed}” is now in your closet.`);
  };

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.scroll, { paddingTop: Platform.OS === 'web' ? 40 : insets.top + 10 }]}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: false })}
        onLayout={(e) => setViewport(e.nativeEvent.layout.height)}
      >
        <Welcome pieces={wardrobe.length} outfits={outfits.length} />
        <SearchBar value={query} onChange={setQuery} />
        <Segmented
          style={{ marginTop: 14 }}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pieces', label: 'Pieces' },
            { value: 'outfits', label: 'Outfits' },
          ]}
        />
        {!!note && <Text style={[s.note, { color: colors.brassText }]} accessibilityLiveRegion="polite">{note}</Text>}

        {tab === 'pieces' ? (
          searching ? (
            found.length ? (
              <View style={s.block}>
                <PieceGrid items={found} onOpen={openItem} onNote={setNote} />
              </View>
            ) : (
              <View style={[s.empty, { borderColor: colors.hairline }]}>
                <Feather name="search" size={20} color={colors.mutedForeground} />
                <Text style={[s.emptyText, { color: colors.mutedForeground }]}>Nothing matches. Try another word.</Text>
              </View>
            )
          ) : (
            <>
              <View style={s.block}>
                <Highlights items={wardrobe} favourites={favourites} onOpen={openItem} onFavourites={() => setShowFavourites(true)} />
              </View>
              {washing > 0 && (
                <View style={[s.laundry, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
                  <Text style={[s.small, { color: colors.text, flex: 1 }]}>{washing} in the laundry</Text>
                  <TouchableOpacity onPress={() => laundry.mutate()} disabled={laundry.isPending} hitSlop={8} accessibilityRole="button">
                    <Text style={[s.small, { color: colors.brassText, fontFamily: 'SchibstedGrotesk_600SemiBold' }]}>{laundry.isPending ? 'Saving…' : 'All washed'}</Text>
                  </TouchableOpacity>
                </View>
              )}
              <View style={s.block} onLayout={(e) => setDeckTop(e.nativeEvent.layout.y)}>
                <CategoryDeck categories={categories} items={wardrobe} scrollY={scrollY} top={deckTop} viewport={viewport} onShowAll={showAll} onOpenItem={openItem} />
              </View>
            </>
          )
        ) : searching ? (
          foundLooks.length ? (
            <View style={s.block}>
              <OutfitGrid looks={foundLooks} favourites={memory.favourites} />
            </View>
          ) : (
            <View style={[s.empty, { borderColor: colors.hairline }]}>
              <Feather name="search" size={20} color={colors.mutedForeground} />
              <Text style={[s.emptyText, { color: colors.mutedForeground }]}>No outfit matches. Try another word.</Text>
            </View>
          )
        ) : (
          <OutfitsTab looks={outfits} scrollY={scrollY} top={deckTop} viewport={viewport} onDeckTop={setDeckTop} onOpenItem={openItem} />
        )}
      </Animated.ScrollView>

      <ClosetMenu open={menuOpen} actions={actions} onClose={() => setClosetMenu(false)} />

      <FavouritesSheet
        visible={showFavourites}
        title="Your top picks"
        items={favourites}
        picture={(item) => <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={s.thumb} iconSize={16} />}
        onClose={() => setShowFavourites(false)}
        onOpen={(item) => {
          setShowFavourites(false);
          openItem(item);
        }}
        onRemove={memory.unfavourite}
      />

      <Modal visible={newCategory !== null} transparent animationType="fade" onRequestClose={() => setNewCategory(null)}>
        <View style={s.backdrop}>
          <View style={[s.dialog, { backgroundColor: colors.card, borderColor: colors.brass }]}>
            <Text style={[s.dialogTitle, { color: colors.text }]}>New category</Text>
            <TextInput
              value={newCategory ?? ''}
              onChangeText={setNewCategory}
              onSubmitEditing={saveCategory}
              placeholder="E.g. Gym wear"
              placeholderTextColor={colors.mutedForeground}
              maxLength={30}
              autoFocus
              accessibilityLabel="Category name"
              style={[s.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }]}
            />
            {!!typed && taken && <Text style={[s.small, { color: colors.destructive }]}>You already have that one.</Text>}
            <View style={s.row}>
              <TouchableOpacity style={[s.btn, { borderColor: colors.hairline }]} onPress={() => setNewCategory(null)}>
                <Text style={[s.btnText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.btn, { backgroundColor: colors.brass, borderColor: colors.brass, opacity: typed && !taken ? 1 : 0.5 }]} onPress={saveCategory} disabled={!typed || taken}>
                <Text style={[s.btnText, { color: colors.onBrass }]}>Add</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <LinkImportSheet
        visible={importing}
        onClose={() => setImporting(false)}
        onAdded={(added) => {
          ReactNativeHapticFeedback.trigger('notificationSuccess');
          setImporting(false);
          setTab('pieces');
          setQuery('');
          setNote(added.length === 1 ? `Added “${added[0].name}” to your closet.` : `Added ${added.length} pieces to your closet.`);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  block: { marginTop: 16 },
  thumb: { width: '100%', aspectRatio: 0.82, borderRadius: 12 },
  note: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13, paddingTop: 10, textAlign: 'center' },
  small: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12 },
  laundry: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 12, marginTop: 10 },
  empty: { alignItems: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, paddingVertical: 28, paddingHorizontal: 20, marginTop: 16 },
  emptyText: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  dialog: { width: '84%', maxWidth: 340, borderRadius: 20, borderWidth: 1, padding: 20, gap: 12 },
  dialogTitle: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 19 },
  input: { height: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 16 },
  row: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, height: 46, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
});
