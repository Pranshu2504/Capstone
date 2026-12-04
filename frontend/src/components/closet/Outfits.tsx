/**
 * The Closet's Outfits side: a pill to every saved look, today's recommendation,
 * and the sortings (occasion, colour, vibe…) as a deck of cards.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TouchableOpacity, View, type Animated } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useAmbient, useOutfitToday, useRecommendFeed, useWearLook } from '@/api/hooks';
import type { ApiOutfit, ApiWardrobeItem } from '@/api/types';
import { CardDeck } from '@/components/closet/CardDeck';
import GarmentPhoto from '@/components/GarmentPhoto';
import { MirrorIcon } from '@/components/NavIcons';
import { useColors } from '@/hooks/useColors';
import { fromISODate } from '@/lib/dates';
import { OUTFIT_GROUPS, sorted, type GroupKey } from '@/lib/outfitGroups';

/** A saved look in the shape the swipe pile and favourites use. */
export type NamedLook = ApiOutfit & { name: string };
export const named = (looks: ApiOutfit[]): NamedLook[] => looks.map((l) => ({ ...l, name: l.headline }));

/** Up to four of a look's pieces, tiled. */
export function Mosaic({ look }: { look: ApiOutfit }) {
  const pieces = look.itemDetails.slice(0, 4);
  return (
    <View style={styles.mosaic}>
      {pieces.map((p, i) => (
        <GarmentPhoto key={p.id} uri={p.image} color={p.color} iconSize={11} style={[styles.tile, pieces.length < 3 && styles.tall, pieces.length === 1 && styles.wide, pieces.length === 3 && i === 2 && styles.wide]} />
      ))}
    </View>
  );
}

const dayOf = (look: ApiOutfit) => fromISODate(look.date.slice(0, 10)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** Looks two to a row; tapping one opens its day in the planner. */
export function OutfitGrid({ looks, favourites }: { looks: ApiOutfit[]; favourites: string[] }) {
  const c = useColors();
  const navigation = useNavigation<any>();
  return (
    <View style={styles.grid}>
      {looks.map((look) => (
        <Pressable key={look.id} onPress={() => navigation.navigate('Plan', { date: look.date.slice(0, 10) })} style={[styles.card, { backgroundColor: c.card, borderColor: c.hairline }]} accessibilityRole="button" accessibilityLabel={`${look.headline}, ${dayOf(look)}`}>
          <View style={styles.cardPicture}>
            <Mosaic look={look} />
          </View>
          <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>{look.headline}</Text>
          <Text style={[styles.meta, { color: c.mutedForeground }]} numberOfLines={1}>{dayOf(look)}</Text>
          {favourites.includes(look.id) && (
            <View style={[styles.heart, { backgroundColor: c.brass }]}>
              <Feather name="heart" size={12} color={c.onBrass} />
            </View>
          )}
        </Pressable>
      ))}
    </View>
  );
}

/** The stylist's pick for today; before it has one, whatever is saved for today. */
function TodaysPick({ onOpenItem }: { onOpenItem: (item: ApiWardrobeItem) => void }) {
  const c = useColors();
  const navigation = useNavigation<any>();
  const { data: ambient, isLoading: ambientLoading } = useAmbient();
  const feed = useRecommendFeed({ weather: ambient ? { tempC: ambient.temperature, summary: ambient.label } : null, enabled: !ambientLoading });
  const { data: today } = useOutfitToday();
  const wear = useWearLook();
  const [shuffle, setShuffle] = useState(0);
  const [note, setNote] = useState('');

  const looks = feed.data?.looks ?? [];
  const pick = looks.length ? looks[shuffle % looks.length] : undefined;
  const pieces = pick?.items ?? today?.itemDetails ?? [];
  const headline = pick?.headline ?? today?.headline;
  const why = pick ? (pick.reasons[0] ?? pick.subhead) : (today?.subhead ?? '');

  const wearIt = async () => {
    if (!pick) return;
    ReactNativeHapticFeedback.trigger('impactMedium');
    try {
      await wear.mutateAsync({ ...pick, occasion: feed.data?.context.occasion });
      setNote('Saved as today’s outfit.');
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Couldn't save that.");
    }
  };

  return (
    <View style={[styles.pick, { backgroundColor: c.card, borderColor: c.brass }]}>
      <View style={styles.pickHead}>
        <Text style={[styles.heading, { color: c.text }]}>Today’s recommendation</Text>
        {!!pick?.match && <Text style={[styles.match, { color: c.brassText }]}>{pick.match}% match</Text>}
      </View>
      {pieces.length ? (
        <>
          <View style={styles.pickPieces}>
            {pieces.slice(0, 4).map((p) => (
              <Pressable key={p.id} onPress={() => onOpenItem(p)} style={styles.pickPiece} accessibilityLabel={p.name}>
                <GarmentPhoto uri={p.image} color={p.color} label={p.colorName} style={StyleSheet.absoluteFill} iconSize={14} />
              </Pressable>
            ))}
          </View>
          <Text style={[styles.pickName, { color: c.text }]} numberOfLines={1}>{headline}</Text>
          {!!why && <Text style={[styles.meta, { color: c.mutedForeground, paddingHorizontal: 0 }]} numberOfLines={2}>{why.charAt(0).toUpperCase() + why.slice(1)}</Text>}
          <View style={styles.actions}>
            {pick && (
              <TouchableOpacity onPress={wearIt} disabled={wear.isPending} style={[styles.btn, { backgroundColor: c.brass, borderColor: c.brass }]} accessibilityRole="button">
                <Feather name="check" size={15} color={c.onBrass} />
                <Text style={[styles.btnText, { color: c.onBrass }]}>Wear this</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => navigation.navigate('ScreenRemote', { live: true })} style={[styles.btn, { borderColor: c.hairline }]} accessibilityRole="button">
              <MirrorIcon size={16} color={c.text} />
              <Text style={[styles.btnText, { color: c.text }]}>Try on mirror</Text>
            </TouchableOpacity>
            {looks.length > 1 && (
              <TouchableOpacity onPress={() => { setShuffle((n) => n + 1); setNote(''); }} style={[styles.round, { borderColor: c.hairline }]} accessibilityLabel="Another recommendation">
                <Feather name="shuffle" size={16} color={c.text} />
              </TouchableOpacity>
            )}
          </View>
          {!!note && <Text style={[styles.meta, { color: c.brassText, paddingHorizontal: 0 }]}>{note}</Text>}
        </>
      ) : feed.isLoading ? (
        <ActivityIndicator color={c.brass} style={{ paddingVertical: 26 }} />
      ) : (
        <Text style={[styles.meta, { color: c.mutedForeground, paddingHorizontal: 0, paddingVertical: 14, textAlign: 'center' }]}>Add a few clothes and ZORA will suggest an outfit each day.</Text>
      )}
    </View>
  );
}

interface Props {
  looks: ApiOutfit[];
  scrollY: Animated.Value;
  top: number;
  viewport: number;
  onDeckTop: (y: number) => void;
  onOpenItem: (item: ApiWardrobeItem) => void;
}

export function OutfitsTab({ looks, scrollY, top, viewport, onDeckTop, onOpenItem }: Props) {
  const c = useColors();
  const navigation = useNavigation<any>();
  const showAll = (group?: GroupKey, value?: string) => navigation.navigate('Outfits', { group, value });
  return (
    <>
      <Pressable onPress={() => showAll()} style={[styles.allPill, { backgroundColor: c.brass }]} accessibilityRole="button" accessibilityLabel={`All outfits, ${looks.length}`}>
        <Feather name="grid" size={15} color={c.onBrass} />
        <Text style={[styles.btnText, { color: c.onBrass }]}>All outfits · {looks.length}</Text>
        <Feather name="arrow-right" size={15} color={c.onBrass} />
      </Pressable>

      <View style={styles.block}>
        <TodaysPick onOpenItem={onOpenItem} />
      </View>

      {looks.length ? (
        <View style={styles.block} onLayout={(e) => onDeckTop(e.nativeEvent.layout.y)}>
          <CardDeck
            scrollY={scrollY}
            top={top}
            viewport={viewport}
            onShowAll={(key) => showAll(key as GroupKey)}
            cards={OUTFIT_GROUPS.map((group) => {
              const values = sorted(group, looks);
              return {
                key: group.key,
                title: group.title,
                detail: values.length ? values.map((v) => v.value).join(', ') : 'nothing yet',
                fan: values.slice(0, 3).map((v) => <Mosaic key={v.value} look={v.looks[0]} />),
                // The drawer holds one stack per value; tapping it opens that value.
                drawer: values.map((v) => ({ key: v.value, caption: `${v.value} (${v.looks.length})`, picture: <Mosaic look={v.looks[0]} />, onPress: () => showAll(group.key, v.value) })),
              };
            })}
          />
        </View>
      ) : (
        <View style={[styles.empty, { borderColor: c.hairline }]}>
          <Feather name="star" size={20} color={c.mutedForeground} />
          <Text style={[styles.meta, { color: c.mutedForeground, textAlign: 'center' }]}>No saved looks yet. Wear one and it will be sorted here.</Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  mosaic: { flex: 1, alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', alignContent: 'space-between', justifyContent: 'space-between', backgroundColor: '#D8CEBD' },
  tile: { width: '49.2%', height: '49.2%' },
  tall: { height: '100%' },
  wide: { width: '100%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: { width: '48.4%', borderRadius: 18, borderWidth: 1, padding: 7, paddingBottom: 10 },
  cardPicture: { height: 156, borderRadius: 13, overflow: 'hidden' },
  name: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14, marginTop: 8, paddingHorizontal: 3, textTransform: 'capitalize' },
  meta: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, lineHeight: 17, paddingHorizontal: 3 },
  heart: { position: 'absolute', top: 14, right: 14, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  allPill: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 9, height: 42, paddingHorizontal: 20, borderRadius: 21, marginTop: 14 },
  block: { marginTop: 14 },
  pick: { borderWidth: 1, borderRadius: 22, padding: 14, gap: 8 },
  pickHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  heading: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 17, letterSpacing: -0.3 },
  match: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 12 },
  pickPieces: { flexDirection: 'row', gap: 7 },
  pickPiece: { flex: 1, height: 108, borderRadius: 12, overflow: 'hidden' },
  pickName: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15, textTransform: 'capitalize' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 42, borderRadius: 12, borderWidth: 1 },
  btnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  round: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, paddingVertical: 28, paddingHorizontal: 20, marginTop: 14 },
});
