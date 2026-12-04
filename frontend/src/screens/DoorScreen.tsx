import React, { useEffect, useRef, useState } from "react";
import { View, StyleSheet, Text, ImageBackground, Platform, ActivityIndicator, ScrollView } from "react-native";
import { api } from "@/api/client";
import type { ApiUser } from "@/api/types";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useAuth } from "@/context/AuthContext";
import { useMirror } from "@/context/MirrorContext";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import { Button, Divider, Field, MirrorCard, TextLink } from "@/components/entry/AuthControls";
import { Appear, ClosetDoors, ZoraReveal } from "@/components/entry/motion";
import { Wordmark } from "@/components/entry/parts";
import { entry, entryFont, timing } from "@/components/entry/theme";

/** login · register · verify (code from the sign-up email) · forgot · reset (code + new password) */
type Mode = "login" | "register" | "verify" | "forgot" | "reset";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESEND_SECONDS = 60;

/** closed: the closet doors · opening: doors and ZORA · form: the sign-in card */
type Stage = "closed" | "opening" | "form";

/** Messages arrive in lower case from several places; show them as sentences. */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export default function DoorScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<any>>();
  const auth = useAuth();
  const { session, isLoaded, isSynced } = auth;
  /** Here because they want the mirror: say so, and go straight to the form. */
  const { pending, cancelPending } = useMirror();
  const forMirror = Boolean(pending) && !session;

  const [stage, setStage] = useState<Stage>("closed");
  /** Arrived to connect a mirror: show the open closet without the show. */
  const [skipped, setSkipped] = useState(false);
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [routing, setRouting] = useState(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  /**
   * Signed in (by password, a verified code, Google's redirect or a saved
   * session): new accounts go through profile setup first, everyone else in.
   */
  const routed = useRef<string | null>(null);
  useEffect(() => {
    if (!isLoaded || !session || !isSynced || routed.current === session.user.id) return;
    routed.current = session.user.id;
    setRouting(true);
    api
      .get<ApiUser>("/api/user/me")
      .then((me) =>
        navigation.reset({
          index: 0,
          routes: me.profileCompleted ? [{ name: "Main" }] : [{ name: "ProfileSetup", params: { onboarding: true } }],
        }),
      )
      .catch(() => navigation.reset({ index: 0, routes: [{ name: "Main" }] }))
      .finally(() => setRouting(false));
  }, [isLoaded, session, isSynced, navigation]);

  useEffect(() => {
    if (!forMirror) return;
    setSkipped(true);
    setStage("form");
  }, [forMirror]);

  useEffect(() => {
    if (stage !== "opening") return;
    const t = setTimeout(() => setStage("form"), timing.card);
    return () => clearTimeout(t);
  }, [stage]);

  const openCloset = () => {
    ReactNativeHapticFeedback.trigger("impactHeavy");
    setStage("opening");
  };

  const topPad = Platform.OS === "web" ? 20 : insets.top + 12;
  const bottomPad = Platform.OS === "web" ? 20 : insets.bottom + 12;

  const switchMode = (next: Mode) => {
    ReactNativeHapticFeedback.trigger("impactLight");
    setMode(next);
    setError(null);
    setInfo(null);
    setCode("");
  };

  /**
   * Straight in, no account. Requests without a token resolve to the shared
   * demo wardrobe server-side, so a guest gets a populated app to look
   * around — and nothing they do is attributed to them.
   */
  const continueAsGuest = () => {
    ReactNativeHapticFeedback.trigger("impactLight");
    navigation.reset({ index: 0, routes: [{ name: "Main" }] });
  };

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      ReactNativeHapticFeedback.trigger("impactLight");
      await fn();
    } catch (err) {
      ReactNativeHapticFeedback.trigger("notificationError");
      setError(err instanceof Error ? err.message : "something went wrong");
    } finally {
      setSubmitting(false);
    }
  };

  const trimmedEmail = email.trim().toLowerCase();

  const handleSubmit = () => {
    if (mode === "register") {
      if (!name.trim()) return setError("enter your name");
      if (!EMAIL_RE.test(trimmedEmail)) return setError("enter a valid email");
      if (password.length < 6) return setError("password must be at least 6 characters");
      if (password !== confirmPassword) return setError("passwords don't match");
      return run(async () => {
        const { needsVerification } = await auth.signUp(name.trim(), trimmedEmail, password);
        if (needsVerification) {
          setMode("verify");
          setResendIn(RESEND_SECONDS);
          setInfo(`we sent a code to ${trimmedEmail}`);
        }
        // Otherwise the session is live and the effect above takes over.
      });
    }
    if (mode === "verify") {
      if (!/^\d{6,10}$/.test(code.trim())) return setError("enter the code from the email");
      return run(() => auth.verifySignUp(trimmedEmail, code));
    }
    if (mode === "forgot") {
      if (!EMAIL_RE.test(trimmedEmail)) return setError("enter the email you signed up with");
      return run(async () => {
        await auth.sendPasswordReset(trimmedEmail);
        setMode("reset");
        setResendIn(RESEND_SECONDS);
        setInfo(`if ${trimmedEmail} has an account, a reset code is on its way`);
      });
    }
    if (mode === "reset") {
      if (!/^\d{6,10}$/.test(code.trim())) return setError("enter the code from the email");
      if (newPassword.length < 6) return setError("new password must be at least 6 characters");
      return run(() => auth.resetPassword(trimmedEmail, code, newPassword));
    }
    if (!EMAIL_RE.test(trimmedEmail) || !password) return setError("enter your email and password");
    return run(async () => {
      try {
        await auth.signIn(trimmedEmail, password);
      } catch (err) {
        // Signed up but never entered the code: send a fresh one and ask for it.
        if (err instanceof Error && err.message.startsWith("verify your email")) {
          await auth.resendSignUpCode(trimmedEmail).catch(() => undefined);
          setMode("verify");
          setResendIn(RESEND_SECONDS);
          setInfo(`your email isn't verified yet, so we sent a new code to ${trimmedEmail}`);
          return;
        }
        throw err;
      }
    });
  };

  const resend = () =>
    run(async () => {
      if (mode === "verify") await auth.resendSignUpCode(trimmedEmail);
      else await auth.sendPasswordReset(trimmedEmail);
      setResendIn(RESEND_SECONDS);
      setInfo(`new code sent to ${trimmedEmail}`);
    });

  const google = () => run(() => auth.signInWithGoogle());

  const title: Record<Mode, string> = {
    login: "Welcome back",
    register: "Create your account",
    verify: "Verify your email",
    forgot: "Reset your password",
    reset: "Choose a new password",
  };
  const action: Record<Mode, string> = {
    login: "Sign in",
    register: "Create account",
    verify: "Verify and continue",
    forgot: "Send reset code",
    reset: "Save new password",
  };
  const entering = mode === "login" || mode === "register";

  const form = routing || (session && !isSynced) ? (
    <View style={styles.waiting}>
      <ActivityIndicator color={entry.gold} />
      <Text style={styles.note}>Signing you in…</Text>
    </View>
  ) : (
    <>
      {entering && (
        <>
          <Button
            kind="glass"
            label="Continue with Google"
            icon={<Text style={styles.googleG}>G</Text>}
            onPress={google}
            disabled={submitting}
          />
          <Divider label="Or with email" />
        </>
      )}

      {mode === "register" && (
        <Field placeholder="Full name" value={name} onChangeText={setName} autoCapitalize="words"
          accessibilityLabel="Full name" textContentType="name" />
      )}
      {(entering || mode === "forgot") && (
        <Field placeholder="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none"
          autoCorrect={false} accessibilityLabel="Email" textContentType="emailAddress" autoComplete="email" />
      )}
      {entering && (
        <Field placeholder="Password" value={password} onChangeText={setPassword} secureTextEntry accessibilityLabel="Password"
          textContentType={mode === "register" ? "newPassword" : "password"}
          onSubmitEditing={mode === "login" ? handleSubmit : undefined} />
      )}
      {mode === "register" && (
        <Field placeholder="Confirm password" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry
          accessibilityLabel="Confirm password" onSubmitEditing={handleSubmit} />
      )}
      {(mode === "verify" || mode === "reset") && (
        <Field
          style={styles.codeInput}
          placeholder="000000"
          placeholderTextColor={entry.goldLine}
          value={code}
          onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 10))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          accessibilityLabel="Verification code"
          maxLength={10}
          autoFocus
        />
      )}
      {mode === "reset" && (
        <Field placeholder="New password" value={newPassword} onChangeText={setNewPassword} secureTextEntry
          accessibilityLabel="New password" textContentType="newPassword" />
      )}
      {mode === "login" && (
        <View style={styles.forgot}>
          <TextLink quiet label="Forgot password?" onPress={() => switchMode("forgot")} style={styles.smallLink} />
        </View>
      )}

      {!!info && <Text style={[styles.note, { color: entry.goldLight }]} accessibilityLiveRegion="polite">{sentence(info)}</Text>}
      {!!error && <Text style={[styles.note, { color: entry.error }]} accessibilityLiveRegion="polite">{sentence(error)}</Text>}

      <Button kind="gold" label={submitting ? "Please wait…" : action[mode]} onPress={handleSubmit} disabled={submitting} />

      {(mode === "verify" || mode === "reset") && (
        <View style={styles.stack}>
          <TextLink
            label={resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
            onPress={resend}
            disabled={resendIn > 0 || submitting}
          />
          <Text style={[styles.note, styles.smallLink]}>Check spam if it isn't in your inbox</Text>
          <TextLink quiet label="Wrong email? Go back" onPress={() => switchMode(mode === "verify" ? "register" : "forgot")} />
        </View>
      )}

      {mode === "login" && <TextLink lead="New here?" label="Create account" onPress={() => switchMode("register")} />}
      {(mode === "register" || mode === "forgot") && (
        <TextLink lead="Already have an account?" label="Sign in" onPress={() => switchMode("login")} />
      )}

      {forMirror && <TextLink quiet label="Not now, don't connect the mirror" onPress={cancelPending} />}

      {entering && !forMirror && (
        <>
          <Divider />
          <View style={styles.stack}>
            <Button kind="line" label="Continue as guest" onPress={continueAsGuest} disabled={submitting} />
          </View>
        </>
      )}
    </>
  );

  return (
    <View style={styles.container}>
      <ImageBackground
        source={require("../../assets/images/closet_interior.jpg")}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
      >
        <View style={[StyleSheet.absoluteFill, styles.dim]} />
      </ImageBackground>

      <ClosetDoors open={stage !== "closed"} instant={skipped} onOpen={openCloset} />

      {stage !== "closed" && !skipped && <ZoraReveal leaving={stage === "form"} />}

      {stage === "form" && (
        <ScrollView
          style={StyleSheet.absoluteFill}
          contentContainerStyle={[styles.scroll, { paddingTop: topPad, paddingBottom: bottomPad }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Appear style={styles.cardSlot}>
            <MirrorCard>
              <View style={styles.heading}>
                <Wordmark size={34} />
                {!entering && <Text style={styles.title}>{title[mode]}</Text>}
              </View>
              {forMirror && (
                <Text style={[styles.note, { color: entry.goldLight }]} accessibilityLiveRegion="polite">
                  Sign in or create an account to connect your mirror. It connects as soon as you're in.
                </Text>
              )}
              {form}
            </MirrorCard>
          </Appear>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: entry.night, overflow: "hidden" },
  dim: { backgroundColor: "rgba(12,7,4,0.06)" },
  scroll: { flexGrow: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 30 },
  cardSlot: { width: "100%", maxWidth: 370 },
  heading: { alignItems: "center", gap: 2, marginBottom: 4 },
  title: { fontFamily: entryFont.medium, fontSize: 15, color: entry.ivory },
  waiting: { alignItems: "center", gap: 10, paddingVertical: 24 },
  stack: { alignItems: "center", gap: 8, width: "100%" },
  forgot: { alignSelf: "flex-end", marginTop: -4 },
  note: { fontFamily: entryFont.regular, fontSize: 13, lineHeight: 18, color: entry.ivory, textAlign: "center", textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 6 },
  smallLink: { fontSize: 12, lineHeight: 16 },
  googleG: { fontFamily: entryFont.bold, fontSize: 16, color: entry.gold },
  codeInput: { fontSize: 24, letterSpacing: 10, textAlign: "center", fontFamily: entryFont.medium, height: 54 },
});
