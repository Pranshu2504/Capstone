/** Search, with "Search by …" and the last word turning over while the box is empty. */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { useColors } from '@/hooks/useColors';
import { SEARCH_HINTS } from '@/lib/categories';

const EVERY_MS = 1900;

function TurningWord() {
  const c = useColors();
  const [index, setIndex] = useState(0);
  const t = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    // 1 is at rest; 0 is below the line, 2 is above it.
    const move = (toValue: number) => Animated.timing(t, { toValue, duration: 240, useNativeDriver: Platform.OS !== 'web' });
    const timer = setInterval(() => {
      move(2).start(() => {
        setIndex((i) => (i + 1) % SEARCH_HINTS.length);
        t.setValue(0);
        move(1).start();
      });
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [t]);

  return (
    <Animated.Text
      style={[
        styles.hint,
        styles.word,
        { color: c.brassText, opacity: t.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }), transform: [{ translateY: t.interpolate({ inputRange: [0, 1, 2], outputRange: [14, 0, -14] }) }] },
      ]}
    >
      {SEARCH_HINTS[index]}
    </Animated.Text>
  );
}

export function SearchBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const c = useColors();
  return (
    <View style={[styles.box, { backgroundColor: c.card, borderColor: c.hairline }]}>
      <Feather name="search" size={18} color={c.mutedForeground} />
      <View style={styles.field}>
        {!value && (
          <View style={styles.overlay} pointerEvents="none">
            <Text style={[styles.hint, { color: c.mutedForeground }]}>Search by </Text>
            <TurningWord />
          </View>
        )}
        <TextInput
          value={value}
          onChangeText={onChange}
          style={[styles.input, { color: c.text }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          accessibilityLabel="Search your closet"
        />
      </View>
      {!!value && (
        <TouchableOpacity onPress={() => onChange('')} accessibilityLabel="Clear search">
          <Feather name="x" size={16} color={c.mutedForeground} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16 },
  field: { flex: 1, height: 48, justifyContent: 'center' },
  overlay: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', overflow: 'hidden', height: 48 },
  hint: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 15 },
  word: { fontFamily: 'SchibstedGrotesk_600SemiBold' },
  input: { height: 48, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 15, padding: 0 },
});
