import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import type { Fit } from '@/api/types';
import { useColors } from '@/hooks/useColors';

const ICON: Record<Fit['status'], string> = {
  fits: 'check-circle',
  warning: 'alert-triangle',
  not_needed: 'info',
  need_size: 'help-circle',
  need_profile: 'user',
  unreadable: 'help-circle',
};

/** One fit answer. Warnings stand out; nothing here blocks anything. */
export function FitBadge({ fit, name, children }: { fit: Fit; name?: string; children?: React.ReactNode }) {
  const colors = useColors();
  const warn = fit.status === 'warning';
  const ink = warn ? colors.marigoldInk : colors.text;
  return (
    <View
      style={[styles.box, { backgroundColor: warn ? colors.marigoldSoft : colors.card, borderColor: warn ? colors.marigold : colors.hairline }]}
      accessibilityRole={warn ? 'alert' : undefined}
    >
      <Feather name={ICON[fit.status]} size={18} color={warn ? colors.marigoldInk : fit.status === 'fits' ? colors.success : colors.mutedForeground} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[styles.title, { color: ink }]}>{name ? `${name}: ${fit.title}` : fit.title}</Text>
        <Text style={[styles.text, { color: warn ? colors.marigoldInk : colors.mutedForeground }]}>{fit.message}</Text>
        {warn && fit.confidence === 'low' && <Text style={[styles.text, { color: colors.marigoldInk }]}>This is a rough guess.</Text>}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 16, padding: 12 },
  title: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
  text: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, lineHeight: 17 },
});
