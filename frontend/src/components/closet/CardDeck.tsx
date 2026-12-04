/**
 * Cards in a deck, each protruding from under the next and flipping up into
 * place as it is scrolled to. Tapping one pulls open its drawer, which ends in
 * "Show all". Used for the Closet's categories and for its outfit sortings.
 */
import React, { useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useColors } from '@/hooks/useColors';

const CARD = 138;
const TUCK = 40;
/** How much of each card shows above the one in front. */
const STEP = CARD - TUCK;

/** The drawer's lacquer and brass. */
const DRAWER = { wood: '#0B0807', gold: '#E0B44C', line: 'rgba(224,180,76,0.45)', ink: '#F5EEE1' };

const SHADES = ['#2A1E15', '#1F1712', '#33251A', '#241B14'];
const LIGHT_SHADES = ['#FFFCF6', '#F1E8D8', '#FBF5EA', '#EBE0CC'];

export interface DeckEntry {
  key: string;
  caption: string;
  picture: React.ReactNode;
  onPress: () => void;
}

export interface DeckCard {
  key: string;
  title: string;
  detail: string;
  /** Up to three little pictures fanned on the card's face. */
  fan: React.ReactNode[];
  drawer: DeckEntry[];
}

interface Props {
  cards: DeckCard[];
  /** The page's scroll position, and where the deck sits within the page. */
  scrollY: Animated.Value;
  top: number;
  viewport: number;
  onShowAll: (key: string) => void;
}

export function CardDeck({ cards, scrollY, top, viewport, onShowAll }: Props) {
  const c = useColors();
  const [open, setOpen] = useState<string | null>(null);

  return (
    <View>
      {cards.map((card, i) => {
        const isOpen = open === card.key;
        const behindDrawer = i > 0 && open === cards[i - 1].key;
        // Cards still below the fold lie tipped back; scrolling flips them upright.
        const enters = top + i * STEP - viewport;
        const flip = viewport
          ? {
              transform: [
                { perspective: 900 },
                { rotateX: scrollY.interpolate({ inputRange: [enters, enters + 190], outputRange: ['-52deg', '0deg'], extrapolate: 'clamp' }) },
                { scale: scrollY.interpolate({ inputRange: [enters, enters + 190], outputRange: [0.9, 1], extrapolate: 'clamp' }) },
              ],
            }
          : null;
        return (
          <React.Fragment key={card.key}>
            <Animated.View style={[{ marginTop: i === 0 ? 0 : behindDrawer ? 14 : -TUCK }, flip]}>
              <Pressable
                onPress={() => {
                  ReactNativeHapticFeedback.trigger('selection');
                  setOpen(isOpen ? null : card.key);
                }}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                accessibilityLabel={`${card.title}, ${card.detail}`}
                style={[styles.card, { backgroundColor: (c.isDark ? SHADES : LIGHT_SHADES)[i % 4], borderColor: isOpen ? DRAWER.gold : c.isDark ? 'rgba(217,184,115,0.28)' : c.hairline }]}
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>{card.title}</Text>
                  <Text style={[styles.detail, { color: c.mutedForeground }]} numberOfLines={1}>{card.detail}</Text>
                </View>
                <View style={styles.fan}>
                  {card.fan.slice(0, 3).map((picture, n) => (
                    <View key={n} style={[styles.leaf, { borderColor: c.isDark ? '#0F0B09' : '#FFFCF6', marginLeft: n ? -24 : 0, transform: [{ rotate: `${(n - 1) * 7}deg` }] }]}>
                      {picture}
                    </View>
                  ))}
                </View>
                <Feather name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={c.brassText} />
              </Pressable>
            </Animated.View>

            {isOpen && (
              <View style={styles.drawer}>
                <View style={styles.knob} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
                  {card.drawer.map((entry) => (
                    <Pressable key={entry.key} onPress={entry.onPress} style={styles.slot} accessibilityRole="button" accessibilityLabel={entry.caption}>
                      <View style={styles.slotPicture}>{entry.picture}</View>
                      <Text style={styles.caption} numberOfLines={1}>{entry.caption}</Text>
                    </Pressable>
                  ))}
                  {!card.drawer.length && <Text style={styles.nothing}>This drawer is empty.</Text>}
                  <Pressable onPress={() => onShowAll(card.key)} style={styles.all} accessibilityRole="button" accessibilityLabel={`Show all ${card.title}`}>
                    <View style={styles.arrow}>
                      <Feather name="arrow-right" size={18} color="#1B1208" />
                    </View>
                    <Text style={styles.allText}>Show all</Text>
                  </Pressable>
                </ScrollView>
              </View>
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { height: CARD, borderRadius: 22, borderWidth: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 16, paddingTop: 16, shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: -6 }, elevation: 6 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 18, letterSpacing: -0.4 },
  detail: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12 },
  fan: { flexDirection: 'row', marginRight: 2 },
  leaf: { width: 50, height: 64, borderRadius: 10, borderWidth: 2, overflow: 'hidden' },
  drawer: { marginTop: -12, marginHorizontal: 8, backgroundColor: DRAWER.wood, borderWidth: 2, borderColor: DRAWER.gold, borderRadius: 16, paddingTop: 8, paddingBottom: 10, zIndex: 2 },
  knob: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: DRAWER.gold, marginBottom: 8 },
  rail: { paddingHorizontal: 10, gap: 10, alignItems: 'center' },
  slot: { width: 82, gap: 5 },
  slotPicture: { width: 82, height: 100, borderRadius: 10, borderWidth: 1, borderColor: DRAWER.line, overflow: 'hidden' },
  caption: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 11, color: DRAWER.ink, textTransform: 'capitalize', textAlign: 'center' },
  nothing: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, color: DRAWER.ink, paddingHorizontal: 6 },
  all: { width: 70, height: 100, alignItems: 'center', justifyContent: 'center', gap: 8 },
  arrow: { width: 40, height: 40, borderRadius: 20, backgroundColor: DRAWER.gold, alignItems: 'center', justifyContent: 'center' },
  allText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 12, color: DRAWER.gold },
});
