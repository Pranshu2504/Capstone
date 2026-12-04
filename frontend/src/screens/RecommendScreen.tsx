/**
 * Recommendations: ranked looks from the person's own wardrobe for a day and
 * occasion, plus shopping ideas that fill real gaps. Everything comes from
 * POST /api/recommend/feed — profile, history, weather, festivals and the
 * calendar are all weighed server-side.
 */
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useAmbient, useReactToLook, useRecommendFeed, useUser, useWearLook } from '@/api/hooks';
import type { RecLook, RecShoppingItem } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { Card, ScreenHeader, SectionHeader, type } from '@/components/ui';
import { SCREEN_WIDTH } from '@/constants/layout';
import { useColors } from '@/hooks/useColors';

const OCCASIONS: { value: string | null; label: string }[] = [
  { value: null, label: 'For today' },
  { value: 'office', label: 'Office' },
  { value: 'casual', label: 'Casual' },
  { value: 'date', label: 'Date' },
  { value: 'indian', label: 'Festive' },
  { value: 'events', label: 'Party' },
  { value: 'formal', label: 'Formal' },
  { value: 'travel', label: 'Travel' },
];

const OCCASION_LABEL: Record<string, string> = {
  office: 'the office', casual: 'a casual day', date: 'a date', indian: 'a festive day', events: 'a party',
  formal: 'a formal day', travel: 'travel', campus: 'campus', workout: 'a workout',
};

const SOURCE_LABEL: Record<string, string> = {
  asked: 'you chose it',
  plan: 'from your calendar',
  festival: 'festival day',
  weekday: 'a free day',
  profile: 'your work dress code',
};

const CARD_W = Math.min(SCREEN_WIDTH - 56, 380);

export default function RecommendScreen() {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const [occasion, setOccasion] = useState<string | null>(route.params?.occasion ?? null);
  const [worn, setWorn] = useState<string | null>(null);

  const { data: ambient } = useAmbient();
  const { data: user } = useUser();
  const weather = ambient ? { tempC: ambient.temperature, summary: ambient.label } : null;
  const feed = useRecommendFeed({ occasion, weather });
  const wear = useWearLook();
  const react = useReactToLook();
  /** Looks passed on here: hidden at once; the next feed learns from them. */
  const [passed, setPassed] = useState<string[]>([]);

  const topPad = Platform.OS === 'web' ? 52 : insets.top + 8;
  const bottomPad = Platform.OS === 'web' ? 34 : insets.bottom;
  const ctx = feed.data?.context;

  const wearLook = async (look: RecLook) => {
    ReactNativeHapticFeedback.trigger('impactMedium');
    try {
      await wear.mutateAsync({ ...look, occasion: ctx?.occasion });
      setWorn(look.id);
      ReactNativeHapticFeedback.trigger('notificationSuccess');
    } catch {
      ReactNativeHapticFeedback.trigger('notificationError');
    }
  };

  const pass = (look: RecLook) => {
    ReactNativeHapticFeedback.trigger('impactLight');
    react.mutate({ itemIds: look.itemIds, liked: false, source: 'feed' });
    const next = [...passed, look.id];
    setPassed(next);
    // Passed on every look: ask again, now knowing what was not wanted.
    if (feed.data && feed.data.looks.every((l) => next.includes(l.id))) {
      setPassed([]);
      void feed.refetch();
    }
  };

  const eyebrow = ctx
    ? [new Date(`${ctx.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), ctx.tempC != null ? `${Math.round(ctx.tempC)}°${ctx.weatherSummary ? ` ${ctx.weatherSummary.toLowerCase()}` : ''}` : null]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingTop: topPad, paddingBottom: bottomPad + 40 }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.pad}>
        <ScreenHeader title="Picked for you" eyebrow={eyebrow} onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined} />
      </View>

      {/* Occasion chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {OCCASIONS.map((o) => {
          const on = o.value === occasion;
          return (
            <TouchableOpacity
              key={o.label}
              onPress={() => {
                ReactNativeHapticFeedback.trigger('selection');
                setOccasion(o.value);
                setWorn(null);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={[styles.chip, { backgroundColor: on ? colors.text : colors.card, borderColor: on ? colors.text : colors.hairline }]}
            >
              <Text style={[styles.chipText, { color: on ? colors.background : colors.text }]}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {feed.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brass} />
          <Text style={[type.meta, { color: colors.mutedForeground, marginTop: 12 }]}>Reading your wardrobe, the weather and your history…</Text>
        </View>
      ) : feed.isError ? (
        <View style={styles.center}>
          <Feather name="wifi-off" size={22} color={colors.mutedForeground} />
          <Text style={[type.h3, { color: colors.text, marginTop: 10 }]}>Couldn't get recommendations</Text>
          <TouchableOpacity onPress={() => feed.refetch()} accessibilityRole="button">
            <Text style={[type.label, { color: colors.brassText, marginTop: 8 }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : feed.data && !feed.data.wardrobeSize ? (
        <View style={[styles.pad, { marginTop: 8 }]}>
          <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
            <Feather name="camera" size={22} color={colors.brassText} />
            <Text style={[type.h2, { color: colors.text }]}>Add a few pieces first</Text>
            <Text style={[type.meta, { color: colors.mutedForeground, textAlign: 'center' }]}>
              Recommendations are built from your own clothes. Photograph a handful and come back.
            </Text>
            <TouchableOpacity onPress={() => navigation.navigate('Main', { screen: 'wardrobe' })} style={[styles.solidBtn, { backgroundColor: colors.brass, marginTop: 8 }]}>
              <Text style={[styles.btnText, { color: colors.onBrass }]}>Open wardrobe</Text>
            </TouchableOpacity>
          </Card>
          {!!feed.data.shopping.length && <Shopping items={feed.data.shopping} />}
        </View>
      ) : feed.data ? (
        <>
          {/* Why these: the context the recommender used */}
          <View style={[styles.pad, { gap: 8 }]}>
            {ctx!.festivals.slice(0, 1).map((f) => (
              <View key={f.name} style={[styles.festival, { backgroundColor: colors.brassSubtle, borderColor: colors.brassGlow }]}>
                <Feather name="star" size={16} color={colors.brassText} />
                <View style={{ flex: 1 }}>
                  <Text style={[type.h3, { color: colors.text }]}>
                    {f.name} {f.daysAway === 0 ? 'is today' : f.daysAway === 1 ? 'is tomorrow' : `in ${f.daysAway} days`}
                  </Text>
                  <Text style={[type.small, { color: colors.mutedForeground, marginTop: 2 }]}>{f.note}</Text>
                </View>
              </View>
            ))}
            <Text style={[type.meta, { color: colors.mutedForeground }]}>
              Dressing you for {OCCASION_LABEL[ctx!.occasion] ?? ctx!.occasion} ({SOURCE_LABEL[ctx!.occasionSource]})
              {ctx!.plan ? ` · "${ctx!.plan}"` : ''}
            </Text>
          </View>

          {/* Looks */}
          <ScrollView
            horizontal
            snapToInterval={CARD_W + 12}
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.looks}
          >
            {feed.data.looks.filter((l) => !passed.includes(l.id)).map((look) => (
              <LookCard
                key={look.id}
                look={look}
                worn={worn === look.id}
                busy={wear.isPending}
                onWear={() => wearLook(look)}
                onPass={() => pass(look)}
                onMirror={() => navigation.navigate('ScreenRemote', { live: true })}
                onItem={(id) => navigation.navigate('ClothingCategory', { itemId: id })}
              />
            ))}
          </ScrollView>
          <Text style={[type.small, styles.pad, { color: colors.mutedForeground }]}>
            {feed.data.aiGenerated ? 'Ranked by your stylist from your profile, history, weather and the day.' : 'Ranked from your profile, history, weather and the day.'}
          </Text>

          <View style={styles.pad}>
            {!!feed.data.shopping.length && <Shopping items={feed.data.shopping} />}

            {/* What the recommender has learned */}
            <SectionHeader title="What ZORA has learned" style={{ marginTop: 28 }} />
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row' }}>
                {[
                  [String(feed.data.taste.likedLooks), 'Looks you liked'],
                  [String(feed.data.taste.passedLooks), 'Looks you passed'],
                  [String(feed.data.wardrobeSize), 'Pieces weighed'],
                ].map(([n, l], i) => (
                  <View key={l} style={[styles.stat, i > 0 && { borderLeftWidth: 1, borderLeftColor: colors.hairline }]}>
                    <Text style={[styles.statNum, { color: colors.text }]}>{n}</Text>
                    <Text style={[type.small, { color: colors.mutedForeground, textAlign: 'center' }]}>{l}</Text>
                  </View>
                ))}
              </View>
              {!!feed.data.taste.favouriteColors.length && (
                <Text style={[type.meta, { color: colors.text }]}>
                  You reach for <Text style={{ fontFamily: 'SchibstedGrotesk_600SemiBold' }}>{feed.data.taste.favouriteColors.join(', ')}</Text>
                  {feed.data.taste.avoidedColors.length ? ` and tend to pass on ${feed.data.taste.avoidedColors.join(', ')}.` : '.'}
                </Text>
              )}
              <Text style={[type.small, { color: colors.mutedForeground }]}>
                Say yes or no to looks and log what you wear — each answer sharpens the next picks.
              </Text>
              {!user?.profileCompleted && (
                <TouchableOpacity
                  onPress={() => navigation.navigate('ProfileSetup')}
                  style={[styles.ghostBtn, { borderColor: colors.hairline, backgroundColor: colors.background }]}
                  accessibilityRole="button"
                >
                  <Feather name="user-check" size={15} color={colors.text} />
                  <Text style={[styles.btnText, { color: colors.text }]}>Add personal details for better picks</Text>
                </TouchableOpacity>
              )}
            </Card>
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

function LookCard({
  look,
  worn,
  busy,
  onWear,
  onPass,
  onMirror,
  onItem,
}: {
  look: RecLook;
  worn: boolean;
  busy: boolean;
  onWear: () => void;
  onPass: () => void;
  onMirror: () => void;
  onItem: (id: string) => void;
}) {
  const colors = useColors();
  const pieces = look.items.slice(0, 4);
  return (
    <View style={[styles.lookCard, { width: CARD_W, backgroundColor: colors.card, borderColor: colors.hairline }]}>
      <View style={styles.collage}>
        {pieces.map((it) => (
          <TouchableOpacity key={it.id} style={[styles.cell, pieces.length === 3 && styles.cellThird]} onPress={() => onItem(it.id)} accessibilityLabel={it.name} activeOpacity={0.85}>
            <GarmentPhoto uri={it.image} color={it.color} label={it.colorName} style={styles.cellPhoto} iconSize={18} />
          </TouchableOpacity>
        ))}
        <View style={[styles.match, { backgroundColor: colors.glass, borderColor: colors.hairline }]}>
          <Text style={[styles.matchText, { color: colors.text }]}>{look.match}% match</Text>
        </View>
      </View>
      <View style={{ padding: 16, gap: 6 }}>
        <Text style={[styles.lookTitle, { color: colors.text }]} numberOfLines={2}>{look.headline}</Text>
        <Text style={[type.meta, { color: colors.mutedForeground }]} numberOfLines={2}>{look.subhead}</Text>
        <Text style={[type.small, { color: colors.mutedForeground }]} numberOfLines={2}>
          {look.items.map((i) => i.name).join(' · ')}
        </Text>
        <View style={{ gap: 6, marginTop: 6 }}>
          {look.reasons.slice(0, 3).map((r) => (
            <View key={r} style={styles.reason}>
              <Feather name="check" size={14} color={colors.success} style={{ marginTop: 2 }} />
              <Text style={[type.meta, { color: colors.text, flex: 1 }]}>{r[0].toUpperCase() + r.slice(1)}</Text>
            </View>
          ))}
        </View>
        {!!look.stylingNote && (
          <Text style={[type.small, { color: colors.brassText, marginTop: 4 }]}>{look.stylingNote}</Text>
        )}
        <View style={styles.row}>
          <TouchableOpacity
            onPress={onWear}
            disabled={busy || worn}
            style={[styles.solidBtn, { flex: 1, backgroundColor: colors.brass, opacity: busy && !worn ? 0.6 : 1 }]}
            accessibilityRole="button"
          >
            <Feather name="check" size={15} color={colors.onBrass} />
            <Text style={[styles.btnText, { color: colors.onBrass }]}>{worn ? "Today's look" : 'Wear this'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onMirror} style={[styles.ghostBtn, { borderColor: colors.hairline, backgroundColor: colors.background }]} accessibilityRole="button" accessibilityLabel="Try on the mirror">
            <Feather name="monitor" size={16} color={colors.text} />
          </TouchableOpacity>
          {!worn && (
            <TouchableOpacity onPress={onPass} style={[styles.ghostBtn, { borderColor: colors.hairline, backgroundColor: colors.background }]} accessibilityRole="button" accessibilityLabel="Not for me">
              <Feather name="thumbs-down" size={16} color={colors.text} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

function Shopping({ items }: { items: RecShoppingItem[] }) {
  const colors = useColors();
  return (
    <>
      <SectionHeader title="Complete your wardrobe" style={{ marginTop: 28 }} />
      <View style={{ gap: 12 }}>
        {items.map((s) => (
          <Card key={s.title} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[type.h3, { color: colors.text }]}>{s.title}</Text>
                <Text style={[type.small, { color: colors.mutedForeground, marginTop: 2 }]}>{s.category} · {s.priceHint}</Text>
              </View>
            </View>
            <Text style={[type.meta, { color: colors.text }]}>{s.reason}</Text>
            {!!s.pairsWithItems.length && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[type.small, { color: colors.mutedForeground }]}>Pairs with</Text>
                {s.pairsWithItems.slice(0, 3).map((it) => (
                  <GarmentPhoto key={it.id} uri={it.image} color={it.color} style={styles.pairThumb} iconSize={10} />
                ))}
              </View>
            )}
            <View style={styles.stores}>
              {s.links.map((l) => (
                <TouchableOpacity
                  key={l.store}
                  onPress={() => Linking.openURL(l.url).catch(() => {})}
                  style={[styles.store, { borderColor: colors.hairline, backgroundColor: colors.background }]}
                  accessibilityRole="link"
                  accessibilityLabel={`Search ${l.store} for ${s.title}`}
                >
                  <Text style={[styles.storeText, { color: colors.text }]}>{l.store}</Text>
                  <Feather name="external-link" size={12} color={colors.mutedForeground} />
                </TouchableOpacity>
              ))}
            </View>
          </Card>
        ))}
      </View>
      <Text style={[type.small, { color: colors.mutedForeground, marginTop: 8 }]}>Links open a search on each store; prices are typical ranges.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 20 },
  chips: { gap: 8, paddingHorizontal: 20, paddingBottom: 14 },
  chip: { height: 38, paddingHorizontal: 16, borderRadius: 19, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13 },
  center: { alignItems: 'center', paddingVertical: 60, paddingHorizontal: 30 },
  festival: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 14, borderRadius: 16, borderWidth: 1 },
  looks: { gap: 12, paddingHorizontal: 20, paddingVertical: 14 },
  lookCard: { borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  collage: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 8 },
  cell: { width: '48.8%', aspectRatio: 1 },
  cellThird: { width: '48.8%' },
  cellPhoto: { width: '100%', height: '100%', borderRadius: 14 },
  match: { position: 'absolute', top: 16, left: 16, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, height: 28, justifyContent: 'center' },
  matchText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 12 },
  lookTitle: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 22, lineHeight: 27, textTransform: 'capitalize' },
  reason: { flexDirection: 'row', gap: 8 },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  solidBtn: { height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18 },
  ghostBtn: { minHeight: 48, minWidth: 48, borderRadius: 24, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  btnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statNum: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 24 },
  pairThumb: { width: 30, height: 30, borderRadius: 8 },
  stores: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  store: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1 },
  storeText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
});
