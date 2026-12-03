import React, { useState } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity, Text, Platform, Modal, Image, type ImageSourcePropType } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import { useColors } from "@/hooks/useColors";
import { ScreenHeader } from "@/components/ui";

type Post = { id: string; title: string; handle: string; tag: string; image: ImageSourcePropType; height: number; inCloset: boolean };

const FOR_YOU_POSTS: Post[] = [
  { id: "1", title: "Weekend capsule", handle: "@minimalist.k", tag: "Weekend", image: require("../../assets/images/mood_effortless.png"), height: 230, inCloset: true },
  { id: "2", title: "City stroll", handle: "@ariadne.s", tag: "Everyday", image: require("../../assets/images/trend_1.png"), height: 180, inCloset: false },
  { id: "3", title: "Sunset hues", handle: "@priya.m", tag: "Office", image: require("../../assets/images/outfit_hero.png"), height: 190, inCloset: true },
  { id: "4", title: "Effortless linen", handle: "@stylebypriya", tag: "Weekend", image: require("../../assets/images/mood_powerful.png"), height: 240, inCloset: false },
];

const FILTERS = ["All", "In your closet", "Office", "Weekend"] as const;

export default function ForYouScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [selected, setSelected] = useState<Post | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [saved, setSaved] = useState<Set<string>>(new Set());

  const topPad = Platform.OS === "web" ? 52 : insets.top + 8;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const posts = FOR_YOU_POSTS.filter((p) =>
    filter === "All" ? true : filter === "In your closet" ? p.inCloset : p.tag === filter,
  );
  const cols = [posts.filter((_, i) => i % 2 === 0), posts.filter((_, i) => i % 2 === 1)];

  const toggleSave = (id: string) => {
    ReactNativeHapticFeedback.trigger("impactLight");
    setSaved((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const Card = ({ post }: { post: Post }) => (
    <TouchableOpacity activeOpacity={0.9} onPress={() => setSelected(post)} style={styles.post} accessibilityLabel={`${post.title} by ${post.handle}`}>
      <View style={[styles.photoWrap, { height: post.height, backgroundColor: colors.secondary }]}>
        <Image source={post.image} style={StyleSheet.absoluteFill} resizeMode="cover" />
        <TouchableOpacity
          onPress={() => toggleSave(post.id)}
          style={styles.save}
          accessibilityRole="button"
          accessibilityLabel={saved.has(post.id) ? "Saved" : "Save look"}
        >
          <Feather name="heart" size={15} color={saved.has(post.id) ? "#B23A3A" : "#1A1A1A"} />
        </TouchableOpacity>
        {post.inCloset && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>In your closet</Text>
          </View>
        )}
      </View>
      <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>{post.title}</Text>
      <Text style={[styles.handle, { color: colors.mutedForeground }]}>{post.handle}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: topPad, paddingBottom: bottomPad + 40 }]}
      >
        <ScreenHeader title="For you" subtitle="Looks curated for your style" onBack={() => navigation.goBack()} />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 20 }} style={{ marginRight: -20, marginBottom: 16 }}>
          {FILTERS.map((f) => {
            const on = f === filter;
            return (
              <TouchableOpacity
                key={f}
                onPress={() => setFilter(f)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[styles.chip, { backgroundColor: on ? colors.text : colors.card, borderColor: on ? colors.text : colors.hairline }]}
              >
                <Text style={[styles.chipText, { color: on ? colors.background : colors.text }]}>{f}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.grid}>
          {cols.map((col, i) => (
            <View key={i} style={[styles.col, i === 1 && { marginTop: 24 }]}>
              {col.map((p) => <Card key={p.id} post={p} />)}
            </View>
          ))}
        </View>
        {!posts.length && <Text style={[styles.handle, { color: colors.mutedForeground, textAlign: "center", marginTop: 24 }]}>No looks here yet.</Text>}
      </ScrollView>

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setSelected(null)} />
        {selected && (
          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.hairline, paddingBottom: bottomPad + 24 }]}>
            <View style={[styles.handleBar, { backgroundColor: colors.hairline }]} />
            <Image source={selected.image} style={styles.sheetImage} resizeMode="cover" />
            <Text style={[styles.sheetTitle, { color: colors.text }]}>{selected.title}</Text>
            <Text style={[styles.handle, { color: colors.mutedForeground }]}>{selected.handle} · {selected.tag}</Text>
            <View style={styles.sheetActions}>
              <TouchableOpacity
                style={[styles.sheetBtn, { borderColor: colors.hairline, backgroundColor: colors.background }]}
                onPress={() => toggleSave(selected.id)}
                accessibilityRole="button"
              >
                <Feather name="heart" size={16} color={colors.text} />
                <Text style={[styles.sheetBtnText, { color: colors.text }]}>{saved.has(selected.id) ? "Saved" : "Save look"}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sheetBtn, { backgroundColor: colors.brass, borderColor: colors.brass }]}
                onPress={() => {
                  setSelected(null);
                  navigation.navigate("Main", { screen: "lens" });
                }}
                accessibilityRole="button"
              >
                <Feather name="camera" size={16} color={colors.onBrass} />
                <Text style={[styles.sheetBtnText, { color: colors.onBrass }]}>Try on</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20 },
  chip: { height: 36, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, justifyContent: "center" },
  chipText: { fontFamily: "SchibstedGrotesk_500Medium", fontSize: 13 },
  grid: { flexDirection: "row", gap: 12 },
  col: { flex: 1, gap: 16 },
  post: {},
  photoWrap: { borderRadius: 18, overflow: "hidden" },
  save: { position: "absolute", top: 10, right: 10, width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.88)", alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", left: 10, bottom: 10, backgroundColor: "rgba(0,0,0,0.66)", borderRadius: 11, paddingHorizontal: 9, paddingVertical: 4 },
  badgeText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 11, color: "#FFFFFF" },
  title: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14, marginTop: 8 },
  handle: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 13, marginTop: 1 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, padding: 20, gap: 6 },
  handleBar: { width: 40, height: 5, borderRadius: 3, alignSelf: "center", marginBottom: 10 },
  sheetImage: { width: "100%", height: 260, borderRadius: 18, marginBottom: 8 },
  sheetTitle: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 24 },
  sheetActions: { flexDirection: "row", gap: 10, marginTop: 12 },
  sheetBtn: { flex: 1, height: 50, borderRadius: 25, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  sheetBtnText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14 },
});
