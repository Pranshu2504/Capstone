import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useFitFeedback } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { useColors } from '@/hooks/useColors';

const FEELS = [
  { value: 'tight', label: 'Too tight' },
  { value: 'good', label: 'Fits well' },
  { value: 'loose', label: 'Too loose' },
] as const;

/** How it really fits, after wearing it. Beats any estimate from then on. */
export function FitFeel({ item }: { item: ApiWardrobeItem }) {
  const colors = useColors();
  const save = useFitFeedback();
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.text, { color: colors.mutedForeground }]}>Worn it? How does it fit?</Text>
      <View style={styles.row}>
        {FEELS.map((f) => {
          const on = item.fitFeedback === f.value;
          return (
            <TouchableOpacity
              key={f.value}
              onPress={() => save.mutate({ itemId: item.id, feel: on ? null : f.value })}
              disabled={save.isPending}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.chip, { borderColor: on ? colors.brass : colors.hairline, backgroundColor: on ? colors.brass : colors.card }]}
            >
              <Text style={[styles.chipText, { color: on ? colors.onBrass : colors.text }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {save.data?.learned && <Text style={[styles.text, { color: colors.success }]}>{save.data.learned}</Text>}
      {save.error && <Text style={[styles.text, { color: colors.danger }]}>{save.error.message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 12 },
  text: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12 },
});
