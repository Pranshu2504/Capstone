import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_BASE_URL } from '@/config/api';
import { waitForApi } from '@/api/resilientFetch';
import { useColors } from '@/hooks/useColors';

/**
 * Wakes the API without holding the app back.
 *
 * The backend runs on a free instance that suspends after ~15 minutes idle and
 * can take a minute to wake. The app opens straight away; a health ping starts
 * the wake-up, requests retry on their own (see resilientFetch), and a small
 * notice explains the wait only when there is one.
 */
export function ApiBootGate({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [notice, setNotice] = useState<'none' | 'waking' | 'down'>('none');

  useEffect(() => {
    let cancelled = false;
    let hide: ReturnType<typeof setTimeout> | undefined;

    // A warm API answers well within this; don't flash a notice for it.
    const reveal = setTimeout(() => {
      if (!cancelled) setNotice('waking');
    }, 2500);

    waitForApi(API_BASE_URL, 120_000).then((up) => {
      if (cancelled) return;
      clearTimeout(reveal);
      setNotice(up ? 'none' : 'down');
      if (!up) hide = setTimeout(() => setNotice('none'), 8000);
    });

    return () => {
      cancelled = true;
      clearTimeout(reveal);
      clearTimeout(hide);
    };
  }, []);

  return (
    <View style={styles.root}>
      {children}
      {notice !== 'none' && (
        <View style={[styles.wrap, { top: insets.top + 10 }]} pointerEvents="none">
          <View style={[styles.notice, { backgroundColor: colors.card, borderColor: colors.hairline }]} accessibilityLiveRegion="polite">
            {notice === 'waking' && <ActivityIndicator size="small" color={colors.brass} />}
            <Text style={[styles.text, { color: colors.text }]}>
              {notice === 'waking' ? 'Waking the server, this can take a minute…' : "Can't reach the server. Check your connection."}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 50 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  text: { flexShrink: 1, fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13 },
});
