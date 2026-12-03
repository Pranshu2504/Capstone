import React, { useEffect, useState } from "react";
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Text,
  ScrollView,
  TextInput,
  Platform,
  Modal,
  Image,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import { useColors } from "@/hooks/useColors";
import { useImportLink, useOutfits, useWardrobe } from "@/api/hooks";
import type { ApiWardrobeItem } from "@/api/types";
import GarmentPhoto from "@/components/GarmentPhoto";
import { Arch, IconButton, ScreenHeader, Segmented } from "@/components/ui";
import { useMirror } from "@/context/MirrorContext";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import { pickImage, type PickedImage, type PickSource } from "@/utils/pickImage";
import type { ChainGarment } from "@/services/tryOnApi";
import { useTryOn } from "@/hooks/useTryOn";
import { checkTryOnService } from "@/services/tryOnApi";
import { SCREEN_WIDTH, SCREEN_HEIGHT, FLOATING_CTA_CLEARANCE } from '@/constants/layout';

const width = SCREEN_WIDTH;
const height = SCREEN_HEIGHT;

type Mode = "mirror" | "link";

/**
 * Entry to live try-on on the mirror monitor: the monitor's webcam feed goes
 * to the live try-on provider and the chosen garment appears on you.
 */
function RealtimeTryOnCard({ onPress }: { onPress: () => void }) {
  const colors = useColors();
  const mirror = useMirror();
  const linked = mirror.status === "connected" && mirror.screenOnline;
  const subtitle = linked
    ? "Pick a piece and see it on your reflection"
    : mirror.status === "unpaired"
      ? "Connect your mirror to try clothes on live"
      : "Your mirror is offline — turn the monitor on";
  return (
    <View style={styles.heroWrap}>
      <Arch style={[styles.hero, { borderColor: colors.card }]} radius={28}>
        <Image source={require("../../../assets/images/mood_powerful.png")} style={StyleSheet.absoluteFill} resizeMode="cover" />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(10,10,16,0.35)" }]} />
        <View style={styles.heroBottom}>
          <View style={[styles.heroCard, { backgroundColor: "rgba(255,255,255,0.94)" }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.realtimeTitle, { color: "#121215" }]}>{linked ? `${mirror.screenName ?? "Your mirror"} is ready` : "Live try-on"}</Text>
              <Text style={[styles.realtimeSub, { color: "#55555F" }]}>{subtitle}</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                ReactNativeHapticFeedback.trigger("impactMedium");
                onPress();
              }}
              style={[styles.heroBtn, { backgroundColor: "#121215" }]}
              accessibilityRole="button"
              accessibilityLabel={linked ? "Start live try-on" : "Connect mirror"}
            >
              <Text style={styles.heroBtnText}>{linked ? "Start" : "Connect"}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Arch>
    </View>
  );
}

export default function LensScreen() {
  const colors = useColors();
  const { data: wardrobeItems } = useWardrobe();
  const { data: savedOutfits } = useOutfits();
  const mirror = useMirror();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>("mirror");
  const [selectedOutfit, setSelectedOutfit] = useState<string[]>([]);
  const [linkUrl, setLinkUrl] = useState("");
  const importLink = useImportLink();
  const processing = importLink.isPending;
  const [imported, setImported] = useState<ApiWardrobeItem | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const showResult = Boolean(imported);
  const setShowResult = (v: boolean) => { if (!v) setImported(null); };

  // A link handed over by the Wardrobe screen's "import link".
  useEffect(() => {
    const incoming = route.params?.link as string | undefined;
    if (incoming) {
      setMode("link");
      setLinkUrl(incoming);
      navigation.setParams({ link: undefined });
    }
  }, [route.params?.link, navigation]);

  // The two images the try-on needs. The garment may arrive pre-filled from
  // the Wardrobe screen's camera button.
  const [person, setPerson] = useState<PickedImage | null>(null);
  const [garment, setGarment] = useState<PickedImage | null>(null);
  /** A whole look handed over by the stylist, fitted one layer at a time. */
  const [chain, setChain] = useState<ChainGarment[] | null>(null);
  const [serviceNote, setServiceNote] = useState<string | null>(null);

  const tryOn = useTryOn();
  const resultUrl = tryOn.job?.images[0]?.url ?? null;

  // Accept a garment handed over by the Wardrobe screen.
  useEffect(() => {
    const incoming = route.params?.garment as PickedImage | undefined;
    if (incoming) {
      setGarment(incoming);
      setChain(null);
      navigation.setParams({ garment: undefined });
    }
  }, [route.params?.garment, navigation]);

  // Or a full look handed over by the stylist.
  useEffect(() => {
    const incoming = route.params?.garments as ChainGarment[] | undefined;
    if (incoming?.length) {
      setChain(incoming);
      // Show the first layer in the garment slot so the screen is not blank.
      setGarment({ uri: incoming[0].url, name: 'garment.jpg', type: 'image/jpeg' });
      navigation.setParams({ garments: undefined });
    }
  }, [route.params?.garments, navigation]);

  // Surface an unreachable service up front rather than at submit time.
  useEffect(() => {
    let cancelled = false;
    checkTryOnService().then(({ ready, credits, detail }) => {
      if (cancelled) return;
      if (!ready) setServiceNote(detail);
      else if (credits !== null && credits <= 5) {
        setServiceNote(`Only ${credits} FASHN credits left.`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const choose = async (slot: "person" | "garment", source: PickSource) => {
    ReactNativeHapticFeedback.trigger("impactLight");
    const picked = await pickImage(source);
    if (!picked) return;

    if (slot === "person") setPerson(picked);
    else setGarment(picked);
    tryOn.reset();
  };

  const runTryOn = () => {
    if (!person || tryOn.isBusy) return;
    ReactNativeHapticFeedback.trigger("impactMedium");

    // A stylist hand-off carries several layers; each is its own prediction
    // and its own credit, so the button says how many before it spends them.
    if (chain?.length) {
      tryOn.runChain(person, chain, { mode: "performance" });
      return;
    }
    if (!garment) return;
    // performance mode keeps the try-on responsive at 1 credit per attempt.
    tryOn.run(person, garment, { category: "auto", mode: "performance" });
  };

  const canRun = Boolean(person && (garment || chain?.length)) && !tryOn.isBusy;
  const credits = chain?.length ?? 1;

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  // Real saved outfits. The four hardcoded ones referenced item ids "1".."10"
  // that stopped existing the moment the wardrobe became real, so the swatches
  // silently rendered nothing.
  const outfits = savedOutfits.map((o) => ({
    id: o.id,
    label: o.headline,
    items: o.itemDetails.map((i) => i.id),
  }));

  /** Reads the product page on the server and saves the garment to the wardrobe. */
  const processLink = async () => {
    if (!linkUrl.trim()) return;
    ReactNativeHapticFeedback.trigger("impactMedium");
    setLinkError(null);
    try {
      const item = await importLink.mutateAsync(linkUrl.trim());
      ReactNativeHapticFeedback.trigger("notificationSuccess");
      setImported(item);
      setLinkUrl("");
    } catch (err) {
      ReactNativeHapticFeedback.trigger("notificationError");
      setLinkError(err instanceof Error ? err.message : "couldn't import that link");
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad + 8 }]}>
        <ScreenHeader
          title="Mirror"
          eyebrow={mirror.status === "connected" ? (mirror.screenOnline ? `● Connected · ${mirror.screenName ?? "your mirror"}` : "Mirror offline") : "Not connected yet"}
          style={{ marginBottom: 0 }}
          right={<IconButton name="settings" accessibilityLabel="Mirror settings" onPress={() => navigation.navigate("ScreenRemote")} />}
        />
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "mirror", label: "Try on" },
            { value: "link", label: "From a link" },
          ]}
        />
      </View>

      {mode === "mirror" ? (
        <ScrollView
          style={styles.mirrorMode}
          contentContainerStyle={{ paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE }}
          showsVerticalScrollIndicator={false}
        >
          <RealtimeTryOnCard onPress={() => navigation.navigate("ScreenRemote", { live: true })} />

          {/* The generated try-on, or a placeholder until one exists. */}
          <View style={[styles.bodyCanvas, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
            {resultUrl ? (
              <Image source={{ uri: resultUrl }} style={styles.resultImage} resizeMode="contain" />
            ) : (
              <View style={styles.busyState}>
                {tryOn.isBusy ? (
                  <ActivityIndicator color={colors.brass} />
                ) : (
                  <View style={[styles.canvasIcon, { borderColor: colors.brassGlow, backgroundColor: colors.brassSubtle }]}><Feather name="eye" size={24} color={colors.brassText} /></View>
                )}
                <Text style={[styles.cameraHint, { color: colors.mutedForeground, marginTop: 12, position: "relative", bottom: 0, textAlign: "center" }]}>
                  {tryOn.isBusy
                    ? tryOn.progressLabel
                    : "Add both photos below to see yourself wearing it"}
                </Text>
              </View>
            )}
          </View>

          {/* Two input slots: the wearer, and the garment. */}
          <View style={styles.slotRow}>
            {([
              { key: "person", label: "Your photo", value: person, icon: "user" },
              { key: "garment", label: "The garment", value: garment, icon: "shopping-bag" },
            ] as const).map((slot) => (
              <View
                key={slot.key}
                style={[
                  styles.slot,
                  { borderColor: slot.value ? colors.brass : colors.hairline },
                ]}
              >
                {slot.value ? (
                  <Image source={{ uri: slot.value.uri }} style={styles.slotThumb} resizeMode="cover" />
                ) : (
                  <View style={styles.slotEmpty}>
                    <Feather name={slot.icon} size={22} color={colors.mutedForeground} />
                  </View>
                )}

                <Text style={[styles.slotLabel, { color: colors.warmWhite }]}>{slot.label}</Text>

                <View style={styles.slotActions}>
                  <TouchableOpacity
                    style={[styles.slotButton, { backgroundColor: colors.brass }]}
                    onPress={() => choose(slot.key, "camera")}
                  >
                    <Feather name="camera" size={13} color={colors.onBrass} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.slotButton,
                      {
                        backgroundColor: colors.surface,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: colors.border,
                      },
                    ]}
                    onPress={() => choose(slot.key, "gallery")}
                  >
                    <Feather name="image" size={13} color={colors.mutedForeground} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>

          {(tryOn.error || serviceNote) && (
            <View style={[styles.noticeBox, { backgroundColor: colors.secondary }]}>
              <Feather
                name={tryOn.error ? "alert-circle" : "info"}
                size={13}
                color={tryOn.error ? colors.danger : colors.mutedForeground}
              />
              <Text style={[styles.noticeText, { color: colors.text }]}>
                {tryOn.error ?? serviceNote}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[
              styles.tryLinkButton,
              {
                marginHorizontal: 20,
                backgroundColor: canRun ? colors.brass : colors.card,
                borderColor: canRun ? colors.brass : colors.hairline,
              },
            ]}
            onPress={runTryOn}
            disabled={!canRun}
          >
            <Text
              style={[styles.tryLinkText, { color: canRun ? colors.onBrass : colors.mutedForeground }]}
            >
              {tryOn.isBusy
                ? tryOn.progressLabel || "Working…"
                : resultUrl
                  ? "Try again"
                  : credits > 1
                    ? `Try the look on · ${credits} credits`
                    : "Try it on"}
            </Text>
          </TouchableOpacity>

          {!!outfits.length && (
          <View style={styles.outfitFilmStrip}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filmStripContent}
            >
              {outfits.map((outfit) => {
                const isActive = JSON.stringify(outfit.items) === JSON.stringify(selectedOutfit);
                return (
                  <TouchableOpacity
                    key={outfit.id}
                    onPress={() => {
                      ReactNativeHapticFeedback.trigger("impactLight");
                      setSelectedOutfit(isActive ? [] : outfit.items);
                    }}
                    style={[
                      styles.filmCard,
                      {
                        backgroundColor: colors.card,
                        borderColor: isActive ? colors.brass : colors.border,
                        borderWidth: isActive ? 2 : StyleSheet.hairlineWidth,
                      },
                    ]}
                  >
                    <View style={styles.filmCardSwatches}>
                      {outfit.items.slice(0, 3).map((itemId) => {
                        const item = wardrobeItems.find((i) => i.id === itemId);
                        return item ? (
                          <View
                            key={itemId}
                            style={[styles.filmSwatch, { backgroundColor: item.color }]}
                          />
                        ) : null;
                      })}
                    </View>
                    <Text style={[styles.filmLabel, { color: colors.warmWhite }]} numberOfLines={2}>
                      {outfit.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
          )}
        </ScrollView>
      ) : (
        <View style={[styles.linkMode, { paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE }]}>
          <Text style={[styles.linkTitle, { color: colors.warmWhite }]}>
            Paste a link to try it on
          </Text>
          <Text style={[styles.linkSub, { color: colors.mutedForeground }]}>
            Works with Myntra, Zara, H&M, ASOS, Uniqlo and more
          </Text>

          <View style={[styles.urlBar, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
            <Feather name="link" size={16} color={colors.mutedForeground} />
            <TextInput
              style={[styles.urlInput, { color: colors.warmWhite }]}
              placeholder="https://..."
              placeholderTextColor={colors.mutedForeground}
              value={linkUrl}
              onChangeText={setLinkUrl}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {linkUrl.length > 0 && (
              <TouchableOpacity onPress={() => setLinkUrl("")}>
                <Feather name="x" size={14} color={colors.mutedForeground} />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[
              styles.tryLinkButton,
              {
                backgroundColor: linkUrl.trim() ? colors.brass : colors.card,
                borderColor: linkUrl.trim() ? colors.brass : colors.border,
              },
            ]}
            onPress={processLink}
            disabled={!linkUrl.trim() || processing}
          >
            {processing ? (
              <Text style={[styles.tryLinkText, { color: colors.onBrass }]}>Reading the page…</Text>
            ) : (
              <Text
                style={[
                  styles.tryLinkText,
                  { color: linkUrl.trim() ? colors.onBrass : colors.mutedForeground },
                ]}
              >
                Import and try on
              </Text>
            )}
          </TouchableOpacity>

          <View style={[styles.processingVisual, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
            {processing ? (
              <View style={styles.processingAnimation}>
                <View style={[styles.processingDot, { backgroundColor: colors.brass }]} />
                <Text style={[styles.processingText, { color: colors.mutedForeground }]}>
                  Reading the product page…
                </Text>
              </View>
            ) : (
              <View style={styles.emptyLensState}>
                <Feather name={linkError ? "alert-circle" : "link-2"} size={32} color={linkError ? colors.danger : colors.mutedForeground} />
                <Text style={[styles.emptyLensText, { color: linkError ? colors.danger : colors.mutedForeground, textAlign: "center", paddingHorizontal: 20 }]}>
                  {linkError ?? "The garment is added to your wardrobe, ready to try on"}
                </Text>
              </View>
            )}
          </View>
        </View>
      )}

      <Modal visible={showResult} transparent animationType="slide">
        <TouchableOpacity
          style={styles.resultBackdrop}
          activeOpacity={1}
          onPress={() => setShowResult(false)}
        />
        <View style={[styles.resultSheet, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <View style={styles.sheetHandle} />
          <Text style={[styles.resultTitle, { color: colors.warmWhite }]}>Added to your wardrobe</Text>
          {imported && (
            <View style={[styles.resultItem, { borderColor: colors.border }]}>
              <GarmentPhoto uri={imported.image} color={imported.color} label={imported.colorName} style={{ width: 64, height: 76, borderRadius: 8 }} iconSize={14} />
              <View style={styles.resultInfo}>
                <Text style={[styles.resultItemName, { color: colors.warmWhite }]} numberOfLines={2}>{imported.name}</Text>
                <Text style={[styles.resultItemSub, { color: colors.mutedForeground }]}>
                  {imported.category} · {imported.colorName} · saved to your wardrobe
                </Text>
              </View>
            </View>
          )}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TouchableOpacity
              style={[styles.saveButton, { flex: 1, backgroundColor: "transparent", borderWidth: 1, borderColor: colors.hairline }]}
              onPress={() => {
                const id = imported?.id;
                setShowResult(false);
                if (id) navigation.navigate("ClothingCategory", { itemId: id });
              }}
            >
              <Text style={[styles.saveButtonText, { color: colors.text }]}>See details</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveButton, { flex: 1, backgroundColor: colors.brass }]}
              onPress={() => {
                setShowResult(false);
                navigation.navigate("ScreenRemote", { live: true });
              }}
            >
              <Text style={[styles.saveButtonText, { color: colors.onBrass }]}>Try on the mirror</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  heroWrap: { marginHorizontal: 20, marginTop: 2, marginBottom: 18 },
  hero: { height: 330, borderWidth: 6 },
  heroBottom: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  heroCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, padding: 12, paddingLeft: 16 },
  heroBtn: { height: 44, borderRadius: 22, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  heroBtnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14, color: '#FFFFFF' },
  realtimeCard: { flexDirection: "row", alignItems: "center", gap: 14, marginHorizontal: 20, marginTop: 2, marginBottom: 14, padding: 16, borderRadius: 20, borderWidth: 1 },
  realtimeIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  realtimeTitle: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 15 },
  realtimeDot: { width: 7, height: 7, borderRadius: 4 },
  realtimeSub: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 12, lineHeight: 17, marginTop: 2 },
  container: {
    flex: 1,
  },
  header: { paddingHorizontal: 20, paddingBottom: 16, gap: 14 },
  screenTitle: {
    fontFamily: "SchibstedGrotesk_800ExtraBold",
    fontSize: 22,
    letterSpacing: -0.3,
  },
  modeSwitcher: {
    flexDirection: "row",
    borderRadius: 20,
    padding: 3,
    alignSelf: "flex-start",
  },
  modeTab: {
    paddingVertical: 7,
    paddingHorizontal: 18,
    borderRadius: 17,
  },
  modeTabText: {
    fontFamily: "SchibstedGrotesk_500Medium",
    fontSize: 13,
    letterSpacing: 0.5,
  },
  canvasIcon: { width: 56, height: 56, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  mirrorMode: {
    flex: 1,
    gap: 0,
  },
  bodyCanvas: { height: Math.min(height * 0.3, 300), alignItems: "center", justifyContent: "center", marginHorizontal: 20, borderRadius: 24, borderWidth: 1, position: "relative", overflow: "hidden" },
  resultImage: {
    width: "100%",
    height: "100%",
  },
  busyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  slotRow: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  slot: { flex: 1, borderRadius: 20, borderWidth: 1.5, borderStyle: "dashed", padding: 12, alignItems: "center", gap: 8 },
  slotThumb: { width: "100%", height: 96, borderRadius: 12 },
  slotEmpty: {
    width: "100%",
    height: 92,
    alignItems: "center",
    justifyContent: "center",
  },
  slotLabel: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14 },
  slotActions: {
    flexDirection: "row",
    gap: 8,
  },
  slotButton: { width: 40, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  noticeBox: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 20, marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14 },
  noticeText: { flex: 1, fontFamily: "SchibstedGrotesk_400Regular", fontSize: 13, lineHeight: 18 },
  bodyOutline: {
    alignItems: "center",
    gap: 4,
  },
  bodyHead: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
  },
  bodyTorso: {
    width: 90,
    height: 120,
    borderRadius: 8,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  garmentOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  tryOnLabel: {
    fontFamily: "SchibstedGrotesk_500Medium",
    fontSize: 12,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  bodyLegs: {
    flexDirection: "row",
    gap: 6,
  },
  bodyLeg: {
    width: 38,
    height: 80,
    borderRadius: 4,
    borderWidth: 1,
  },
  trackingLine: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1.5,
    borderRadius: 8,
    opacity: 0.3,
  },
  cameraHint: { position: "absolute", bottom: 16, fontFamily: "SchibstedGrotesk_400Regular", fontSize: 13, lineHeight: 18 },
  outfitFilmStrip: {
    height: 120,
    justifyContent: "center",
  },
  filmStripContent: {
    paddingHorizontal: 20,
    gap: 10,
    alignItems: "center",
  },
  filmCard: { width: 124, minHeight: 92, borderRadius: 16, padding: 12, gap: 10 },
  filmCardSwatches: {
    flexDirection: "row",
    gap: 4,
  },
  filmSwatch: { width: 22, height: 22, borderRadius: 11 },
  filmLabel: { fontFamily: "SchibstedGrotesk_500Medium", fontSize: 13, lineHeight: 17 },
  interactionLayer: {
    position: "absolute",
    right: 24,
    alignItems: "center",
  },
  linkMode: { flex: 1, paddingHorizontal: 20, gap: 14, paddingTop: 4 },
  linkTitle: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 24, lineHeight: 30 },
  linkSub: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    lineHeight: 19,
  },
  urlBar: { flexDirection: "row", alignItems: "center", gap: 12, height: 54, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1 },
  urlInput: { flex: 1, fontFamily: "SchibstedGrotesk_400Regular", fontSize: 16 },
  tryLinkButton: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", borderWidth: 1, marginTop: 12 },
  tryLinkText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 15 },
  processingVisual: { flex: 1, borderRadius: 24, borderWidth: 1, alignItems: "center", justifyContent: "center", minHeight: 200 },
  processingAnimation: {
    alignItems: "center",
    gap: 14,
  },
  processingDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  processingText: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    letterSpacing: 0.5,
  },
  emptyLensState: {
    alignItems: "center",
    gap: 12,
  },
  emptyLensText: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 13,
    textAlign: "center",
    maxWidth: 200,
    lineHeight: 18,
  },
  resultBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  resultSheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, padding: 24, gap: 18 },
  sheetHandle: {
    width: 36,
    height: 3,
    backgroundColor: "rgba(201,168,76,0.3)",
    borderRadius: 2,
    alignSelf: "center",
  },
  resultTitle: {
    fontFamily: "SchibstedGrotesk_800ExtraBold",
    fontSize: 20,
  },
  resultItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  resultSwatch: {
    width: 50,
    height: 60,
    borderRadius: 4,
  },
  resultInfo: {
    flex: 1,
  },
  resultItemName: {
    fontFamily: "SchibstedGrotesk_500Medium",
    fontSize: 14,
  },
  resultItemSub: {
    fontFamily: "SchibstedGrotesk_400Regular",
    fontSize: 12,
  },
  resultActions: {
    flexDirection: "row",
    gap: 8,
  },
  resultAction: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  saveButton: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  saveButtonText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14 },
});
