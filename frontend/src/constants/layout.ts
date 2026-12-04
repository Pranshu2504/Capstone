import { Dimensions, Platform } from 'react-native';

/**
 * Screen dimensions, corrected for the web build.
 *
 * On web the app renders inside a centred phone frame (see `--zora-app-max-width`
 * in index.html), but `Dimensions.get('window')` reports the whole browser
 * viewport. Any layout computed from the raw value — `(width - 48) / 2` card
 * grids, `width * 0.82` panels — is sized to the desktop window and overflows
 * past the frame's clipped edge. Every screen should measure against these.
 */

/** Keep in sync with `--zora-app-max-width` in index.html. */
export const APP_FRAME_WIDTH = 460;

const window = Dimensions.get('window');

export const SCREEN_WIDTH =
  Platform.OS === 'web' ? Math.min(window.width, APP_FRAME_WIDTH) : window.width;

/** Set by index.html when it scales the page up on a phone showing it as a desktop one. */
const zoom = (globalThis as { __zoraZoom?: number }).__zoraZoom ?? 1;

export const SCREEN_HEIGHT = window.height / zoom;

/**
 * Extra room a scrolling screen leaves at the bottom. The tab bar sits in the
 * layout flow (see components/ZoraTabBar), so nothing floats over content any
 * more; this is only breathing room after the last item.
 */
export const FLOATING_CTA_CLEARANCE = 28;
