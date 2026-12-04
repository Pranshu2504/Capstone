import { Platform, type TextStyle } from 'react-native';

/**
 * Headings that spell out ZORA are set in Georgia. Android has no Georgia, so
 * the app there falls back to the system serif.
 */
export const brandHeading: TextStyle = {
  fontFamily: Platform.select({ web: "Georgia, 'Times New Roman', serif", ios: 'Georgia', default: 'serif' }),
  fontWeight: '700',
};
