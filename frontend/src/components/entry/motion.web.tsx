/**
 * Web motion for the entry scene, in CSS: react-native-web's Animated does not
 * reliably write to the DOM here. Android uses motion.tsx.
 */
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { DoorFace, HandleButton, HandleGlow, Star, Wordmark } from './parts';
import { DOOR_ANGLE, SPARKLES, SPARKLE_MS, SPARKLE_PEAK, timing } from './theme';

/** CSS-only properties that React Native's style types don't know about. */
const css = (style: object) => style as ViewStyle;

export function ClosetDoors({ open, instant, onOpen }: { open: boolean; instant?: boolean; onOpen: () => void }) {
  const leaf = (side: 'left' | 'right') => {
    const angle = open ? (side === 'left' ? DOOR_ANGLE : -DOOR_ANGLE) : 0;
    return (
      <View
        pointerEvents="none"
        style={[
          styles.leaf,
          side === 'left' ? { left: 0 } : { right: 0 },
          css({
            transformOrigin: `${side} center`,
            transform: `perspective(1200px) rotateY(${angle}deg)`,
            transitionProperty: 'transform',
            transitionDuration: instant ? '0ms' : `${timing.doors}ms`,
            transitionTimingFunction: 'cubic-bezier(0.62, 0.02, 0.24, 1)',
          }),
        ]}
      >
        <DoorFace side={side} />
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.shadow,
            css({ opacity: open ? 0.42 : 0, transitionProperty: 'opacity', transitionDuration: instant ? '0ms' : `${timing.doors}ms` }),
          ]}
        />
      </View>
    );
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'none' : 'box-none'}>
      {leaf('left')}
      {leaf('right')}
      {!open && (
        <HandleButton onPress={onOpen}>
          <HandleGlow side="left" style={styles.breathe} />
          <HandleGlow side="right" style={styles.breathe} />
        </HandleButton>
      )}
    </View>
  );
}

/** Each glint's own path: out from behind the letters, fading as it goes. */
const glints = SPARKLES.map(
  (s) =>
    StyleSheet.create({
      path: css({
        animationKeyframes: {
          '0%': { opacity: 0, transform: `translate(${-s.x * 0.55}px, ${-s.y * 0.8}px) scale(0.4)` },
          '55%': { opacity: SPARKLE_PEAK },
          '100%': { opacity: 0, transform: 'translate(0px, 0px) scale(0.85)' },
        },
        animationDuration: `${SPARKLE_MS}ms`,
        animationDelay: `${timing.titleDelay + s.delay}ms`,
        animationFillMode: 'both',
        animationTimingFunction: 'ease-out',
      }),
    }).path,
);

/** ZORA rising out of the open closet, with a few faint glints behind it. */
export function ZoraReveal({ leaving }: { leaving: boolean }) {
  return (
    <View
      pointerEvents="none"
      style={[styles.centre, css({ opacity: leaving ? 0 : 1, transitionProperty: 'opacity', transitionDuration: '260ms' })]}
    >
      {/* Drawn first, so the letters sit in front of them. */}
      {SPARKLES.map((s, i) => (
        <View key={`${s.x}:${s.y}`} style={[styles.spark, { marginLeft: -s.size / 2, marginTop: -s.size / 2, transform: [{ translateX: s.x }, { translateY: s.y }] }]}>
          <View style={glints[i]}>
            <Star size={s.size} />
          </View>
        </View>
      ))}
      <View style={styles.rise}>
        <Wordmark size={54} />
      </View>
    </View>
  );
}

/** Eases its children up into place when they mount. */
export function Appear({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[style, styles.appear]}>{children}</View>;
}

const styles = StyleSheet.create({
  leaf: { position: 'absolute', top: 0, bottom: 0, width: '50%' },
  shadow: { backgroundColor: '#000' },
  centre: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  spark: { position: 'absolute', left: '50%', top: '50%' },
  breathe: css({
    animationKeyframes: { '0%, 100%': { opacity: 0.1 }, '50%': { opacity: 0.85 } },
    animationDuration: '2400ms',
    animationIterationCount: 'infinite',
    animationTimingFunction: 'ease-in-out',
  }),
  rise: css({
    animationKeyframes: {
      from: { opacity: 0, transform: 'translateY(30px) scale(0.86)', filter: 'blur(8px)' },
      to: { opacity: 1, transform: 'translateY(0px) scale(1)', filter: 'blur(0px)' },
    },
    animationDuration: `${timing.title}ms`,
    animationDelay: `${timing.titleDelay}ms`,
    animationFillMode: 'both',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  }),
  appear: css({
    animationKeyframes: {
      from: { opacity: 0, transform: 'translateY(26px) scale(0.96)' },
      to: { opacity: 1, transform: 'translateY(0px) scale(1)' },
    },
    animationDuration: `${timing.cardFade}ms`,
    animationFillMode: 'both',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  }),
});
