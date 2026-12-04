/** The Closet's categories and its search. */
import type { ApiWardrobeItem } from '@/api/types';
import { GARMENT_CATEGORIES } from '@/constants/garments';

const LABELS: Record<string, string> = { dresses: 'Dresses & ethnic' };

export const categoryLabel = (name: string) => LABELS[name.toLowerCase()] ?? name;

export const sameCategory = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const itemsIn = (items: ApiWardrobeItem[], category: string) => items.filter((i) => sameCategory(i.category, category));

/** The standard categories, then the person's own, then any other found on a piece. */
export function allCategories(items: ApiWardrobeItem[], custom: string[]): string[] {
  const names: string[] = [];
  for (const name of [...GARMENT_CATEGORIES, ...custom, ...items.map((i) => i.category)]) {
    if (name && !names.some((n) => sameCategory(n, name))) names.push(name);
  }
  return names;
}

/** Words to search by: they rotate in the search bar. */
export const SEARCH_HINTS = ['occasion', 'colour', 'style', 'top', 'material', 'weather', 'brand', 'season', 'pattern', 'bottom', 'dress', 'shoes', 'size', 'mood'];

/** Every word typed must appear somewhere in what is known about the piece. */
export function matches(item: ApiWardrobeItem, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const known = [
    item.name,
    item.category,
    categoryLabel(item.category),
    item.colorName,
    item.fabric,
    item.brand,
    item.pattern,
    item.sizeLabel,
    item.description,
    ...item.occasions,
    ...(item.styleTags ?? []),
    ...(item.seasons ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.every((w) => known.includes(w));
}
