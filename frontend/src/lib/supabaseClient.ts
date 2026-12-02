import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/config/supabase';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    // PKCE: Google sign-in returns with ?code=… which the client exchanges for
    // a session. On web that happens automatically on the page it lands on;
    // the native app catches the zora://auth-callback link itself (AuthContext).
    flowType: 'pkce',
    detectSessionInUrl: Platform.OS === 'web',
  },
});

/** Where Google sends people back to after they pick an account. */
export function oauthRedirectUrl(): string {
  if (Platform.OS === 'web') {
    const loc = (globalThis as unknown as { location?: { origin: string } }).location;
    return `${loc?.origin ?? ''}/`;
  }
  return 'zora://auth-callback';
}
