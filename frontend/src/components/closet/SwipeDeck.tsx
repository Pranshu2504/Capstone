/**
 * An untidy pile of cards to go through: swipe right for the next, left for the
 * previous, up to favourite, down to dislike. The directions are explained until
 * the first swipe, and not again.
 */
import React, { useRef, useState } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useColors } from '@/hooks/useColors';
import type { useClosetMemory } from '@/lib/closetStore';

const CARD_W = 224;
const CARD_H = 286;
const FAR = 460;
const ENOUGH = 70;
const native = Platform.OS !== 'web';

/** Anything with a name can go in the pile: a piece or an outfit. */
type Card = { id: string; name: string };
type Memory = ReturnType<typeof useClosetMemory>;

type Direction = 'next' | 'previous' | 'favourite' | 'dislike';

/** How askew the nth card lies: fixed per card, so the pile doesn't reshuffle itself. */
const LIE = [
  { rotate: '-7deg', x: -16, y: 6 },
  { rotate: '5deg', x: 18, y: -2 },
  { rotate: '-2deg', x: 8, y: 12 },
  { rotate: '9deg', x: -8, y: -6 },
  { rotate: '-5deg', x: 14, y: 9 },
];

function directionOf(dx: number, dy: number): Direction | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < ENOUGH) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'next' : 'previous';
  return dy < 0 ? 'favourite' : 'dislike';
}

function Face<T extends Card>({ item, memory, picture }: { item: T; memory: Memory; picture: (item: T) => React.ReactNode }) {
  const c = useColors();
  const loved = memory.favourites.includes(item.id);
  const passed = memory.passed.includes(item.id);
  return (
    <View style={[styles.face, { backgroundColor: c.isDark ? '#1D1510' : '#FFFFFF', borderColor: loved ? c.brass : c.isDark ? 'rgba(217,184,115,0.35)' : c.hairline }]}>
      {picture(item)}
      <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>{item.name}</Text>
      {(loved || passed) && (
        <View style={[styles.mark, { backgroundColor: loved ? c.brass : '#2B2B2B' }]}>
          <Feather name={loved ? 'heart' : 'thumbs-down'} size={14} color={loved ? c.onBrass : '#FFFFFF'} />
        </View>
      )}
    </View>
  );
}

export function SwipeDeck<T extends Card>({
  items,
  memory,
  onDragging,
  picture,
  onChoice,
}: {
  items: T[];
  memory: Memory;
  /** Lets the page stop scrolling while a card is held. */
  onDragging: (held: boolean) => void;
  picture: (item: T) => React.ReactNode;
  /** Told when a card is favourited (true) or disliked (false). */
  onChoice?: (item: T, liked: boolean) => void;
}) {
  const c = useColors();
  const [index, setIndex] = useState(0);
  const [said, setSaid] = useState('');
  const drag = useRef(new Animated.ValueXY()).current;
  const busy = useRef(false);
  const count = items.length;
  const at = (offset: number) => items[(((index + offset) % count) + count) % count];

  const act = (direction: Direction) => {
    const item = at(0);
    busy.current = true;
    ReactNativeHapticFeedback.trigger(direction === 'favourite' ? 'notificationSuccess' : 'impactLight');
    const away = { next: { x: FAR, y: 0 }, previous: { x: -FAR, y: 0 }, favourite: { x: 0, y: -FAR }, dislike: { x: 0, y: FAR } }[direction];
    Animated.timing(drag, { toValue: away, duration: 220, useNativeDriver: false }).start(() => {
      if (direction === 'favourite') memory.favourite(item.id);
      if (direction === 'dislike') memory.pass(item.id);
      if (direction === 'favourite' || direction === 'dislike') onChoice?.(item, direction === 'favourite');
      setSaid({ next: '', previous: '', favourite: `Added ${item.name} to favourites`, dislike: `Disliked ${item.name}` }[direction]);
      setIndex((i) => (i + (direction === 'previous' ? -1 : 1) + count) % count);
      if (direction === 'previous') {
        // The card before comes back in from the side it left by.
        drag.setValue({ x: -FAR, y: 0 });
        Animated.timing(drag, { toValue: { x: 0, y: 0 }, duration: 220, useNativeDriver: false }).start(() => (busy.current = false));
      } else {
        drag.setValue({ x: 0, y: 0 });
        busy.current = false;
      }
    });
  };

  // The responder is made once, so it reaches the current card through refs.
  const latest = useRef({ act, memory, onDragging });
  latest.current = { act, memory, onDragging };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !busy.current,
      onMoveShouldSetPanResponder: () => !busy.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.current.onDragging(true),
      onPanResponderMove: (_, g) => drag.setValue({ x: g.dx, y: g.dy }),
      onPanResponderRelease: (_, g) => {
        latest.current.onDragging(false);
        const direction = directionOf(g.dx, g.dy);
        if (!direction) {
          Animated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start();
          return;
        }
        if (!latest.current.memory.swipeHelpSeen) latest.current.memory.dismissSwipeHelp();
        latest.current.act(direction);
      },
      onPanResponderTerminate: () => {
        latest.current.onDragging(false);
        Animated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start();
      },
    }),
  ).current;

  if (!count) return null;
  const behind = Math.min(count - 1, 3);

  return (
    <View style={styles.wrap}>
      <View style={styles.pile}>
        {Array.from({ length: behind }, (_, n) => behind - n).map((offset) => {
          const lie = LIE[(index + offset) % count % LIE.length];
          return (
            <View key={at(offset).id} pointerEvents="none" style={[styles.card, { transform: [{ translateX: lie.x }, { translateY: lie.y }, { rotate: lie.rotate }] }]}>
              <Face item={at(offset)} memory={memory} picture={picture} />
            </View>
          );
        })}
        <Animated.View
          {...pan.panHandlers}
          accessible
          accessibilityLabel={`${at(0).name}. Swipe right for next, left for previous, up to favourite, down to dislike.`}
          accessibilityActions={[{ name: 'next' }, { name: 'previous' }, { name: 'favourite' }, { name: 'dislike' }]}
          onAccessibilityAction={(e) => act(e.nativeEvent.actionName as Direction)}
          style={[
            styles.card,
            { transform: [{ translateX: drag.x }, { translateY: drag.y }, { rotate: drag.x.interpolate({ inputRange: [-FAR, FAR], outputRange: ['-22deg', '22deg'] }) }] },
            // Stops the browser scrolling the page or selecting text under the finger.
            native ? null : ({ touchAction: 'none', userSelect: 'none', cursor: 'grab' } as unknown as ViewStyle),
          ]}
        >
          <Face item={at(0)} memory={memory} picture={picture} />
        </Animated.View>

        {memory.ready && !memory.swipeHelpSeen && (
          <View pointerEvents="none" style={styles.help}>
            <Hint icon="arrow-up" text="Up: favourite" />
            <View style={styles.helpMiddle}>
              <Hint icon="arrow-left" text="Left: previous" />
              <Hint icon="arrow-right" text="Right: next" />
            </View>
            <Hint icon="arrow-down" text="Down: dislike" />
          </View>
        )}
      </View>
      <Text style={[styles.said, { color: c.brassText }]} accessibilityLiveRegion="polite" numberOfLines={1}>{said}</Text>
    </View>
  );
}

function Hint({ icon, text }: { icon: string; text: string }) {
  return (
    <View style={styles.hint}>
      <Feather name={icon} size={14} color="#F3DDA4" />
      <Text style={styles.hintText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10 },
  pile: { width: '100%', height: CARD_H + 56, alignItems: 'center', justifyContent: 'center' },
  card: { position: 'absolute', width: CARD_W, height: CARD_H },
  face: { flex: 1, borderRadius: 20, borderWidth: 1.5, padding: 9, gap: 8, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  name: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14, textAlign: 'center', textTransform: 'capitalize' },
  mark: { position: 'absolute', top: 15, right: 15, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  help: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  helpMiddle: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(11,8,7,0.9)', borderWidth: 1, borderColor: '#E0B44C', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  hintText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 12, color: '#F5EEE1' },
  said: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13, minHeight: 18 },
});
