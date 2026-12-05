import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { usePhotoBackground } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { useColors } from '@/hooks/useColors';

/** Leave only the garment (no background, nobody wearing it), or go back to the photo as it was. */
export function BackgroundToggle({ item, onChange }: { item: ApiWardrobeItem; onChange?: (item: ApiWardrobeItem) => void }) {
  const colors = useColors();
  const toggle = usePhotoBackground();
  if (!item.image) return null;
  return (
    <View style={styles.box}>
      <TouchableOpacity
        onPress={() => toggle.mutate({ id: item.id, clean: !item.cleaned }, { onSuccess: onChange })}
        disabled={toggle.isPending}
        accessibilityRole="button"
        style={[styles.button, { borderColor: colors.hairline, backgroundColor: colors.card, opacity: toggle.isPending ? 0.5 : 1 }]}
      >
        <Feather name={item.cleaned ? 'rotate-ccw' : 'scissors'} size={14} color={colors.text} />
        <Text style={[styles.text, { color: colors.text }]}>{toggle.isPending ? (item.cleaned ? 'Working…' : 'Removing… about 20 seconds') : item.cleaned ? 'Show original photo' : 'Remove background'}</Text>
      </TouchableOpacity>
      {toggle.error ? <Text style={[styles.note, { color: colors.mutedForeground }]}>{toggle.error.message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: 6 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1 },
  text: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  note: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, textAlign: 'center' },
});
