/** Slides the assistant up out of the bottom edge, and back down. Web: Unroll.web.tsx. */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

export function Unroll({ open, style, children }: { open: boolean; style?: StyleProp<ViewStyle>; children: () => React.ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [height, setHeight] = useState(600);
  const t = useRef(new Animated.Value(0)).current;
  const last = useRef<React.ReactNode>(null);

  useEffect(() => {
    if (open) setMounted(true);
    const run = Animated.timing(t, { toValue: open ? 1 : 0, duration: 380, easing: Easing.bezier(0.22, 1, 0.32, 1), useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
    return () => run.stop();
  }, [open, t]);

  if (!open && !mounted) return null;
  if (open) last.current = children();
  return (
    <Animated.View
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      style={[style, { transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] }]}
    >
      {last.current}
    </Animated.View>
  );
}
