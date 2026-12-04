/** Four-word lines under the greeting. A new one each time the app is opened. */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const QUOTES = [
  'Wear what feels you.',
  'Confidence is always trending.',
  'Dress well, stand taller.',
  'Your outfit, your voice.',
  'Style speaks before you.',
  'Good clothes, bold heart.',
  'Great fits, great days.',
  'Wear it like yourself.',
  'Clothes whisper, confidence roars.',
  'Today deserves your best.',
];

const STORE = '@zora_quote';
let chosen: Promise<string> | null = null;

/** The next line in the list, picked once per launch (or page reload). */
function quoteForThisOpen(): Promise<string> {
  chosen ??= (async () => {
    const saved = parseInt((await AsyncStorage.getItem(STORE).catch(() => null)) ?? '', 10);
    const next = Number.isNaN(saved) ? Math.floor(Math.random() * QUOTES.length) : (saved + 1) % QUOTES.length;
    await AsyncStorage.setItem(STORE, String(next)).catch(() => {});
    return QUOTES[next];
  })();
  return chosen;
}

export function useQuote(): string {
  const [quote, setQuote] = useState('');
  useEffect(() => {
    void quoteForThisOpen().then(setQuote);
  }, []);
  return quote;
}
