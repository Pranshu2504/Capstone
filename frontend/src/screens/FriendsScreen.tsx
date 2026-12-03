import React, { useState } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity, Text, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import { useColors } from "@/hooks/useColors";
import { ScreenHeader, SectionHeader } from "@/components/ui";

const FRIENDS_ACTIVITY = [
  { initials: "RG", name: "Rahul G.", action: "Added 3 new pieces to his wardrobe", time: "2h", swatches: ["#2A2020", "#1A2030", "#201810"] },
  { initials: "MS", name: "Meera S.", action: "Tried on a Zara jacket from a link", time: "5h", swatches: [] as string[] },
];

const VERDICTS = ["Love it", "Not quite", "Suggest"] as const;

export default function FriendsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [verdict, setVerdict] = useState<(typeof VERDICTS)[number] | null>(null);

  const topPad = Platform.OS === "web" ? 52 : insets.top + 8;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: topPad, paddingBottom: bottomPad + 40 }]}
      showsVerticalScrollIndicator={false}
    >
      <ScreenHeader title="Friends" onBack={() => navigation.goBack()} />

      <SectionHeader title="Needs your opinion" />
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.brassGlow }]}>
        <View style={styles.row}>
          <View style={[styles.avatar, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.avatarText, { color: colors.text }]}>P</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: colors.text }]}>Priya</Text>
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>Wearing this tomorrow — thoughts?</Text>
          </View>
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>1h</Text>
        </View>

        <View style={[styles.look, { backgroundColor: colors.background }]}>
          <View style={styles.lookSwatches}>
            {["#2A3A30", "#E9E0CF", "#3A2A22"].map((c) => (
              <View key={c} style={[styles.lookSwatch, { backgroundColor: c, borderColor: colors.hairline }]} />
            ))}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: colors.text, fontSize: 14 }]}>Brunch Saturday look</Text>
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>Sat 13 Apr · brunch at Olive</Text>
          </View>
        </View>

        <View style={styles.actions}>
          {VERDICTS.map((v, i) => {
            const on = verdict === v;
            const primary = i === 0;
            return (
              <TouchableOpacity
                key={v}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  ReactNativeHapticFeedback.trigger("impactLight");
                  setVerdict(on ? null : v);
                }}
                style={[
                  styles.action,
                  primary
                    ? { backgroundColor: colors.brass, borderColor: colors.brass }
                    : { backgroundColor: on ? colors.brassSubtle : colors.background, borderColor: on ? colors.brass : colors.hairline },
                ]}
              >
                {primary && <Feather name={on ? "check" : "heart"} size={14} color={colors.onBrass} />}
                <Text style={[styles.actionText, { color: primary ? colors.onBrass : colors.text }]} numberOfLines={1}>
                  {v}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {!!verdict && (
          <Text style={[styles.meta, { color: colors.brassText }]}>You said “{verdict.toLowerCase()}” — Priya will see it.</Text>
        )}
      </View>

      <SectionHeader title="Activity" style={{ marginTop: 28 }} />
      <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
        {FRIENDS_ACTIVITY.map((f, i) => (
          <View key={f.name} style={[styles.row, styles.listRow, i > 0 && { borderTopWidth: 1, borderTopColor: colors.hairline }]}>
            <View style={[styles.avatar, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.avatarText, { color: colors.text }]}>{f.initials}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: colors.text }]}>{f.name}</Text>
              <Text style={[styles.meta, { color: colors.mutedForeground }]}>{f.action}</Text>
              {!!f.swatches.length && (
                <View style={styles.mini}>
                  {f.swatches.map((c) => (
                    <View key={c} style={[styles.miniSwatch, { backgroundColor: c, borderColor: colors.hairline }]} />
                  ))}
                </View>
              )}
            </View>
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>{f.time}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20 },
  card: { borderWidth: 1, borderRadius: 22, padding: 16, gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 13 },
  name: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 15 },
  meta: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 13, lineHeight: 18 },
  look: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 16 },
  lookSwatches: { flexDirection: "row", gap: 4 },
  lookSwatch: { width: 32, height: 42, borderRadius: 8, borderWidth: 1 },
  actions: { flexDirection: "row", gap: 8 },
  action: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", height: 42, borderRadius: 21, borderWidth: 1, paddingHorizontal: 6 },
  actionText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 13 },
  list: { borderWidth: 1, borderRadius: 20, overflow: "hidden" },
  listRow: { padding: 16, alignItems: "flex-start" },
  mini: { flexDirection: "row", gap: 4, marginTop: 8 },
  miniSwatch: { width: 22, height: 22, borderRadius: 6, borderWidth: 1 },
});
