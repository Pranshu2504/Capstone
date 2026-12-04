/** Slides the assistant up out of the bottom edge, and back down. Android: Unroll.tsx. */
import React, { useEffect, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

const MS = 380;

export function Unroll({ open, style, children }: { open: boolean; style?: StyleProp<ViewStyle>; children: () => React.ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [up, setUp] = useState(false);
  const last = useRef<React.ReactNode>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // Two frames, so the browser has painted the closed position first.
      let second = 0;
      const first = requestAnimationFrame(() => (second = requestAnimationFrame(() => setUp(true))));
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    setUp(false);
    const t = setTimeout(() => setMounted(false), MS);
    return () => clearTimeout(t);
  }, [open]);

  if (!open && !mounted) return null;
  // While rolling away, keep showing what was there.
  if (open) last.current = children();
  return (
    <View
      style={[
        style,
        {
          transform: up && open ? 'translateY(0%)' : 'translateY(100%)',
          transitionProperty: 'transform',
          transitionDuration: `${MS}ms`,
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.32, 1)',
        } as unknown as ViewStyle,
      ]}
    >
      {last.current}
    </View>
  );
}
