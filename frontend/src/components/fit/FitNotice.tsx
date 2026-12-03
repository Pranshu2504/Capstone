import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { useFit } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { useColors } from '@/hooks/useColors';
import { FitBadge } from './FitBadge';
import { SizeEditor } from './SizeEditor';

/** Fit advice for one saved piece, with the size editable in place. */
export function FitNotice({ item }: { item: ApiWardrobeItem }) {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const fit = useFit(item);
  const [editing, setEditing] = useState(false);
  const f = fit.data;
  if (!f) return fit.isError ? <Text style={[styles.link, { color: colors.mutedForeground }]}>Couldn't check the fit just now.</Text> : null;
  const area = f.area;
  const open = area && (editing || f.status === 'need_size' || f.status === 'unreadable');
  return (
    <FitBadge fit={f}>
      {open ? <SizeEditor item={item} area={area} onSaved={() => setEditing(false)} /> : null}
      {!open && area ? (
        <TouchableOpacity onPress={() => setEditing(true)} hitSlop={8}>
          <Text style={[styles.link, { color: colors.brassText }]}>Change size or brand</Text>
        </TouchableOpacity>
      ) : null}
      {f.status === 'need_profile' || (f.status === 'warning' && f.confidence === 'low') ? (
        <TouchableOpacity onPress={() => navigation.navigate('ProfileSetup')} hitSlop={8}>
          <Text style={[styles.link, { color: colors.brassText }]}>Update my sizes</Text>
        </TouchableOpacity>
      ) : null}
    </FitBadge>
  );
}

const styles = StyleSheet.create({ link: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13, paddingTop: 2 } });
