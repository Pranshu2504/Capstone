import React, { useState, useEffect } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Text,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import { useColors } from "@/hooks/useColors";
import { useAmbient, useOutfitToday, useWearItem } from "@/api/hooks";
import GarmentPhoto from "@/components/GarmentPhoto";
import { useMirror } from "@/context/MirrorContext";
import { SCREEN_WIDTH, FLOATING_CTA_CLEARANCE } from '@/constants/layout';

const width = SCREEN_WIDTH;

export default function MirrorScreen() {
  const colors = useColors();
  const { data: outfitToday } = useOutfitToday();
  const navigation = useNavigation<any>();
  const mirrorLink = useMirror();
  const insets = useSafeAreaInsets();

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const [currentTime, setCurrentTime] = useState(new Date());
  const { data: ambient } = useAmbient();
  const { isLoading: outfitLoading, isError: outfitError, refetch } = useOutfitToday();
  const wear = useWearItem();
  const [wornNote, setWornNote] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const weatherText = ambient
    ? `${ambient.city ? `${ambient.city.toLowerCase()} · ` : ""}${ambient.temperature}° ${ambient.label.toLowerCase()}`
    : "";

  /** "Wear this" counts a wear on every piece in the look. */
  const wearLook = async () => {
    if (!outfitToday?.itemDetails.length) return;
    ReactNativeHapticFeedback.trigger("impactMedium");
    try {
      for (const item of outfitToday.itemDetails) await wear.mutateAsync(item.id);
      setWornNote(`logged — ${outfitToday.itemDetails.length} piece${outfitToday.itemDetails.length === 1 ? "" : "s"} worn today`);
    } catch (err) {
      setWornNote(err instanceof Error ? err.message : "could not log that");
    }
  };

  const timeStr = currentTime.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  const dateStr = currentTime.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  return (
    <>
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={[
          styles.content,
          { paddingTop: topPad + 16, paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Masthead ── */}
        <View style={styles.masthead}>
          <View style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
            <Text style={[styles.mastheadTime, { color: colors.warmWhite }]}>{timeStr}</Text>
            <Text style={[styles.mastheadDate, { color: colors.brass }]}>{dateStr}</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text style={[styles.mastheadWeather, { color: colors.mutedForeground }]}>
              {weatherText}
            </Text>
            <TouchableOpacity
              accessibilityLabel="Control the mirror screen"
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: "#141414",
                borderWidth: 0.5,
                borderColor: mirrorLink.status === "connected" && mirrorLink.screenOnline ? colors.brass : "#2A1E0A",
                alignItems: "center",
                justifyContent: "center",
              }}
              onPress={() => navigation.navigate("ScreenRemote")}
            >
              <Feather name="monitor" size={14} color={colors.brass} />
            </TouchableOpacity>
            <TouchableOpacity
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: "#141414",
                borderWidth: 0.5,
                borderColor: "#2A1E0A",
                alignItems: "center",
                justifyContent: "center",
              }}
              onPress={() => navigation.navigate("Identity")}
            >
              <Feather name="user" size={14} color={colors.brass} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Today's look: the real garments, from the outfit saved for today ── */}
        {outfitToday ? (
          <View style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.heroGrid}>
              {outfitToday.itemDetails.slice(0, 4).map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.heroCell}
                  activeOpacity={0.85}
                  onPress={() => navigation.navigate("ClothingCategory", { itemId: item.id })}
                >
                  <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={styles.heroPhoto} />
                  <Text style={[styles.heroItemName, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                </TouchableOpacity>
              ))}
              {!outfitToday.itemDetails.length && (
                <Text style={[styles.heroSubhead, { color: colors.mutedForeground }]}>no pieces in this look</Text>
              )}
            </View>
            <View style={styles.heroContent}>
              <Text style={[styles.heroEyebrow, { color: colors.brass }]}>today's look</Text>
              <Text style={[styles.heroHeadline, { color: colors.warmWhite }]}>{outfitToday.headline}</Text>
              {!!outfitToday.subhead && (
                <Text style={[styles.heroSubhead, { color: colors.mutedForeground }]}>{outfitToday.subhead}</Text>
              )}
              <View style={styles.heroCTARow}>
                <TouchableOpacity
                  style={[styles.heroCTASolid, { backgroundColor: colors.brass, opacity: wear.isPending ? 0.6 : 1 }]}
                  onPress={wearLook}
                  disabled={wear.isPending || !outfitToday.itemDetails.length}
                >
                  <Text style={[styles.heroCTAText, { color: colors.charcoal }]}>
                    {wear.isPending ? "logging…" : "wear this"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.heroCTAOutline, { borderColor: colors.brass }]}
                  onPress={() => navigation.navigate("ScreenRemote", { live: true })}
                >
                  <Feather name="monitor" size={12} color={colors.brass} />
                  <Text style={[styles.heroCTAText, { color: colors.brass }]}>on the mirror</Text>
                </TouchableOpacity>
              </View>
              {!!wornNote && <Text style={[styles.heroNote, { color: colors.mutedForeground }]}>{wornNote}</Text>}
            </View>
          </View>
        ) : (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {outfitLoading ? (
              <ActivityIndicator color={colors.brass} />
            ) : outfitError ? (
              <>
                <Feather name="wifi-off" size={20} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.warmWhite }]}>couldn't reach ZORA</Text>
                <TouchableOpacity onPress={() => refetch()}>
                  <Text style={[styles.emptyLink, { color: colors.brass }]}>try again</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Feather name="sun" size={20} color={colors.brass} />
                <Text style={[styles.emptyTitle, { color: colors.warmWhite }]}>no look for today yet</Text>
                <Text style={[styles.emptySub, { color: colors.mutedForeground }]}>
                  answer a few questions below and ZORA builds one from your wardrobe
                </Text>
              </>
            )}
          </View>
        )}

        {/* ── The main ask: let ZORA assemble today's outfit ── */}
        <TouchableOpacity
          style={[styles.stylistCTA, { borderColor: colors.brass, backgroundColor: colors.card }]}
          activeOpacity={0.85}
          onPress={() => {
            ReactNativeHapticFeedback.trigger("impactMedium");
            navigation.navigate("Stylist");
          }}
        >
          <View style={[styles.stylistIcon, { backgroundColor: colors.brassSubtle }]}>
            <Feather name="feather" size={16} color={colors.brass} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.stylistCTATitle, { color: colors.warmWhite }]}>
              what should I wear today?
            </Text>
            <Text style={[styles.stylistCTASub, { color: colors.mutedForeground }]}>
              a few questions, then a look built from your wardrobe
            </Text>
          </View>
          <Feather name="arrow-right" size={16} color={colors.brass} />
        </TouchableOpacity>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    gap: 20,
    paddingHorizontal: 20,
  },
  masthead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 4,
  },
  mastheadTime: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
  },
  mastheadDate: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    letterSpacing: 0.5,
  },
  mastheadWeather: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
  },
  heroCard: {
    borderRadius: 8,
    overflow: "hidden",
    borderWidth: 1,
  },
  heroGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    padding: 14,
    paddingBottom: 0,
  },
  heroCell: { width: "47%", flexGrow: 1, gap: 6 },
  heroPhoto: { width: "100%", aspectRatio: 0.85, borderRadius: 6 },
  heroItemName: { fontFamily: "Inter_400Regular", fontSize: 11, textTransform: "lowercase" },
  heroEyebrow: { fontFamily: "Inter_500Medium", fontSize: 10, letterSpacing: 2, textTransform: "uppercase" },
  heroCTAOutline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1,
  },
  heroNote: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 8 },
  emptyCard: {
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 36,
    paddingHorizontal: 24,
    minHeight: 180,
  },
  emptyTitle: { fontFamily: "PlayfairDisplay_700Bold", fontSize: 18 },
  emptySub: { fontFamily: "Inter_400Regular", fontSize: 12, textAlign: "center", lineHeight: 17 },
  emptyLink: { fontFamily: "Inter_500Medium", fontSize: 12, letterSpacing: 1 },
  heroContent: {
    padding: 20,
    gap: 6,
  },
  heroHeadline: {
    fontFamily: "PlayfairDisplay_700Bold",
    fontSize: 24,
    letterSpacing: -0.5,
  },
  heroSubhead: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    letterSpacing: 0.3,
    marginBottom: 12,
  },
  heroCTARow: {
    flexDirection: "row",
    gap: 10,
  },
  heroCTASolid: {
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: 20,
  },
  heroCTAText: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },

  // ── Pulse styles ──
  stylistCTA: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 16,
    paddingHorizontal: 16,
    marginTop: 20,
  },
  stylistIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  stylistCTATitle: {
    fontFamily: "PlayfairDisplay_700Bold",
    fontSize: 16,
    letterSpacing: -0.2,
  },
  stylistCTASub: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    lineHeight: 16,
    marginTop: 3,
  },
});
