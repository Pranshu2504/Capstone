/** Android motion for the entry scene. The web build uses motion.web.tsx. */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { DoorFace, HandleButton, HandleGlow, Star, Wordmark } from './parts';
import { DOOR_ANGLE, SPARKLES, SPARKLE_MS, SPARKLE_PEAK, timing } from './theme';

/** A value that runs 0 → 1 once, after `delay`. */
function useRun(duration: number, delay = 0, easing = Easing.out(Easing.cubic)) {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const run = Animated.timing(value, { toValue: 1, duration, delay, easing, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, []);
  return value;
}

export function ClosetDoors({ open, instant, onOpen }: { open: boolean; instant?: boolean; onOpen: () => void }) {
  const swing = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0.1)).current;

  useEffect(() => {
    Animated.timing(swing, {
      toValue: open ? 1 : 0,
      duration: instant ? 0 : timing.doors,
      easing: Easing.bezier(0.62, 0.02, 0.24, 1),
      useNativeDriver: true,
    }).start();
  }, [open, instant, swing]);

  useEffect(() => {
    const step = (toValue: number) => Animated.timing(breathe, { toValue, duration: 1200, useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(0.85), step(0.1)]));
    loop.start();
    return () => loop.stop();
  }, [breathe]);

  const leaf = (side: 'left' | 'right') => (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.leaf,
        side === 'left' ? { left: 0 } : { right: 0 },
        {
          transformOrigin: `${side} center`,
          transform: [
            { perspective: 1200 },
            { rotateY: swing.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${side === 'left' ? DOOR_ANGLE : -DOOR_ANGLE}deg`] }) },
          ],
        },
      ]}
    >
      <DoorFace side={side} />
      <Animated.View style={[StyleSheet.absoluteFill, styles.shadow, { opacity: swing.interpolate({ inputRange: [0, 1], outputRange: [0, 0.42] }) }]} />
    </Animated.View>
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'none' : 'box-none'}>
      {leaf('left')}
      {leaf('right')}
      {!open && (
        <HandleButton onPress={onOpen}>
          {(['left', 'right'] as const).map((side) => (
            <Animated.View key={side} pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: breathe }]}>
              <HandleGlow side={side} />
            </Animated.View>
          ))}
        </HandleButton>
      )}
    </View>
  );
}

function Sparkle({ x, y, size, delay }: (typeof SPARKLES)[number]) {
  const t = useRun(SPARKLE_MS, timing.titleDelay + delay);
  return (
    <Animated.View
      style={[
        styles.spark,
        {
          marginLeft: -size / 2,
          marginTop: -size / 2,
          opacity: t.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, SPARKLE_PEAK, 0] }),
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [x * 0.45, x] }) },
            { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [y * 0.2, y] }) },
            { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.85] }) },
          ],
        },
      ]}
    >
      <Star size={size} />
    </Animated.View>
  );
}

/** ZORA rising out of the open closet, with a burst of sparkles. */
export function ZoraReveal({ leaving }: { leaving: boolean }) {
  const rise = useRun(timing.title, timing.titleDelay);
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (leaving) Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }).start();
  }, [leaving, fade]);

  return (
    <Animated.View pointerEvents="none" style={[styles.centre, { opacity: fade }]}>
      {/* Drawn first, so the letters sit in front of them. */}
      {SPARKLES.map((s) => (
        <Sparkle key={`${s.x}:${s.y}`} {...s} />
      ))}
      <Animated.View
        style={{
          opacity: rise,
          transform: [
            { translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) },
            { scale: rise.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) },
          ],
        }}
      >
        <Wordmark size={54} />
      </Animated.View>
    </Animated.View>
  );
}

/** Eases its children up into place when they mount. */
export function Appear({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useRun(timing.cardFade);
  return (
    <Animated.View
      style={[
        style,
        { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  leaf: { position: 'absolute', top: 0, bottom: 0, width: '50%' },
  shadow: { backgroundColor: '#000' },
  centre: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  spark: { position: 'absolute', left: '50%', top: '50%' },
});
