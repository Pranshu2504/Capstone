/**
 * How the app says who it is. Signed in: the session token. Otherwise a long
 * random key created once on this device, which gives the guest a closet of
 * their own that nobody else can open.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORE = '@zora_guest_key';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function randomKey(length = 48): string {
  const bytes = new Uint8Array(length);
  const source = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => void } }).crypto;
  if (source?.getRandomValues) source.getRandomValues(bytes);
  else for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

let key: Promise<string> | null = null;

export function guestKey(): Promise<string> {
  key ??= (async () => {
    const saved = await AsyncStorage.getItem(STORE).catch(() => null);
    if (saved) return saved;
    const fresh = randomKey();
    await AsyncStorage.setItem(STORE, fresh).catch(() => {});
    return fresh;
  })();
  return key;
}

export async function identityHeaders(token: string | null): Promise<Record<string, string>> {
  return token ? { Authorization: `Bearer ${token}` } : { 'X-Guest-Key': await guestKey() };
}
