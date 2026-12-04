/** The categories as a deck of cards, with each one's pieces in its drawer. */
import React from 'react';
import { StyleSheet, type Animated } from 'react-native';

import type { ApiWardrobeItem } from '@/api/types';
import { CardDeck } from '@/components/closet/CardDeck';
import GarmentPhoto from '@/components/GarmentPhoto';
import { categoryLabel, itemsIn } from '@/lib/categories';

interface Props {
  categories: string[];
  items: ApiWardrobeItem[];
  scrollY: Animated.Value;
  top: number;
  viewport: number;
  onShowAll: (category: string) => void;
  onOpenItem: (item: ApiWardrobeItem) => void;
}

export function CategoryDeck({ categories, items, onOpenItem, ...deck }: Props) {
  const photo = (item: ApiWardrobeItem, label?: string) => <GarmentPhoto uri={item.image} color={item.color} label={label} style={StyleSheet.absoluteFill} iconSize={13} />;
  return (
    <CardDeck
      {...deck}
      cards={categories.map((name) => {
        const inside = itemsIn(items, name);
        return {
          key: name,
          title: categoryLabel(name),
          detail: inside.length ? `${inside.length} ${inside.length === 1 ? 'piece' : 'pieces'}` : 'empty',
          fan: inside.slice(0, 3).map((item) => photo(item)),
          drawer: inside.map((item) => ({ key: item.id, caption: item.name, picture: photo(item, item.colorName), onPress: () => onOpenItem(item) })),
        };
      })}
    />
  );
}
