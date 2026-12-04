/**
 * The entry screen (closet → sign-in) is a dark, warm scene in both app themes,
 * so its colours are fixed here rather than taken from useColors().
 */
export const entry = {
  night: '#120B07',
  black: '#0B0807',
  gold: '#D9B873',
  goldLight: '#F3DDA4',
  goldDeep: '#9C7738',
  goldLine: 'rgba(217,184,115,0.30)',
  ivory: '#F5EEE1',
  muted: '#BFB3A0',
  field: 'rgba(8,5,3,0.30)',
  wash: 'rgba(245,238,225,0.06)',
  error: '#FF9D8C',
  /** Ink on a gold fill. */
  onGold: '#1B1208',
} as const;

export const entryFont = {
  regular: 'SchibstedGrotesk_400Regular',
  medium: 'SchibstedGrotesk_500Medium',
  semibold: 'SchibstedGrotesk_600SemiBold',
  bold: 'SchibstedGrotesk_800ExtraBold',
} as const;

/** Tap → doors → ZORA → sign-in card, all inside two seconds. */
export const timing = {
  doors: 1150,
  titleDelay: 500,
  title: 650,
  /** When the card starts to arrive. */
  card: 1600,
  cardFade: 380,
} as const;

/** How far each door swings in. Short of 90° so its side stays in view. */
export const DOOR_ANGLE = 81;

/** Where the handle slots sit in the door artwork (see scripts/make-closet-art.py). */
export const HANDLE = { top: '35%', height: '43%', width: '4.8%', inset: '10.7%' } as const;
