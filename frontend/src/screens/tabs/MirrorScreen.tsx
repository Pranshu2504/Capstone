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
import { useAmbient, useCalendar, useOutfitToday, useRecommendFeed, useWearItem } from "@/api/hooks";
import { Card, IconButton, ScreenHeader, SectionHeader, type } from "@/components/ui";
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
  // Top recommendation for today (cached; the full list lives on the Recommend screen).
  const feed = useRecommendFeed({ weather: ambient ? { tempC: ambient.temperature, summary: ambient.label } : null, enabled: !!ambient });
  const topPick = feed.data?.looks[0];
  const { isLoading: outfitLoading, isError: outfitError, refetch } = useOutfitToday();
  const wear = useWearItem();
  const [wornNote, setWornNote] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const weatherText = ambient
    ? `${ambient.city ? `${ambient.city} ` : ""}${ambient.temperature}° ${ambient.label.toLowerCase()}`
    : "";

  /** "Wear this" counts a wear on every piece in the look. */
  const wearLook = async () => {
    if (!outfitToday?.itemDetails.length) return;
    ReactNativeHapticFeedback.trigger("impactMedium");
    try {
      for (const item of outfitToday.itemDetails) await wear.mutateAsync(item.id);
      setWornNote(`Logged — ${outfitToday.itemDetails.length} piece${outfitToday.itemDetails.length === 1 ? "" : "s"} worn today`);
    } catch (err) {
      setWornNote(err instanceof Error ? err.message : "could not log that");
    }
  };

  const hour = currentTime.getHours();
  const greeting = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateStr = currentTime.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const mirrorOn = mirrorLink.status === "connected" && mirrorLink.screenOnline;

  // The next few planned days, from the real calendar.
  const { data: calendar } = useCalendar();
  const todayKey = new Date(currentTime.getFullYear(), currentTime.getMonth(), currentTime.getDate()).getTime();
  const upcoming = [...calendar.days]
    .filter((d) => new Date(d.date).setHours(0, 0, 0, 0) >= todayKey)
    .sort((a, b) => +new Date(a.date) - +new Date(b.date))
    .slice(0, 6);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, { paddingTop: topPad + 8, paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE }]}
      showsVerticalScrollIndicator={false}
    >
      <ScreenHeader
        eyebrow={[dateStr, weatherText].filter(Boolean).join(" · ")}
        title={greeting}
        style={{ marginBottom: 0 }}
        right={
          <>
            <IconButton
              name="monitor"
              dot={mirrorOn}
              accessibilityLabel={mirrorOn ? "Mirror connected" : "Connect the mirror"}
              onPress={() => navigation.navigate("ScreenRemote")}
            />
            <IconButton name="user" accessibilityLabel="Profile" onPress={() => navigation.navigate("Identity")} />
          </>
        }
      />

      {/* ── Today's look: the real garments, from the outfit saved for today ── */}
      {outfitToday ? (
        <Card padded={false} style={styles.lookCard}>
          <View style={styles.lookGrid}>
            {outfitToday.itemDetails.slice(0, 4).map((item) => (
              <TouchableOpacity
                key={item.id}
                style={styles.lookCell}
                activeOpacity={0.85}
                accessibilityLabel={item.name}
                onPress={() => navigation.navigate("ClothingCategory", { itemId: item.id })}
              >
                <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={styles.lookPhoto} />
                <Text style={[type.small, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
              </TouchableOpacity>
            ))}
            {!outfitToday.itemDetails.length && (
              <Text style={[type.meta, { color: colors.mutedForeground, padding: 8 }]}>No pieces in this look yet.</Text>
            )}
          </View>
          <View style={styles.lookBody}>
            <Text style={[type.label, { color: colors.brassText }]}>Today's look</Text>
            <Text style={[styles.lookHeadline, { color: colors.text }]}>{outfitToday.headline}</Text>
            {!!outfitToday.subhead && (
              <Text style={[type.meta, { color: colors.mutedForeground }]}>{outfitToday.subhead}</Text>
            )}
            <View style={styles.ctaRow}>
              <TouchableOpacity
                style={[styles.ctaSolid, { backgroundColor: colors.brass, opacity: wear.isPending ? 0.6 : 1 }]}
                onPress={wearLook}
                disabled={wear.isPending || !outfitToday.itemDetails.length}
                accessibilityRole="button"
              >
                <Feather name="check" size={16} color={colors.onBrass} />
                <Text style={[styles.ctaText, { color: colors.onBrass }]}>{wear.isPending ? "Logging…" : "Wear this"}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.ctaGhost, { borderColor: colors.hairline, backgroundColor: colors.background }]}
                onPress={() => navigation.navigate("ScreenRemote", { live: true })}
                accessibilityRole="button"
              >
                <Feather name="monitor" size={16} color={colors.text} />
                <Text style={[styles.ctaText, { color: colors.text }]}>On the mirror</Text>
              </TouchableOpacity>
            </View>
            {!!wornNote && <Text style={[type.small, { color: colors.mutedForeground, marginTop: 4 }]}>{wornNote}</Text>}
          </View>
        </Card>
      ) : (
        <Card style={styles.emptyCard}>
          {outfitLoading ? (
            <ActivityIndicator color={colors.brass} />
          ) : outfitError ? (
            <>
              <Feather name="wifi-off" size={22} color={colors.mutedForeground} />
              <Text style={[type.h2, { color: colors.text }]}>Couldn't reach ZORA</Text>
              <TouchableOpacity onPress={() => refetch()} accessibilityRole="button">
                <Text style={[type.label, { color: colors.brassText }]}>Try again</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={[styles.emptyIcon, { backgroundColor: colors.brassSubtle }]}>
                <Feather name="sun" size={22} color={colors.brassText} />
              </View>
              <Text style={[type.h2, { color: colors.text }]}>No look for today yet</Text>
              <Text style={[type.meta, { color: colors.mutedForeground, textAlign: "center" }]}>
                Answer four quick questions and ZORA builds one from your wardrobe.
              </Text>
            </>
          )}
        </Card>
      )}

      {/* ── The main ask: let ZORA assemble today's outfit ── */}
      <TouchableOpacity
        style={[styles.stylistCTA, { backgroundColor: colors.card, borderColor: colors.hairline }]}
        activeOpacity={0.85}
        accessibilityRole="button"
        onPress={() => {
          ReactNativeHapticFeedback.trigger("impactMedium");
          navigation.navigate("Stylist");
        }}
      >
        <View style={[styles.stylistIcon, { backgroundColor: colors.brassSubtle }]}>
          <Feather name="feather" size={18} color={colors.brassText} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.h3, { color: colors.text }]}>What should I wear today?</Text>
          <Text style={[type.small, { color: colors.mutedForeground, marginTop: 2 }]}>
            A few questions, then a look built from your wardrobe
          </Text>
        </View>
        <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
      </TouchableOpacity>

      {/* ── The recommender's top pick for today ── */}
      <View>
        <SectionHeader title="Picked for you" action="See all" onAction={() => navigation.navigate("Recommend")} />
        {topPick ? (
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => navigation.navigate("Recommend")}
            style={[styles.pickCard, { backgroundColor: colors.card, borderColor: colors.hairline }]}
            accessibilityRole="button"
            accessibilityLabel={`Recommended: ${topPick.headline}`}
          >
            <View style={styles.pickPhotos}>
              {topPick.items.slice(0, 3).map((it) => (
                <GarmentPhoto key={it.id} uri={it.image} color={it.color} style={styles.pickPhoto} iconSize={14} />
              ))}
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[type.small, { color: colors.brassText }]}>{topPick.match}% match</Text>
              <Text style={[type.h3, { color: colors.text, textTransform: "capitalize" }]} numberOfLines={2}>{topPick.headline}</Text>
              <Text style={[type.small, { color: colors.mutedForeground }]} numberOfLines={2}>{topPick.reasons[0] ? topPick.reasons[0][0].toUpperCase() + topPick.reasons[0].slice(1) : topPick.subhead}</Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => navigation.navigate("Recommend")}
            style={[styles.emptyRow, { borderColor: colors.hairline }]}
            accessibilityRole="button"
          >
            {feed.isLoading ? <ActivityIndicator color={colors.brass} /> : <Feather name="star" size={16} color={colors.mutedForeground} />}
            <Text style={[type.meta, { color: colors.mutedForeground }]}>
              {feed.isLoading ? "Picking looks from your wardrobe…" : feed.data && !feed.data.wardrobeSize ? "Add clothes to get recommendations" : "See today's recommendations"}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── What's planned next, from the calendar ── */}
      <View>
        <SectionHeader title="This week" action="Open calendar" onAction={() => navigation.navigate("calendar")} />
        {upcoming.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 20 }} style={{ marginRight: -20 }}>
            {upcoming.map((d) => {
              const date = new Date(d.date);
              return (
                <Card key={d.id} style={styles.dayCard}>
                  <Text style={[type.label, { color: colors.brassText }]}>
                    {date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })}
                  </Text>
                  <Text style={[type.h3, { color: colors.text, marginTop: 4 }]} numberOfLines={2}>{d.label || "Planned look"}</Text>
                  <View style={styles.swatches}>
                    {d.colors.slice(0, 4).map((c, i) => (
                      <View key={i} style={[styles.swatch, { backgroundColor: c, borderColor: colors.hairline }]} />
                    ))}
                  </View>
                </Card>
              );
            })}
          </ScrollView>
        ) : (
          <TouchableOpacity
            onPress={() => navigation.navigate("calendar")}
            style={[styles.emptyRow, { borderColor: colors.hairline }]}
            accessibilityRole="button"
          >
            <Feather name="calendar" size={16} color={colors.mutedForeground} />
            <Text style={[type.meta, { color: colors.mutedForeground }]}>Nothing planned yet — plan a look</Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { gap: 18, paddingHorizontal: 20 },
  lookCard: { overflow: "hidden", borderRadius: 24 },
  lookGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 12, paddingBottom: 0 },
  lookCell: { width: "47%", flexGrow: 1, gap: 6 },
  lookPhoto: { width: "100%", aspectRatio: 0.9, borderRadius: 16 },
  lookBody: { padding: 18, gap: 4 },
  lookHeadline: { fontFamily: "PlayfairDisplay_700Bold", fontSize: 26, lineHeight: 31, letterSpacing: -0.4 },
  ctaRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  ctaSolid: { flex: 1, height: 48, borderRadius: 24, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  ctaGhost: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  ctaText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  emptyCard: { alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 34, paddingHorizontal: 24, borderRadius: 24 },
  emptyIcon: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  stylistCTA: { flexDirection: "row", alignItems: "center", gap: 14, borderWidth: 1, borderRadius: 20, padding: 16 },
  stylistIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  dayCard: { width: 148, padding: 14 },
  swatches: { flexDirection: "row", gap: 4, marginTop: 10 },
  swatch: { width: 20, height: 20, borderRadius: 6, borderWidth: 1 },
  pickCard: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  pickPhotos: { flexDirection: "row", gap: 4 },
  pickPhoto: { width: 52, height: 64, borderRadius: 12 },
  emptyRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderStyle: "dashed", borderRadius: 16, padding: 16 },
});
