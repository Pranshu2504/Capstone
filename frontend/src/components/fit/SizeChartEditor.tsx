import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { useSizeChart } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { useColors } from '@/hooks/useColors';
import { pickImage } from '@/utils/pickImage';

/** Add the brand's own size chart, for a comparison with its real numbers. */
export function SizeChartEditor({ item }: { item: ApiWardrobeItem }) {
  const colors = useColors();
  const save = useSizeChart();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const chart = item.sizeChart;
  const link = [styles.link, { color: colors.brassText }];

  if (!open) {
    return (
      <View style={styles.row}>
        <TouchableOpacity onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button">
          <Text style={link}>{chart ? 'Replace size chart' : "Add the brand's size chart"}</Text>
        </TouchableOpacity>
        {chart ? (
          <TouchableOpacity onPress={() => save.mutate({ itemId: item.id, remove: true })} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.link, { color: colors.mutedForeground }]}>Remove ({chart.rows.map((r) => r.size).join(', ')})</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  const close = () => {
    setOpen(false);
    setText('');
    save.reset();
  };
  const fromScreenshot = async () => {
    const image = await pickImage('gallery');
    if (image) save.mutate({ itemId: item.id, image }, { onSuccess: close });
  };
  return (
    <View style={{ gap: 8 }}>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        placeholder={'Paste the chart, with its header:\nSize  Chest  Waist\nM     40     34\nL     42     36'}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.card }]}
        accessibilityLabel="Size chart text"
      />
      <View style={styles.row}>
        <TouchableOpacity
          onPress={() => save.mutate({ itemId: item.id, text }, { onSuccess: close })}
          disabled={!text.trim() || save.isPending}
          accessibilityRole="button"
          style={[styles.button, { backgroundColor: colors.brass, borderColor: colors.brass, opacity: !text.trim() || save.isPending ? 0.5 : 1 }]}
        >
          <Text style={[styles.link, { color: colors.onBrass }]}>{save.isPending ? 'Reading…' : 'Use this chart'}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={fromScreenshot} disabled={save.isPending} accessibilityRole="button" style={[styles.button, { borderColor: colors.hairline }]}>
          <Text style={[styles.link, { color: colors.text }]}>From a screenshot</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={close} hitSlop={8}>
          <Text style={[styles.link, { color: colors.mutedForeground }]}>Cancel</Text>
        </TouchableOpacity>
      </View>
      {save.error ? <Text style={[styles.link, { color: colors.danger }]}>{save.error.message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  link: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  input: { minHeight: 110, borderRadius: 14, borderWidth: 1, padding: 12, textAlignVertical: 'top', fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13 },
  button: { height: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, justifyContent: 'center' },
});
