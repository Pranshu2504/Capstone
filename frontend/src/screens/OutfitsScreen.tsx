/**
 * Saved looks: all of them, or one sorting with a chip per value. Below the
 * boxes, the same "Add favourites" pile and favourites pill as the pieces have.
 */
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';

import { useOutfitFeedback, useOutfits } from '@/api/hooks';
import { FavouritesSheet } from '@/components/closet/FavouritesSheet';
import { Mosaic, named, OutfitGrid, type NamedLook } from '@/components/closet/Outfits';
import { SwipeDeck } from '@/components/closet/SwipeDeck';
import { ScreenHeader, SectionHeader } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { useClosetMemory } from '@/lib/closetStore';
import { OUTFIT_GROUPS, sorted, type GroupKey } from '@/lib/outfitGroups';

export default function OutfitsScreen() {
  const c = useColors();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const params = useRoute<any>().params as { group?: GroupKey; value?: string } | undefined;
  const { data: looks, isLoading } = useOutfits();
  const memory = useClosetMemory();
  const feedback = useOutfitFeedback();
  const [value, setValue] = useState<string | undefined>(params?.value);
  const [held, setHeld] = useState(false);
  const [showFavourites, setShowFavourites] = useState(false);

  useEffect(() => setValue(params?.value), [params?.group, params?.value]);

  const group = OUTFIT_GROUPS.find((g) => g.key === params?.group);
  const values = group ? sorted(group, looks) : [];
  const shown = named(value ? (values.find((v) => v.value === value)?.looks ?? []) : looks);
  const favourites = shown.filter((l) => memory.favourites.includes(l.id));
  const title = value ?? group?.title ?? 'All outfits';
  const openDay = (look: NamedLook) => navigation.navigate('Plan', { date: look.date.slice(0, 10) });

  const chip = (label: string, count: number, on: boolean, pick: () => void) => (
    <Pressable key={label} onPress={pick} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[styles.chip, { backgroundColor: on ? c.brass : c.card, borderColor: on ? c.brass : c.hairline }]}>
      <Text style={[styles.chipText, { color: on ? c.onBrass : c.text }]}>{label} · {count}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <ScrollView scrollEnabled={!held} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingTop: Platform.OS === 'web' ? 28 : insets.top + 8 }]}>
        <ScreenHeader title={title} eyebrow={`${shown.length} ${shown.length === 1 ? 'outfit' : 'outfits'}`} onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main'))} />

        {!!group && values.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipRow}>
            {chip('All', looks.length, !value, () => setValue(undefined))}
            {values.map((v) => chip(v.value, v.looks.length, v.value === value, () => setValue(v.value)))}
          </ScrollView>
        )}

        {shown.length ? (
          <>
            <OutfitGrid looks={shown} favourites={memory.favourites} />
            <View style={[styles.rule, { backgroundColor: c.hairline }]} />
            <SectionHeader title="Add favourites" />
            <SwipeDeck
              key={`${params?.group}:${value}`}
              items={shown}
              memory={memory}
              onDragging={setHeld}
              picture={(look) => (
                <View style={styles.face}>
                  <Mosaic look={look} />
                </View>
              )}
              // The stylist learns from likes and dislikes on outfits too.
              onChoice={(look, liked) => feedback.mutate({ outfitId: look.id, liked })}
            />
          </>
        ) : (
          <View style={[styles.empty, { borderColor: c.hairline }]}>
            <Feather name="star" size={22} color={c.mutedForeground} />
            <Text style={[styles.emptyText, { color: c.mutedForeground }]}>{isLoading ? 'Opening the drawer…' : 'No outfits here yet.'}</Text>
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
        title="Favourite outfits"
        items={favourites}
        picture={(look) => (
          <View style={styles.thumb}>
            <Mosaic look={look} />
          </View>
        )}
        onClose={() => setShowFavourites(false)}
        onOpen={(look) => {
          setShowFavourites(false);
          openDay(look);
        }}
        onRemove={memory.unfavourite}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 92 },
  chipRow: { marginHorizontal: -20, marginBottom: 14, flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 20 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  rule: { height: 1, marginTop: 26, marginBottom: 20 },
  face: { flex: 1, borderRadius: 13, overflow: 'hidden' },
  thumb: { width: '100%', aspectRatio: 0.82, borderRadius: 12, overflow: 'hidden' },
  empty: { alignItems: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, paddingVertical: 36, paddingHorizontal: 22 },
  emptyText: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, textAlign: 'center' },
  pillRow: { position: 'absolute', left: 0, right: 0, bottom: 10, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 22, borderRadius: 23, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  pillText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
});
