/** Three boxes: the piece worn least, the person's top picks, and the one worn most. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import type { ApiWardrobeItem } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { useColors } from '@/hooks/useColors';

function Box({ title, detail, label, items, empty, onPress }: { title: string; detail: string; label: string; items: ApiWardrobeItem[]; empty: string; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${label}`}
      style={({ pressed }) => [styles.box, { backgroundColor: c.card, borderColor: c.hairline, opacity: pressed ? 0.8 : 1 }]}
    >
      <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>{title}</Text>
      <View style={styles.photos}>
        {items.length ? (
          items.slice(0, 3).map((item, i) => (
            <GarmentPhoto key={item.id} uri={item.image} color={item.color} iconSize={13} style={[styles.photo, { borderColor: c.card }, i > 0 && styles.fanned]} />
          ))
        ) : (
          <View style={[styles.photo, styles.none, { borderColor: c.hairline }]}>
            <Feather name={empty} size={16} color={c.mutedForeground} />
          </View>
        )}
      </View>
      <Text style={[styles.detail, { color: c.mutedForeground }]} numberOfLines={1}>{detail}</Text>
    </Pressable>
  );
}

export function Highlights({ items, favourites, onOpen, onFavourites }: { items: ApiWardrobeItem[]; favourites: ApiWardrobeItem[]; onOpen: (item: ApiWardrobeItem) => void; onFavourites: () => void }) {
  const byWear = [...items].sort((a, b) => a.timesWorn - b.timesWorn);
  const least = byWear[0];
  const most = byWear.length && byWear[byWear.length - 1].timesWorn > 0 ? byWear[byWear.length - 1] : undefined;
  const worn = (n: number) => (n === 0 ? 'never worn' : `worn ${n}×`);
  return (
    <View style={styles.row}>
      <Box title="Least worn" label={least?.name ?? 'nothing yet'} detail={least ? worn(least.timesWorn) : 'nothing yet'} items={least ? [least] : []} empty="clock" onPress={least ? () => onOpen(least) : undefined} />
      <Box title="Top picks" label={`${favourites.length} favourites`} detail={favourites.length ? `${favourites.length} favourite${favourites.length === 1 ? '' : 's'}` : 'swipe up to add'} items={[...favourites].reverse()} empty="heart" onPress={onFavourites} />
      <Box title="Most worn" label={most?.name ?? 'nothing yet'} detail={most ? worn(most.timesWorn) : 'nothing yet'} items={most ? [most] : []} empty="repeat" onPress={most ? () => onOpen(most) : undefined} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  box: { flex: 1, borderRadius: 16, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 8, alignItems: 'center', gap: 8 },
  title: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  photos: { flexDirection: 'row', justifyContent: 'center' },
  photo: { width: 46, height: 56, borderRadius: 10, borderWidth: 1.5 },
  fanned: { marginLeft: -28 },
  none: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed' },
  detail: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 11 },
});
