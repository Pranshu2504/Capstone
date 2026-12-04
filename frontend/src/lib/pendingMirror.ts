/**
 * "Connect me to the mirror, once I'm signed in." Kept on the device so it
 * survives sign-up, the emailed code, and Google sending the page away and back.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORE = '@zora_pending_mirror';
/** Long enough to create an account and set up a profile. */
const LIFETIME_MS = 30 * 60_000;

export interface PendingMirror {
  /** From the QR; null when they still have to type it. */
  code: string | null;
  at: number;
}

export async function readPendingMirror(): Promise<PendingMirror | null> {
  const raw = await AsyncStorage.getItem(STORE).catch(() => null);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as PendingMirror;
    if (Date.now() - p.at < LIFETIME_MS) return p;
  } catch {
    // Unreadable: drop it.
  }
  await clearPendingMirror();
  return null;
}

export async function savePendingMirror(code: string | null): Promise<PendingMirror> {
  const p = { code, at: Date.now() };
  await AsyncStorage.setItem(STORE, JSON.stringify(p)).catch(() => {});
  return p;
}

export const clearPendingMirror = () => AsyncStorage.removeItem(STORE).catch(() => {});
