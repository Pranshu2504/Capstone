import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useUpdateWardrobeItem } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { useColors } from '@/hooks/useColors';

const OPTIONS = [
  { value: 'available', label: 'In my closet' },
  { value: 'laundry', label: 'In laundry' },
  { value: 'away', label: 'Not here' },
] as const;

/** Whether a piece can be worn right now. Unavailable ones aren't suggested. */
export function StatusPicker({ item }: { item: ApiWardrobeItem }) {
  const colors = useColors();
  const update = useUpdateWardrobeItem();
  const current = item.status ?? 'available';
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        {OPTIONS.map((o) => (
          <TouchableOpacity
            key={o.value}
            onPress={() => update.mutate({ id: item.id, status: o.value })}
            disabled={update.isPending}
            accessibilityRole="button"
            accessibilityState={{ selected: current === o.value }}
            style={[styles.chip, { borderColor: current === o.value ? colors.brass : colors.hairline, backgroundColor: current === o.value ? colors.brass : colors.card }]}
          >
            <Text style={[styles.text, { color: current === o.value ? colors.onBrass : colors.text }]}>{o.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {current !== 'available' && <Text style={[styles.note, { color: colors.mutedForeground }]}>ZORA won't suggest it until it's back.</Text>}
      {update.error && <Text style={[styles.note, { color: colors.danger }]}>{update.error.message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  chip: { height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, justifyContent: 'center' },
  text: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 12 },
  note: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, textAlign: 'center' },
});
