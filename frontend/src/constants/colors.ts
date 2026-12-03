/**
 * ZORA "Neel" theme. Porcelain + ink + Neel indigo, marigold only for
 * festivals. Token names are kept from the previous theme so every screen
 * re-themes from here; legacy names (brass*, warmWhite, charcoal…) now mean
 * "accent", "text" and "background" respectively.
 */
const dark = {
  text: "#F3F3F7",
  tint: "#8D87FF",
  background: "#0C0C11",
  foreground: "#F3F3F7",
  card: "#16161D",
  cardForeground: "#F3F3F7",
  primary: "#8D87FF",
  primaryForeground: "#0C0C11",
  secondary: "#1D1D26",
  secondaryForeground: "#C9C9D4",
  muted: "#1D1D26",
  mutedForeground: "#A1A1AE",
  accent: "#8D87FF",
  accentForeground: "#0C0C11",
  destructive: "#FF6B5E",
  destructiveForeground: "#0C0C11",
  border: "#262631",
  input: "#262631",
  surface: "#1D1D26",
  surfaceDim: "#121218",
  overlay: "rgba(12,12,17,0.88)",
  brass: "#8D87FF",
  brassLight: "#B3AEFF",
  brassDark: "#3C3880",
  brassSubtle: "#23214A",
  brassGlow: "#3C3880",
  warmWhite: "#F3F3F7",
  warmGray: "#C9C9D4",
  charcoal: "#0C0C11",
  midGround: "#1D1D26",
  cardBorder: "#262631",
  secondary2: "#C9C9D4",

  /** Accent used as text or small UI ink. */
  brassText: "#A9A4FF",
  /** Text and icons on a filled accent button. */
  onBrass: "#0C0C11",
  surfaceRaised: "#24242E",
  hairline: "#262631",
  glass: "rgba(22,22,29,0.92)",
  scrim: "rgba(0,0,0,0.62)",
  success: "#4CC38A",
  danger: "#FF6B5E",

  // ── Neel additions ──
  /** Light stage behind product photos (white-background shots blend in). */
  tile: "#E9E9EE",
  /** Ink for text drawn on `tile`. */
  onTile: "#121215",
  marigold: "#F6C344",
  marigoldSoft: "#2E2611",
  marigoldInk: "#F6C344",
};

const light = {
  text: "#121215",
  tint: "#3D35E8",
  background: "#F4F4F6",
  foreground: "#121215",
  card: "#FFFFFF",
  cardForeground: "#121215",
  primary: "#3D35E8",
  primaryForeground: "#FFFFFF",
  secondary: "#ECECEF",
  secondaryForeground: "#3A3A44",
  muted: "#ECECEF",
  mutedForeground: "#62626E",
  accent: "#3D35E8",
  accentForeground: "#FFFFFF",
  destructive: "#C8382E",
  destructiveForeground: "#FFFFFF",
  border: "#E2E2E7",
  input: "#E2E2E7",
  surface: "#FFFFFF",
  surfaceDim: "#ECECEF",
  overlay: "rgba(244,244,246,0.88)",
  brass: "#3D35E8",
  brassLight: "#6E68F0",
  brassDark: "#231C9E",
  brassSubtle: "#ECEBFE",
  brassGlow: "#C9C6FB",
  warmWhite: "#121215",
  warmGray: "#3A3A44",
  charcoal: "#F4F4F6",
  midGround: "#ECECEF",
  cardBorder: "#E2E2E7",
  secondary2: "#3A3A44",

  brassText: "#3D35E8",
  onBrass: "#FFFFFF",
  surfaceRaised: "#FFFFFF",
  hairline: "#E2E2E7",
  glass: "rgba(255,255,255,0.92)",
  scrim: "rgba(0,0,0,0.62)",
  success: "#17784D",
  danger: "#C8382E",

  tile: "#ECECEF",
  onTile: "#121215",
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
