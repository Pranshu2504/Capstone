/**
 * ZORA theme. The dark palette (the default) is black with a little brown in it,
 * ivory ink and gold accents, matching the closet entry. The light palette, from
 * the Me tab, is warm ivory linen with bronze accents.
 * Token names are shared by both; legacy names (brass*, warmWhite, charcoal…)
 * mean "accent", "text" and "background".
 */
const dark = {
  text: "#F4EEE4",
  tint: "#D9B873",
  background: "#0F0B09",
  foreground: "#F4EEE4",
  card: "#1A1411",
  cardForeground: "#F4EEE4",
  primary: "#D9B873",
  primaryForeground: "#0F0B09",
  secondary: "#241C17",
  secondaryForeground: "#CFC4B4",
  muted: "#241C17",
  mutedForeground: "#A89C8C",
  accent: "#D9B873",
  accentForeground: "#0F0B09",
  destructive: "#FF6B5E",
  destructiveForeground: "#0F0B09",
  border: "#31261E",
  input: "#31261E",
  surface: "#241C17",
  surfaceDim: "#150F0C",
  overlay: "rgba(15,11,9,0.88)",
  brass: "#D9B873",
  brassLight: "#EBD196",
  brassDark: "#6E5528",
  brassSubtle: "#33281A",
  brassGlow: "#6E5528",
  warmWhite: "#F4EEE4",
  warmGray: "#CFC4B4",
  charcoal: "#0F0B09",
  midGround: "#241C17",
  cardBorder: "#31261E",
  secondary2: "#CFC4B4",

  /** Accent used as text or small UI ink. */
  brassText: "#E2C381",
  /** Text and icons on a filled accent button. */
  onBrass: "#0F0B09",
  surfaceRaised: "#2C221B",
  hairline: "#31261E",
  glass: "rgba(23,17,14,0.96)",
  scrim: "rgba(0,0,0,0.62)",
  success: "#4CC38A",
  danger: "#FF6B5E",

  // ── Neel additions ──
  /** Light stage behind product photos (white-background shots blend in). */
  tile: "#ECE6DC",
  /** Ink for text drawn on `tile`. */
  onTile: "#16100C",
  marigold: "#F6C344",
  marigoldSoft: "#2E2611",
  marigoldInk: "#F6C344",
};

const light = {
  text: "#1F160F",
  tint: "#876423",
  background: "#F2EBDF",
  foreground: "#1F160F",
  card: "#FFFCF6",
  cardForeground: "#1F160F",
  primary: "#876423",
  primaryForeground: "#FFFCF6",
  secondary: "#EAE1D1",
  secondaryForeground: "#43372B",
  muted: "#EAE1D1",
  mutedForeground: "#6E6052",
  accent: "#876423",
  accentForeground: "#FFFCF6",
  destructive: "#C8382E",
  destructiveForeground: "#FFFCF6",
  border: "#DFD3BE",
  input: "#DFD3BE",
  surface: "#FFFCF6",
  surfaceDim: "#EAE1D1",
  overlay: "rgba(242,235,223,0.88)",
  brass: "#876423",
  brassLight: "#B08A45",
  brassDark: "#5A4215",
  brassSubtle: "#EFE1C0",
  brassGlow: "#D9C391",
  warmWhite: "#1F160F",
  warmGray: "#43372B",
  charcoal: "#F2EBDF",
  midGround: "#EAE1D1",
  cardBorder: "#DFD3BE",
  secondary2: "#43372B",

  brassText: "#876423",
  onBrass: "#FFFCF6",
  surfaceRaised: "#FFFCF6",
  hairline: "#DFD3BE",
  glass: "rgba(255,251,243,0.97)",
  scrim: "rgba(0,0,0,0.62)",
  success: "#17784D",
  danger: "#C8382E",

  tile: "#EAE1D1",
  onTile: "#1F160F",
  marigold: "#F4B400",
  marigoldSoft: "#FFF4D1",
  marigoldInk: "#6B4E00",
};

const colors = {
  dark,
  light,
  radius: 4,
  /** Radius scale used by the redesign. */
  radii: { sm: 12, md: 16, lg: 20, xl: 26, pill: 999 },
};

export default colors;
export type Palette = typeof dark;
