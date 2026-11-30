/**
 * Entry for the mirror display (screen.html). Plain React DOM, not
 * react-native-web: it is one fullscreen page with two <video> elements and
 * no navigation, and it must stay light enough for a Jetson's browser.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import ScreenApp from './ScreenApp';
import './screen.css';

const root = document.getElementById('screen-root');
if (!root) throw new Error('#screen-root is missing from screen.html');

createRoot(root).render(
  <StrictMode>
    <ScreenApp />
  </StrictMode>,
);
