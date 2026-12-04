import React, { useEffect, useRef, useState } from "react";
import {
  View,
  StyleSheet,
  PanResponder,
  Animated,
  TouchableOpacity,
  Text,
  TextInput,
  ImageBackground,
  Platform,
  ActivityIndicator,
} from "react-native";
import Feather from "react-native-vector-icons/Feather";
import { api } from "@/api/client";
import type { ApiUser } from "@/api/types";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/context/AuthContext";
import { useMirror } from "@/context/MirrorContext";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import { SCREEN_WIDTH } from '@/constants/layout';

const width = SCREEN_WIDTH;

/** login · register · verify (code from the sign-up email) · forgot · reset (code + new password) */
type Mode = "login" | "register" | "verify" | "forgot" | "reset";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESEND_SECONDS = 60;

/** The sign-in panel is always dark, whatever the app theme — so its ink is fixed. */


export default function DoorScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<any>>();
  const auth = useAuth();
  const { session, isLoaded, isSynced } = auth;
  /** Here because they want the mirror: say so, and go straight to the form. */
  const { pending, cancelPending } = useMirror();
  const forMirror = Boolean(pending) && !session;

  const [doorOpen, setDoorOpen] = useState(false);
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

  const loginAnim = useRef(new Animated.Value(0)).current;
  const swipeAnim = useRef(new Animated.Value(0)).current;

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

  // The native driver does not exist on web; asking for it there left the
  // sign-in panel stuck at its starting frame (invisible).
  const nativeDriver = Platform.OS !== "web";
  const webFade = Platform.OS === "web";

  const openDoor = useRef(() => {
    ReactNativeHapticFeedback.trigger("impactHeavy");
    Animated.timing(swipeAnim, {
      toValue: width,
      duration: 400,
      useNativeDriver: nativeDriver,
    }).start(() => setDoorOpen(true));
  }).current;

  // Web: react-native-web's Animated never wrote the fade to the DOM here, so
  // the sign-in panel stayed invisible. A CSS transition does the same job.
  const [panelShown, setPanelShown] = useState(false);
  useEffect(() => {
    if (!doorOpen || !webFade) return;
    const id = requestAnimationFrame(() => setPanelShown(true));
    return () => cancelAnimationFrame(id);
  }, [doorOpen]);

  useEffect(() => {
    if (forMirror) setDoorOpen(true);
  }, [forMirror]);

  // Native: fade the panel in once it is actually on screen.
  useEffect(() => {
    if (!doorOpen || webFade) return;
    const anim = Animated.timing(loginAnim, { toValue: 1, duration: 500, useNativeDriver: nativeDriver });
    anim.start(({ finished }) => {
      if (!finished) loginAnim.setValue(1);
    });
    return () => anim.stop();
  }, [doorOpen, loginAnim, nativeDriver]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dx > 0) {
          swipeAnim.setValue(Math.min(gestureState.dx, width * 0.6));
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > 80) {
          openDoor();
        } else {
          // A tap (no meaningful travel) counts as "open" with a mouse, where
          // dragging is an unnatural affordance.
          if (Platform.OS === "web" && Math.abs(gestureState.dx) < 5) {
            openDoor();
            return;
          }
          Animated.spring(swipeAnim, {
            toValue: 0,
            useNativeDriver: nativeDriver,
          }).start();
        }
      },
    })
  ).current;

  const topPad = Platform.OS === "web" ? 67 : insets.top;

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
          setInfo(`your email isn't verified yet — we sent a new code to ${trimmedEmail}`);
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
    verify: "verify your email",
    forgot: "reset your password",
    reset: "choose a new password",
  };
  const action: Record<Mode, string> = {
    login: "Sign in",
    register: "Create account",
    verify: "Verify and continue",
    forgot: "Send reset code",
    reset: "Save new password",
  };
  const PANEL = { ink: colors.text, muted: colors.mutedForeground, line: colors.hairline };
  const inputStyle = [styles.hairlineInput, { color: PANEL.ink, borderColor: PANEL.line, backgroundColor: colors.background }];

  if (doorOpen) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ImageBackground
          source={require("../../assets/images/wardrobe_interior.png")}
          style={StyleSheet.absoluteFillObject}
          resizeMode="cover"
        >
          <View style={[StyleSheet.absoluteFillObject, styles.interiorOverlay, { backgroundColor: colors.background, opacity: 0.88 }]} />
        </ImageBackground>

        <Animated.View
          style={[
            styles.loginPanel,
            { backgroundColor: colors.card, borderColor: colors.hairline },
            webFade
              ? ({
                  top: topPad + 60,
                  opacity: panelShown ? 1 : 0,
                  transform: [{ translateY: panelShown ? 0 : 40 }],
                  transitionProperty: "opacity, transform",
                  transitionDuration: "500ms",
                  transitionTimingFunction: "ease-out",
                } as object)
              : {
                  top: topPad + 60,
                  opacity: loginAnim,
                  transform: [
                    {
                      translateY: loginAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [40, 0],
                      }),
                    },
                  ],
                },
          ]}
        >
          <Text style={[styles.zoraLogotype, { color: colors.brassText }]}>ZORA</Text>
          <Text style={[styles.panelSubtitle, { color: PANEL.muted }]}>{title[mode]}</Text>
          {forMirror && (
            <Text style={[styles.feedbackText, { color: colors.brassText }]} accessibilityLiveRegion="polite">
              Sign in or create an account to connect your mirror. It connects as soon as you're in.
            </Text>
          )}

          {routing || (session && !isSynced) ? (
            <View style={{ alignItems: "center", gap: 10, paddingVertical: 20 }}>
              <ActivityIndicator color={colors.brass} />
              <Text style={[styles.ghostLink, { color: PANEL.muted }]}>Signing you in…</Text>
            </View>
          ) : (
          <>
          {(mode === "login" || mode === "register") && (
            <>
              <TouchableOpacity
                style={[styles.googleButton, { borderColor: PANEL.line, backgroundColor: colors.background }]}
                onPress={google}
                disabled={submitting}
                accessibilityLabel="Continue with Google"
              >
                <Text style={styles.googleG}>G</Text>
                <Text style={[styles.googleText, { color: PANEL.ink }]}>Continue with Google</Text>
              </TouchableOpacity>
              <View style={styles.orRow}>
                <View style={[styles.orLine, { backgroundColor: PANEL.line }]} />
                <Text style={[styles.orText, { color: PANEL.muted }]}>Or with email</Text>
                <View style={[styles.orLine, { backgroundColor: PANEL.line }]} />
              </View>
            </>
          )}

          <View style={styles.inputGroup}>
            {mode === "register" && (
              <TextInput style={inputStyle} placeholder="Full name" placeholderTextColor={PANEL.muted}
                value={name} onChangeText={setName} autoCapitalize="words" accessibilityLabel="Full name" textContentType="name" />
            )}
            {(mode === "login" || mode === "register" || mode === "forgot") && (
              <TextInput style={inputStyle} placeholder="Email" placeholderTextColor={PANEL.muted}
                value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
                accessibilityLabel="Email" textContentType="emailAddress" autoComplete="email" />
            )}
            {(mode === "login" || mode === "register") && (
              <TextInput style={inputStyle} placeholder="Password" placeholderTextColor={PANEL.muted}
                value={password} onChangeText={setPassword} secureTextEntry accessibilityLabel="Password"
                textContentType={mode === "register" ? "newPassword" : "password"} />
            )}
            {mode === "register" && (
              <TextInput style={inputStyle} placeholder="Confirm password" placeholderTextColor={PANEL.muted}
                value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry accessibilityLabel="Confirm password" />
            )}
            {(mode === "verify" || mode === "reset") && (
              <TextInput
                style={[...inputStyle, styles.codeInput]}
                placeholder="000000"
                placeholderTextColor={PANEL.line}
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
              <TextInput style={inputStyle} placeholder="New password" placeholderTextColor={PANEL.muted}
                value={newPassword} onChangeText={setNewPassword} secureTextEntry accessibilityLabel="New password" textContentType="newPassword" />
            )}
          </View>

          {!!info && <Text style={[styles.feedbackText, { color: colors.brassText }]}>{info}</Text>}
          {!!error && <Text style={[styles.feedbackText, { color: colors.destructive }]}>{error}</Text>}

          <TouchableOpacity
            style={[styles.enterButton, { backgroundColor: colors.brass, opacity: submitting ? 0.6 : 1 }]}
            onPress={handleSubmit}
            activeOpacity={0.8}
            disabled={submitting}
          >
            <Text style={[styles.enterButtonText, { color: colors.onBrass }]} numberOfLines={1}>{submitting ? "please wait…" : action[mode]}</Text>
          </TouchableOpacity>

          {(mode === "verify" || mode === "reset") && (
            <View style={{ alignItems: "center", gap: 8 }}>
              <TouchableOpacity onPress={resend} disabled={resendIn > 0 || submitting}>
                <Text style={[styles.ghostLink, { color: resendIn > 0 ? PANEL.muted : colors.brassText }]}>
                  {resendIn > 0 ? `resend code in ${resendIn}s` : "resend code"}
                </Text>
              </TouchableOpacity>
              <Text style={[styles.ghostLink, { color: PANEL.muted, fontSize: 11 }]}>
                check spam if it isn't in your inbox
              </Text>
              <TouchableOpacity onPress={() => switchMode(mode === "verify" ? "register" : "forgot")}>
                <Text style={[styles.ghostLink, { color: PANEL.muted }]}>Wrong email? Go back</Text>
              </TouchableOpacity>
            </View>
          )}

          {mode === "login" && (
            <TouchableOpacity onPress={() => switchMode("forgot")}>
              <Text style={[styles.ghostLink, { color: PANEL.muted }]}>Forgot password?</Text>
            </TouchableOpacity>
          )}
          {(mode === "login" || mode === "register" || mode === "forgot") && (
            <TouchableOpacity onPress={() => switchMode(mode === "login" ? "register" : "login")}>
              <Text style={[styles.ghostLink, { color: PANEL.muted }]}>
                {mode === "login" ? "First time? Create an account" : "Already have an account? Sign in"}
              </Text>
            </TouchableOpacity>
          )}

          {forMirror && (
            <TouchableOpacity onPress={cancelPending}>
              <Text style={[styles.ghostLink, { color: PANEL.muted }]}>Not now, don't connect the mirror</Text>
            </TouchableOpacity>
          )}

          {(mode === "login" || mode === "register") && !forMirror && (
            <>
              <View style={[styles.divider, { backgroundColor: PANEL.line }]} />
              <TouchableOpacity onPress={continueAsGuest} activeOpacity={0.8} style={[styles.guestButton, { borderColor: PANEL.line }]}>
                <Text style={[styles.guestText, { color: colors.brassText }]}>Continue as guest</Text>
                <Text style={[styles.guestHint, { color: PANEL.muted }]}>
                  look around first · nothing is saved to you
                </Text>
              </TouchableOpacity>
            </>
          )}
          </>
          )}
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ImageBackground
        source={require("../../assets/images/wardrobe_door.png")}
        style={StyleSheet.absoluteFillObject}
        resizeMode="cover"
      >
        <View style={[StyleSheet.absoluteFillObject, styles.doorOverlay]} />
      </ImageBackground>

      <View style={[styles.doorContent, { paddingTop: topPad + 40 }]}>
        <Text style={styles.zoraEmbossed}>ZORA</Text>
      </View>

      <View style={styles.handleArea} {...panResponder.panHandlers}>
        <Animated.View
          style={[
            styles.handleContainer,
            {
              transform: [{ translateX: swipeAnim }],
            },
          ]}
        >
          <View style={[styles.brassHandle, { backgroundColor: colors.brass }]} />
        </Animated.View>

        <Text style={styles.dragHint}>
          {Platform.OS === "web" ? "Click or drag to enter" : "Drag to enter"}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  doorOverlay: {
    backgroundColor: "rgba(13,11,8,0.3)",
  },
  interiorOverlay: {
    backgroundColor: "rgba(13,11,8,0.6)",
  },
  doorContent: {
    flex: 1,
    alignItems: "center",
  },
  zoraEmbossed: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 32, letterSpacing: 14, color: "rgba(232,201,122,0.72)" },
  handleArea: {
    position: "absolute",
    right: 48,
    top: "40%",
    alignItems: "center",
    gap: 12,
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  handleContainer: {
    alignItems: "center",
  },
  brassHandle: {
    width: 8,
    height: 80,
    borderRadius: 4,
    shadowColor: "#C9A84C",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
  },
  dragHint: { fontFamily: "SchibstedGrotesk_500Medium", fontSize: 13, letterSpacing: 0.4, color: "#F0ECE4", textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 6 },
  loginPanel: { position: "absolute", alignSelf: "center", width: width * 0.86, maxWidth: 380, borderRadius: 28, borderWidth: 1, paddingHorizontal: 26, paddingVertical: 28, gap: 16, alignItems: "center" },
  zoraLogotype: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 24, letterSpacing: 10, paddingLeft: 10 },
  panelSubtitle: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 15, marginTop: -8 },
  inputGroup: { width: "100%", gap: 10 },
  hairlineInput: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 16, height: 50, paddingHorizontal: 16, borderWidth: 1, borderRadius: 16, width: "100%" },
  feedbackText: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 17,
  },
  enterButton: { height: 50, paddingHorizontal: 20, borderRadius: 25, width: "100%", alignItems: "center", justifyContent: "center" },
  enterButtonText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 15 },
  divider: {
    height: StyleSheet.hairlineWidth,
    width: "100%",
    marginVertical: 2,
  },
  guestButton: { alignItems: "center", justifyContent: "center", gap: 4, width: "100%", minHeight: 50, borderRadius: 25, borderWidth: 1, paddingVertical: 8 },
  guestText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14 },
  guestHint: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 12,
    letterSpacing: 0.2,
    textAlign: "center",
  },
  googleButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, width: "100%", height: 50, borderRadius: 25, borderWidth: 1 },
  googleG: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 16, color: "#4285F4" },
  googleText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14 },
  orRow: { flexDirection: "row", alignItems: "center", gap: 10, width: "100%" },
  orLine: { flex: 1, height: StyleSheet.hairlineWidth },
  orText: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 12 },
  codeInput: { fontSize: 26, letterSpacing: 10, textAlign: "center", fontFamily: "SchibstedGrotesk_500Medium" },
  ghostLink: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 14, textAlign: "center", lineHeight: 20 },
});
