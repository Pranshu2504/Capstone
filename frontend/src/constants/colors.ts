const dark = {
  text: "#F0ECE4",
  tint: "#C9A84C",
  background: "#090909",
  foreground: "#F0ECE4",
  card: "#111111",
  cardForeground: "#F0ECE4",
  primary: "#C9A84C",
  primaryForeground: "#0A0A0A",
  secondary: "#161616",
  secondaryForeground: "#E0D8CC",
  muted: "#141414",
  mutedForeground: "#999999",
  accent: "#C9A84C",
  accentForeground: "#0A0A0A",
  destructive: "#8B1A1A",
  destructiveForeground: "#F0ECE4",
  border: "#1E1E1E",
  input: "#1E1E1E",
  surface: "#161616",
  surfaceDim: "#0F0F0F",
  overlay: "rgba(9,9,9,0.88)",
  brass: "#C9A84C",
  brassLight: "#E8C97A",
  brassDark: "#5A4A1A",
  brassSubtle: "rgba(201,168,76,0.15)",
  brassGlow: "rgba(201,168,76,0.2)",
  warmWhite: "#F0ECE4",
  warmGray: "#E0D8CC",
  charcoal: "#090909",
  midGround: "#161616",
  cardBorder: "#1A1A1A",
  secondary2: "#D1D1D1",

  // ── Redesign tokens ────────────────────────────────────────────────────
  /** The accent used as text or small UI ink (AA on background and card). */
  brassText: "#C9A84C",
  /** Text and icons on a filled accent (brass/sage) button. */
  onBrass: "#0A0A0A",
  /** A raised surface one step above `card` (chips, segmented thumbs). */
  surfaceRaised: "#1C1B19",
  /** Hairline for cards and dividers. */
  hairline: "#232120",
  /** Floating bars (tab bar, sheets) — translucent `background`. */
  glass: "rgba(18,18,18,0.92)",
  /** Darkens photos enough that white text on them reads in either theme. */
  scrim: "rgba(0,0,0,0.62)",
  success: "#7FAF7F",
  danger: "#D46A5C",
};

const light = {
  text: "#1A1A1A",
  tint: "#7A8B6F",
  background: "#F2EDE4",
  foreground: "#1A1A1A",
  card: "#FCFAFA",
  cardForeground: "#1A1A1A",
  primary: "#7A8B6F",
  primaryForeground: "#F2EDE4",
  secondary: "#EAE3D5",
  secondaryForeground: "#4A4A4A",
  muted: "#E3DDD0",
  mutedForeground: "#7A7A7A",
  accent: "#7A8B6F",
  accentForeground: "#F2EDE4",
  destructive: "#A63D31",
  destructiveForeground: "#F2EDE4",
  border: "#D1CECA",
  input: "#D1CECA",
  surface: "#FAF8F5",
  surfaceDim: "#E8E4DD",
  overlay: "rgba(242,237,228,0.88)",
  brass: "#7A8B6F", // Replaced with Sage
  brassLight: "#95A68A",
  brassDark: "#4A5242",
  brassSubtle: "rgba(122,139,111,0.15)",
  brassGlow: "rgba(122,139,111,0.2)",
  warmWhite: "#1A1A1A", // Flip
  warmGray: "#4A4A4A",
  charcoal: "#F2EDE4", // Flip
  midGround: "#EAE3D5",
  cardBorder: "#D1CECA",
  secondary2: "#4A4A4A",

  // ── Redesign tokens ────────────────────────────────────────────────────
  /** Sage at text size fails AA on cream (3.1:1); this deeper sage passes (4.9:1). */
  brassText: "#5C6B52",
  /** Cream on sage is 3.1:1; dark ink on the same sage is 4.8:1. */
  onBrass: "#1A1A1A",
  surfaceRaised: "#FFFFFF",
  hairline: "#DDD6CA",
  glass: "rgba(252,250,247,0.94)",
  scrim: "rgba(0,0,0,0.62)",
  success: "#4E6B45",
  danger: "#A63D31",
};

const colors = {
  dark,
  light,
  radius: 4,
  /** Radius scale used by the redesign. */
  radii: { sm: 10, md: 14, lg: 20, xl: 26, pill: 999 },
};

export default colors;
export type Palette = typeof dark;
