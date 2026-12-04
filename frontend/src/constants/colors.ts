/**
 * ZORA theme. The dark palette (the default) is black with a little brown in it,
 * ivory ink and gold accents, matching the closet entry. The light palette is
 * the earlier porcelain and indigo, still available from the Me tab.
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
