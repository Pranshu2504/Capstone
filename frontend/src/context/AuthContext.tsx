import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import type { AuthError, Session } from '@supabase/supabase-js';

import { apiFetch, setAuthTokenGetter, warmUpApi } from '@/api/client';
import { guestKey } from '@/lib/identity';
import { oauthRedirectUrl, supabase } from '@/lib/supabaseClient';

/**
 * Accounts are Supabase Auth: email + password (verified with a code sent by
 * email) or Google. The backend keeps a profile row per account, created by
 * /api/auth/sync once there is a session.
 */
interface AuthContextType {
  session: Session | null;
  isLoaded: boolean;
  /** True once /api/auth/sync has created the local profile row for this session. */
  isSynced: boolean;
  /** Creates the account. needsVerification: a code was emailed and must be entered. */
  signUp: (name: string, email: string, password: string) => Promise<{ needsVerification: boolean }>;
  /** Confirms the sign-up code from the email; signs the person in. */
  verifySignUp: (email: string, code: string) => Promise<void>;
  resendSignUpCode: (email: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  /** Emails a password-reset code. */
  sendPasswordReset: (email: string) => Promise<void>;
  /** Checks the reset code and sets the new password (and signs in). */
  resetPassword: (email: string, code: string, newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Supabase's messages, in the app's voice. */
export function authMessage(err: unknown): string {
  const e = err as Partial<AuthError> & { message?: string };
  const m = (e?.message ?? '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'wrong email or password';
  if (m.includes('email not confirmed')) return 'verify your email first — we can send a new code';
  if (m.includes('already registered') || m.includes('already been registered')) return 'that email already has an account — sign in instead';
  if (m.includes('token has expired') || m.includes('invalid') && m.includes('otp') || m.includes('token') && m.includes('invalid')) return 'that code is wrong or expired — request a new one';
  if (m.includes('rate limit') || e?.status === 429) return 'too many emails just now — wait a minute and try again';
  if (m.includes('password should be') || m.includes('weak password')) return 'choose a stronger password (at least 6 characters)';
  if (m.includes('provider is not enabled') || m.includes('unsupported provider')) return 'Google sign-in is not switched on for this app yet';
  if (m.includes('signups not allowed')) return 'new sign-ups are closed';
  if (m.includes('network') || m.includes('fetch')) return "can't reach the server — check your connection";
  return e?.message || 'something went wrong';
}

const fail = (error: AuthError | null) => {
  if (error) throw new Error(authMessage(error));
};

/** Creates the local profile row for a fresh session. Safe to call repeatedly. */
async function syncProfile(name?: string) {
  // The guest key goes too, so a closet built as a guest moves into the new account.
  await apiFetch('/api/auth/sync', {
    method: 'POST',
    body: JSON.stringify(name ? { name } : {}),
    headers: { 'X-Guest-Key': await guestKey() },
  });
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSynced, setIsSynced] = useState(false);
  const syncedForRef = useRef<string | null>(null);
  /** The account a sync is running for, so a token refresh mid-sync doesn't start a second one. */
  const syncingForRef = useRef<string | null>(null);

  useEffect(() => {
    setAuthTokenGetter(() => session?.access_token ?? null);
  }, [session]);

  useEffect(() => {
    warmUpApi();

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setIsLoaded(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });

    // Native Google sign-in comes back as zora://auth-callback?code=…
    const handleUrl = ({ url }: { url: string }) => {
      const code = /[?&]code=([^&#]+)/.exec(url)?.[1];
      if (url.startsWith('zora://auth-callback') && code) {
        void supabase.auth.exchangeCodeForSession(decodeURIComponent(code));
      }
    };
    const sub = Platform.OS === 'web' ? null : Linking.addEventListener('url', handleUrl);
    if (Platform.OS !== 'web') void Linking.getInitialURL().then((url) => url && handleUrl({ url }));

    return () => {
      listener.subscription.unsubscribe();
      sub?.remove();
    };
  }, []);

  useEffect(() => {
    if (!session) {
      setIsSynced(false);
      return;
    }
    if (syncedForRef.current === session.user.id) {
      setIsSynced(true);
      return;
    }
    if (syncingForRef.current === session.user.id) return;
    syncingForRef.current = session.user.id;
    setIsSynced(false);
    // Creates the profile row the rest of the API needs. Retries with backoff
    // (Render can take ~30 s to wake) instead of carrying on without a profile.
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const meta = session.user.user_metadata as { name?: string; full_name?: string } | undefined;
    const attempt = (n: number) => {
      syncProfile(meta?.name ?? meta?.full_name)
        .then(() => {
          syncedForRef.current = session.user.id;
          syncingForRef.current = null;
          setIsSynced(true);
        })
        .catch((err) => {
          console.error('[auth] profile sync failed', err);
          if (!cancelled && n < 5) timer = setTimeout(() => attempt(n + 1), 2000 * 2 ** n);
          else {
            syncingForRef.current = null;
            if (!cancelled) setIsSynced(true); // screens show their own error states
          }
        });
    };
    attempt(0);
    return () => {
      // A refreshed token is the same account: let the running sync finish.
      if (syncingForRef.current !== session.user.id) {
        cancelled = true;
        clearTimeout(timer);
      }
    };
  }, [session]);

  const value: AuthContextType = {
    session,
    isLoaded,
    isSynced,

    signUp: async (name, email, password) => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name }, emailRedirectTo: oauthRedirectUrl() },
      });
      fail(error);
      // Supabase hides whether an address is taken: an existing account comes
      // back as a user with no identities and no email is sent.
      if (data.user && !data.session && (data.user.identities?.length ?? 0) === 0) {
        throw new Error('that email already has an account — sign in instead');
      }
      return { needsVerification: !data.session };
    },

    verifySignUp: async (email, code) => {
      const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: 'signup' });
      fail(error);
    },

    resendSignUpCode: async (email) => {
      const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: oauthRedirectUrl() } });
      fail(error);
    },

    signIn: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      fail(error);
    },

    signInWithGoogle: async () => {
      const redirectTo = oauthRedirectUrl();
      if (Platform.OS === 'web') {
        // Leaves the page for Google; the session is picked up when it comes back.
        const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
        fail(error);
        return;
      }
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true },
      });
      fail(error);
      if (data.url) await Linking.openURL(data.url);
    },

    sendPasswordReset: async (email) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: oauthRedirectUrl() });
      fail(error);
    },

    resetPassword: async (email, code, newPassword) => {
      const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: 'recovery' });
      fail(error);
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      fail(updateError);
    },

    signOut: async () => {
      await supabase.auth.signOut();
      syncedForRef.current = null;
      syncingForRef.current = null;
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
