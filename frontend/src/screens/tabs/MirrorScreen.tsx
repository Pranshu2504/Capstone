/**
 * Home (route "mirror"). A hello with a line to dress by beside the place, the
 * Ask bar, a box with today's date, temperature and look, a festival nudge, the week strip
 * (a day opens its plan) and the recommender's other picks. Today's look is the outfit saved for today; until one is saved
 * it shows the recommender's top pick so Home is never empty.
 */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";

import { useAmbient, useCalendar, useOutfitToday, useRecommendFeed, useWearLook } from "@/api/hooks";
import type { ApiWardrobeItem } from "@/api/types";
import GarmentPhoto from "@/components/GarmentPhoto";
import { Arch, Pill, SectionHeader, type } from "@/components/ui";
import { FLOATING_CTA_CLEARANCE } from "@/constants/layout";
import { useColors } from "@/hooks/useColors";
import { weatherIcon } from "@/lib/ambient";
import { addDays, localISODate } from "@/lib/dates";
import { useQuote } from "@/lib/quotes";

const DAY = ["S", "M", "T", "W", "T", "F", "S"];

export default function MirrorScreen() {
  const c = useColors();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { data: ambient, isLoading: ambientLoading } = useAmbient();
  const { data: outfitToday, isLoading: outfitLoading } = useOutfitToday();
  const feed = useRecommendFeed({ weather: ambient ? { tempC: ambient.temperature, summary: ambient.label } : null, enabled: !ambientLoading });
  const { data: calendar } = useCalendar();
  const wear = useWearLook();
  const quote = useQuote();
  const [now, setNow] = useState(new Date());
  const [shuffle, setShuffle] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  const topPad = Platform.OS === "web" ? 52 : insets.top + 8;
  const dateStr = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
  const weather = ambient ? `${Math.round(ambient.temperature)}° ${ambient.label.toLowerCase()}` : "";

  // Today's look: the saved outfit, else the recommender's pick (Shuffle walks its list).
  const looks = feed.data?.looks ?? [];
  const pick = looks.length ? looks[shuffle % looks.length] : undefined;
  const saved = outfitToday && outfitToday.itemDetails.length ? outfitToday : null;
  const hero: { items: ApiWardrobeItem[]; title: string; why: string; match?: number; isSaved: boolean } | null = saved
    ? { items: saved.itemDetails, title: saved.headline, why: saved.subhead || saved.reasoning[0] || "", isSaved: true }
    : pick
      ? { items: pick.items, title: pick.headline, why: pick.reasons[0] ? pick.reasons[0][0].toUpperCase() + pick.reasons[0].slice(1) : pick.subhead, match: pick.match, isSaved: false }
      : null;

  const fest = feed.data?.context.festivals[0];

  const wearIt = async () => {
    if (!pick || saved) return;
    ReactNativeHapticFeedback.trigger("impactMedium");
    try {
      await wear.mutateAsync({ ...pick, occasion: feed.data?.context.occasion });
      setNote("Saved as today's look");
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Couldn't save that");
    }
  };

  // Week strip: Monday-first, with each planned day's first colour.
  const monday = addDays(now, -((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const byDate = new Map(calendar.days.map((d) => [d.date.slice(0, 10), d]));
  const todayIso = localISODate();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={[s.content, { paddingTop: topPad, paddingBottom: FLOATING_CTA_CLEARANCE }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={[type.display, { color: c.text }]} numberOfLines={1}>Hey there!</Text>
          <Text style={[type.meta, { color: c.mutedForeground, marginTop: 4, minHeight: 18 }]} numberOfLines={1}>{quote}</Text>
        </View>
        {!!ambient?.city && (
          <View style={[s.place, { backgroundColor: c.card, borderColor: c.hairline }]} accessibilityLabel={`Location: ${ambient.city}`}>
            <Feather name="map-pin" size={13} color={c.brassText} />
            <Text style={[type.label, { color: c.text, flexShrink: 1 }]} numberOfLines={1}>{ambient.city}</Text>
          </View>
        )}
      </View>

      {/* Ask bar → the Ask ZORA tab */}
      <Pressable onPress={() => navigation.navigate("ask")} style={[s.ask, { backgroundColor: c.card, borderColor: c.hairline }]} accessibilityRole="button" accessibilityLabel="Ask ZORA what to wear">
        <Feather name="star" size={19} color={c.brassText} />
        <Text style={[type.body, { color: c.mutedForeground, flex: 1, fontSize: 14 }]} numberOfLines={1}>What should I show up in for…</Text>
        <View style={[s.askGo, { backgroundColor: c.brass }]}>
          <Feather name="arrow-up-right" size={18} color={c.onBrass} />
        </View>
      </Pressable>

      {/* Today's look in the arch */}
      <View>
        <View style={s.secHead}>
          <Text style={[type.h2, { color: c.text }]}>Today's look</Text>
          {hero?.match ? <Pill label={`${hero.match}% match`} icon="star" /> : hero?.isSaved ? <Pill label="Saved" icon="check" /> : null}
        </View>
        <View style={[s.box, { backgroundColor: c.card, borderColor: c.hairline }]}>
        <View style={[s.when, { borderColor: c.hairline }]}>
          <Text style={[type.label, { color: c.text, flexShrink: 1 }]} numberOfLines={1}>{dateStr}</Text>
          {!!weather && (
            <View style={s.temp}>
              <Feather name={weatherIcon(ambient!.code, ambient!.isDay)} size={15} color={c.brassText} />
              <Text style={[type.label, { color: c.text }]} numberOfLines={1}>{weather}</Text>
            </View>
          )}
        </View>
        {hero ? (
          <>
            <View style={s.look}>
              <Pressable style={{ flex: 1.15 }} onPress={() => hero.items[0] && navigation.navigate("ClothingCategory", { itemId: hero.items[0].id })}>
                <Arch style={{ flex: 1 }}>
                  <GarmentPhoto uri={hero.items[0]?.image} color={hero.items[0]?.color} label={hero.items[0]?.colorName} style={{ flex: 1 }} iconSize={26} />
                </Arch>
              </Pressable>
              <View style={{ flex: 1, gap: 8 }}>
                {hero.items.slice(1, 4).map((it) => (
                  <Pressable key={it.id} style={{ flex: 1 }} onPress={() => navigation.navigate("ClothingCategory", { itemId: it.id })} accessibilityLabel={it.name}>
                    <GarmentPhoto uri={it.image} color={it.color} label={it.colorName} style={s.tile} iconSize={18} />
                  </Pressable>
                ))}
                {hero.items.length < 2 && <View style={[s.tile, { backgroundColor: c.secondary }]} />}
              </View>
            </View>
            <Text style={[type.title, { color: c.text, marginTop: 14, fontSize: 24, lineHeight: 28, textTransform: "capitalize" }]} numberOfLines={2}>{hero.title}</Text>
            {!!hero.why && <Text style={[type.meta, { color: c.mutedForeground, marginTop: 4 }]} numberOfLines={2}>{hero.why}</Text>}
            <View style={s.acts}>
              <Pressable
                onPress={wearIt}
                disabled={hero.isSaved || wear.isPending}
                style={[s.btn, { backgroundColor: c.brass, flex: 1, opacity: wear.isPending ? 0.6 : 1 }]}
                accessibilityRole="button"
              >
                <Feather name="check" size={17} color={c.onBrass} />
                <Text style={[s.btnText, { color: c.onBrass }]}>{hero.isSaved ? "Wearing it" : "Wear this"}</Text>
              </Pressable>
              <Pressable onPress={() => navigation.navigate("ScreenRemote", { live: true })} style={[s.btn, { backgroundColor: c.card, borderColor: c.hairline, borderWidth: 1, flex: 1 }]} accessibilityRole="button">
                <Feather name="monitor" size={17} color={c.text} />
                <Text style={[s.btnText, { color: c.text }]}>Try on mirror</Text>
              </Pressable>
              {!hero.isSaved && looks.length > 1 && (
                <Pressable onPress={() => setShuffle((n) => n + 1)} style={[s.round, { backgroundColor: c.card, borderColor: c.hairline }]} accessibilityLabel="Show another look">
                  <Feather name="shuffle" size={18} color={c.text} />
                </Pressable>
              )}
            </View>
            {!!note && <Text style={[type.small, { color: c.mutedForeground, marginTop: 8 }]}>{note}</Text>}
          </>
        ) : (
          <View style={s.empty}>
            {outfitLoading || feed.isLoading ? (
              <ActivityIndicator color={c.brass} />
            ) : (
              <>
                <Feather name="camera" size={22} color={c.brassText} />
                <Text style={[type.h3, { color: c.text }]}>Add clothes to get a look</Text>
                <Text style={[type.meta, { color: c.mutedForeground, textAlign: "center" }]}>Photograph a few pieces and ZORA styles them every morning.</Text>
                <Pressable onPress={() => navigation.navigate("wardrobe")} style={[s.btn, { backgroundColor: c.brass, paddingHorizontal: 20, marginTop: 6 }]}>
                  <Text style={[s.btnText, { color: c.onBrass }]}>Open closet</Text>
                </Pressable>
              </>
            )}
          </View>
        )}
        </View>
      </View>

      {/* Festival nudge */}
      {!!fest && (
        <Pressable onPress={() => navigation.navigate("Recommend", { occasion: fest.ethnic ? "indian" : undefined })} style={[s.fest, { backgroundColor: c.marigoldSoft }]} accessibilityRole="button">
          <View style={[s.festIc, { backgroundColor: c.marigold }]}>
            <Feather name="sun" size={20} color="#3A2A00" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.h3, { color: c.text }]}>{fest.name} {fest.daysAway === 0 ? "is today" : fest.daysAway === 1 ? "is tomorrow" : `in ${fest.daysAway} days`}</Text>
            <Text style={[type.meta, { color: c.marigoldInk }]} numberOfLines={2}>{fest.note}</Text>
          </View>
          <Feather name="chevron-right" size={18} color={c.marigoldInk} />
        </Pressable>
      )}

      {/* Week strip → Plan */}
      <View>
        <SectionHeader title="This week" action="Plan" onAction={() => navigation.navigate("Plan", { date: todayIso })} />
        <View style={s.week}>
          {week.map((d) => {
            const iso = localISODate(d);
            const plan = byDate.get(iso);
            const on = iso === todayIso;
            return (
              <Pressable
                key={iso}
                onPress={() => navigation.navigate("Plan", { date: iso })}
                style={[s.day, { backgroundColor: on ? c.text : c.card, borderColor: on ? c.text : c.hairline }]}
                accessibilityLabel={`${d.toDateString()}${plan ? `, ${plan.label}` : ""}`}
              >
                <Text style={[s.dayW, { color: on ? c.background : c.mutedForeground }]}>{DAY[d.getDay()]}</Text>
                <Text style={[s.dayN, { color: on ? c.background : c.text }]}>{d.getDate()}</Text>
                <View style={[s.daySw, plan ? { backgroundColor: plan.colors[0] ?? c.brass } : { borderWidth: 1.5, borderStyle: "dashed", borderColor: on ? c.mutedForeground : c.hairline }]} />
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* More picks */}
      {looks.length > 1 && (
        <View>
          <SectionHeader title="Picked for you" action="See all" onAction={() => navigation.navigate("Recommend")} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 20 }} style={{ marginRight: -20 }}>
            {looks.map((l) => (
              <Pressable key={l.id} onPress={() => navigation.navigate("Recommend")} style={{ width: 150 }} accessibilityLabel={l.headline}>
                <View style={s.mini}>
                  {l.items.slice(0, 2).map((it) => (
                    <GarmentPhoto key={it.id} uri={it.image} color={it.color} style={{ flex: 1, borderRadius: 14 }} iconSize={14} />
                  ))}
                </View>
                <Text style={[type.label, { color: c.text, marginTop: 8, textTransform: "capitalize" }]} numberOfLines={1}>{l.headline}</Text>
                <Text style={[type.small, { color: c.mutedForeground }]}>{l.match}% match</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 24 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  ask: { flexDirection: "row", alignItems: "center", gap: 12, height: 58, borderRadius: 29, borderWidth: 1, paddingLeft: 18, paddingRight: 7, marginTop: -6 },
  askGo: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  secHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  place: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 150, height: 34, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1 },
  box: { borderWidth: 1, borderRadius: 24, padding: 14 },
  when: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingBottom: 12, marginBottom: 12, borderBottomWidth: 1 },
  temp: { flexDirection: "row", alignItems: "center", gap: 6 },
  look: { flexDirection: "row", gap: 8, height: 380 },
  tile: { flex: 1, borderRadius: 16 },
  acts: { flexDirection: "row", gap: 10, marginTop: 14 },
  btn: { height: 52, borderRadius: 26, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  btnText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 15 },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", justifyContent: "center", gap: 8, minHeight: 340, paddingVertical: 30, paddingHorizontal: 24 },
  fest: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 20 },
  festIc: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  week: { flexDirection: "row", gap: 6 },
  day: { flex: 1, alignItems: "center", paddingTop: 10, paddingBottom: 9, borderRadius: 16, borderWidth: 1 },
  dayW: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 11 },
  dayN: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 16, marginTop: 2, marginBottom: 6 },
  daySw: { width: 18, height: 18, borderRadius: 6 },
  mini: { flexDirection: "row", gap: 4, height: 118 },
});
