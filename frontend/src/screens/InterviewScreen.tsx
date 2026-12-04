import React, { useEffect, useState, useRef } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Text,
  TextInput,
  ScrollView,
  Animated,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import { useColors } from "@/hooks/useColors";
import { INTERVIEW_QUESTIONS } from "@/constants/interview";
import { useUpdateProfile, useUser } from "@/api/hooks";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import { SCREEN_WIDTH } from '@/constants/layout';

const width = SCREEN_WIDTH;

export default function InterviewScreen() {
  const colors = useColors();
  const updateProfile = useUpdateProfile();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  /** Right after sign-up (then "done" opens the app) vs. editing from Profile (then it goes back). */
  const onboarding = Boolean(route.params?.onboarding) || !navigation.canGoBack();
  const { data: user } = useUser();

  const [step, setStep] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const prefilled = useRef(false);
  const [selections, setSelections] = useState<Record<number, string[]>>({});
  const [brandText, setBrandText] = useState("");
  const [showEnd, setShowEnd] = useState(false);

  const fadeAnim = useRef(new Animated.Value(1)).current;

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  // Clamped so an out-of-range step can never blank the screen mid-flow.
  const currentQ = INTERVIEW_QUESTIONS[Math.min(step, INTERVIEW_QUESTIONS.length - 1)];

  // "Your style DNA" is built entirely from this session's answers — not
  // whatever profile happened to be loaded — so it's correct offline and
  // right after a fresh sign-up alike.
  const moodQuestion = INTERVIEW_QUESTIONS.find((q) => q.type === "tiles");
  const paletteQuestion = INTERVIEW_QUESTIONS.find((q) => q.type === "palette");
  const moodKeywords = moodQuestion ? selections[moodQuestion.id] ?? [] : [];
  const paletteColors = paletteQuestion
    ? (selections[paletteQuestion.id] ?? []).flatMap((label) => {
        const opt = paletteQuestion.options?.find((o) => o.label === label);
        return opt && "color" in opt ? [opt.color as string] : [];
      })
    : [];

  const iconsQuestion = INTERVIEW_QUESTIONS.find((q) => q.type === "icons");
  const lifestyle = iconsQuestion ? selections[iconsQuestion.id] ?? [] : [];

  // Editing an existing profile starts from what is saved.
  useEffect(() => {
    if (!user || prefilled.current) return;
    prefilled.current = true;
    const next: Record<number, string[]> = {};
    if (moodQuestion) next[moodQuestion.id] = user.moodKeywords.filter((k) => moodQuestion.options?.some((o) => o.label === k));
    if (paletteQuestion) {
      next[paletteQuestion.id] = (paletteQuestion.options ?? [])
        .filter((o) => "color" in o && user.palette.some((hex) => hex.toLowerCase() === String(o.color).toLowerCase()))
        .map((o) => o.label);
    }
    if (iconsQuestion) next[iconsQuestion.id] = (user.lifestyle ?? []).filter((k) => iconsQuestion.options?.some((o) => o.label === k));
    setSelections(next);
    setBrandText(user.favoritesBrand ?? "");
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const animateTransition = (next: () => void) => {
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 250, useNativeDriver: true }),
    ]).start(() => {
      next();
      Animated.timing(fadeAnim, { toValue: 1, duration: 350, useNativeDriver: true }).start();
    });
  };

  const toggleSelection = (qId: number, value: string) => {
    ReactNativeHapticFeedback.trigger("impactLight");
    const current = selections[qId] || [];
    const exists = current.includes(value);
    setSelections({
      ...selections,
      [qId]: exists ? current.filter((v) => v !== value) : [...current, value],
    });
  };

  /** Straight into the app. The interview only tunes recommendations, so
   *  refusing it should cost nothing but a less personal first suggestion. */
  const enterWardrobe = () => {
    ReactNativeHapticFeedback.trigger("impactLight");
    if (onboarding) navigation.reset({ index: 0, routes: [{ name: "Main" }] });
    else navigation.goBack();
  };

  const goNext = () => {
    if (step < INTERVIEW_QUESTIONS.length - 1) {
      animateTransition(() => setStep(step + 1));
    } else {
      void save();
    }
  };

  /** Saved on the profile before anything says it is. */
  const save = async () => {
    setSaveError(null);
    try {
      await updateProfile.mutateAsync({
        moodKeywords,
        palette: paletteColors,
        lifestyle,
        favoritesBrand: brandText.trim() || null,
      });
      ReactNativeHapticFeedback.trigger("notificationSuccess");
      animateTransition(() => setShowEnd(true));
    } catch (err) {
      ReactNativeHapticFeedback.trigger("notificationError");
      setSaveError(err instanceof Error ? err.message : "could not save your profile");
    }
  };

  if (showEnd) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: colors.background, paddingTop: topPad + 40, paddingBottom: bottomPad + 20 },
        ]}
      >
        <Animated.View style={[styles.endCard, { opacity: fadeAnim }]}>
          <Text style={[styles.endTitle, { color: colors.brassText }]}>Your style DNA</Text>
          <Text style={[styles.endSub, { color: colors.warmWhite }]}>Is ready</Text>

          <View style={styles.paletteRow}>
            {paletteColors.map((c, i) => (
              <View key={i} style={[styles.paletteDot, { backgroundColor: c }]} />
            ))}
          </View>

          <View style={styles.keywordsRow}>
            {moodKeywords.map((k) => (
              <View key={k} style={[styles.keywordChip, { borderColor: colors.brass }]}>
                <Text style={[styles.keywordText, { color: colors.brassText }]}>{k}</Text>
              </View>
            ))}
          </View>

          <Text style={[styles.dnaCaption, { color: colors.mutedForeground }]}>
            saved to your profile. ZORA uses it for every look it builds. You can change it any time from Profile.
          </Text>

          <TouchableOpacity
            style={[styles.enterBtn, { backgroundColor: colors.brass }]}
            onPress={enterWardrobe}
            activeOpacity={0.8}
          >
            <Text style={[styles.enterBtnText, { color: colors.onBrass }]}>{onboarding ? "Enter the wardrobe" : "Done"}</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.background, paddingTop: topPad + 20, paddingBottom: bottomPad + 16 },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.interviewLabel, { color: colors.brassText }]}>{onboarding ? "Set up your profile" : "Your style profile"}</Text>
        <View style={styles.headerRight}>
          <Text style={[styles.stepLabel, { color: colors.mutedForeground }]}>
            {step + 1} / {INTERVIEW_QUESTIONS.length}
          </Text>
          <TouchableOpacity onPress={enterWardrobe} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Text style={[styles.skipLink, { color: colors.mutedForeground }]}>Skip</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.progressBar}>
        {INTERVIEW_QUESTIONS.map((_, i) => (
          <View
            key={i}
            style={[
              styles.progressDot,
              {
                backgroundColor: i <= step ? colors.brass : colors.hairline,
                width: i === step ? 24 : 8,
              },
            ]}
          />
        ))}
      </View>

      <Animated.View style={[styles.questionArea, { opacity: fadeAnim }]}>
        <Text style={[styles.questionText, { color: colors.warmWhite }]}>
          {currentQ.question}
        </Text>

        {currentQ.type === "tiles" && (
          <View style={styles.tilesGrid}>
            {currentQ.options?.map((opt) => {
              const isSelected = (selections[currentQ.id] || []).includes(opt.label);
              return (
                <TouchableOpacity
                  key={opt.label}
                  onPress={() => toggleSelection(currentQ.id, opt.label)}
                  activeOpacity={0.8}
                  style={[
                    styles.tile,
                    {
                      backgroundColor: 'color' in opt ? opt.color : "transparent",
                      borderColor: isSelected ? colors.brass : "transparent",
                      borderWidth: isSelected ? 2 : 0,
                    },
                  ]}
                >
                  {isSelected && (
                    <View style={[styles.tileOverlay]} />
                  )}
                  <Text style={styles.tileLabel}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {currentQ.type === "palette" && (
          <View style={styles.paletteGrid}>
            {currentQ.options?.map((opt) => {
              const isSelected = (selections[currentQ.id] || []).includes(opt.label);
              return (
                <TouchableOpacity
                  key={opt.label}
                  onPress={() => toggleSelection(currentQ.id, opt.label)}
                  activeOpacity={0.8}
                  style={[
                    styles.colorBlob,
                    {
                      backgroundColor: 'color' in opt ? opt.color : "#000",
                      transform: [{ scale: isSelected ? 1.15 : 1 }],
                      borderWidth: isSelected ? 2 : 0,
                      borderColor: colors.brass,
                    },
                  ]}
                />
              );
            })}
          </View>
        )}

        {currentQ.type === "icons" && (
          <View style={styles.iconsGrid}>
            {currentQ.options?.map((opt) => {
              const isSelected = (selections[currentQ.id] || []).includes(opt.label);
              return (
                <TouchableOpacity
                  key={opt.label}
                  onPress={() => toggleSelection(currentQ.id, opt.label)}
                  activeOpacity={0.8}
                  style={[
                    styles.iconTile,
                    {
                      backgroundColor: isSelected ? colors.brass : colors.surface,
                      borderColor: isSelected ? colors.brass : colors.hairline,
                    },
                  ]}
                >
                  <Feather
                    name={('icon' in opt ? opt.icon : "help-circle") as any}
                    size={22}
                    color={isSelected ? colors.onBrass : colors.mutedForeground}
                  />
                  <Text
                    style={[
                      styles.iconLabel,
                      { color: isSelected ? colors.onBrass : colors.mutedForeground },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {currentQ.type === "text" && (
          <View style={styles.textInputArea}>
            <TextInput
              style={[
                styles.brandInput,
                { color: colors.text, borderBottomColor: colors.hairline },
              ]}
              placeholder="Type a brand..."
              placeholderTextColor={colors.mutedForeground}
              value={brandText}
              onChangeText={setBrandText}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.brandChips}>
              {currentQ.brands?.map((b) => (
                <TouchableOpacity
                  key={b}
                  onPress={() => {
                    ReactNativeHapticFeedback.trigger("impactLight");
                    setBrandText(b);
                  }}
                  style={[styles.brandChip, { borderColor: colors.hairline, backgroundColor: colors.card }]}
                >
                  <Text style={[styles.brandChipText, { color: colors.mutedForeground }]}>{b}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}
      </Animated.View>

      {!!saveError && (
        <Text style={{ color: colors.destructive, fontFamily: "SchibstedGrotesk_500Medium", fontSize: 12, textAlign: "center", marginBottom: 10 }}>
          {saveError} . Tap finish to try again
        </Text>
      )}
      <TouchableOpacity
        onPress={goNext}
        disabled={updateProfile.isPending}
        style={[styles.nextButton, { backgroundColor: colors.brass, opacity: updateProfile.isPending ? 0.6 : 1 }]}
        activeOpacity={0.8}
      >
        <Text style={[styles.nextButtonText, { color: colors.onBrass }]}>
          {step < INTERVIEW_QUESTIONS.length - 1 ? "Continue" : updateProfile.isPending ? "Saving…" : "Finish"}
        </Text>
        <Feather name="arrow-right" size={16} color={colors.onBrass} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 24,
    gap: 24,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  interviewLabel: {
    fontFamily: "SchibstedGrotesk_800ExtraBold",
    fontSize: 16,
    letterSpacing: 0.2,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  skipLink: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    letterSpacing: 0.2,
    textDecorationLine: "underline",
  },
  stepLabel: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    letterSpacing: 0.2,
  },
  progressBar: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
  },
  progressDot: {
    height: 3,
    borderRadius: 2,
  },
  questionArea: {
    flex: 1,
    gap: 28,
  },
  questionText: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 30, lineHeight: 37, letterSpacing: -0.4 },
  tilesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  tile: { width: (width - 60) / 2, height: 124, borderRadius: 20, justifyContent: "flex-end", padding: 14, overflow: "hidden" },
  tileOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(201,168,76,0.15)",
  },
  tileLabel: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 15, color: "#F5EDD6", textShadowColor: "rgba(0,0,0,0.5)", textShadowRadius: 4 },
  paletteGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 16,
    paddingVertical: 8,
  },
  colorBlob: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  iconsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  iconTile: {
    width: (width - 72) / 3,
    height: 80,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
  },
  iconLabel: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 12,
    letterSpacing: 0.2,
  },
  textInputArea: {
    gap: 20,
  },
  brandInput: {
    fontFamily: "SchibstedGrotesk_800ExtraBold",
    fontSize: 24,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandChips: {
    flexGrow: 0,
  },
  brandChip: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    marginRight: 8,
  },
  brandChipText: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    letterSpacing: 0.5,
  },
  nextButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    borderRadius: 24,
    gap: 8,
  },
  nextButtonText: {
    fontFamily: "SchibstedGrotesk_500Medium",
    fontSize: 13,
    letterSpacing: 0.2,
  },
  endCard: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
    paddingHorizontal: 8,
  },
  endTitle: {
    fontFamily: "SchibstedGrotesk_800ExtraBold",
    fontSize: 16,
    letterSpacing: 0.2,
  },
  endSub: {
    fontFamily: "SchibstedGrotesk_800ExtraBold",
    fontSize: 42,
    letterSpacing: -1,
  },
  paletteRow: {
    flexDirection: "row",
    gap: 12,
  },
  paletteDot: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  keywordsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    justifyContent: "center",
  },
  keywordChip: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
  },
  keywordText: {
    fontFamily: "SchibstedGrotesk_500Medium",
    fontSize: 12,
    letterSpacing: 0.2,
  },
  dnaCaption: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 20,
    paddingHorizontal: 20,
  },
  enterBtn: {
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius: 24,
    marginTop: 8,
  },
  enterBtnText: {
    fontFamily: "SchibstedGrotesk_500Medium",
    fontSize: 13,
    letterSpacing: 0.2,
  },
});
