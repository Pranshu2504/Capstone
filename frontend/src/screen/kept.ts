/** Looks kept for side-by-side comparison: the latest two, newest on the right. */
export interface Kept {
  image: string;
  label: string;
}

export function keep(list: Kept[], next: Kept): Kept[] {
  // Keeping the same look again refreshes it rather than comparing it with itself.
  return [...list.filter((k) => k.label !== next.label), next].slice(-2);
}
