import React, { useState } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Text,
  Platform,
  Modal,
  Image,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import Animated, { 
  useSharedValue, 
  useAnimatedStyle, 
  withSpring, 
  interpolateColor 
} from "react-native-reanimated";
import { useOutfits, useUser, useWardrobe, useFacePhoto } from "@/api/hooks";
import type { ApiWardrobeItem } from "@/api/types";
import { useMirror } from "@/context/MirrorContext";
import { useAuth as useAuthState } from "@/context/AuthContext";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import { SCREEN_WIDTH, FLOATING_CTA_CLEARANCE } from '@/constants/layout';
import GarmentPhoto from '@/components/GarmentPhoto';
import { API_BASE_URL } from '@/config/api';
import { FaceCard } from '@/components/FaceCard';
import { ReminderCard } from '@/components/ReminderCard';
import { IconButton, ScreenHeader, SectionHeader } from '@/components/ui';

const width = SCREEN_WIDTH;

/** HSL saturation/lightness of a hex colour. */
function hsl(hex: string): { s: number; l: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { s, l };
}

const share = (items: ApiWardrobeItem[], test: (i: ApiWardrobeItem) => boolean) =>
  items.length ? items.filter(test).length / items.length : 0;

/**
 * Style DNA, measured from the wardrobe itself (needs a few pieces).
 * Each axis is 0..1 toward its label.
 */
function styleDNA(items: ApiWardrobeItem[]) {
  if (items.length < 3) return null;
  const rated = items.filter((i) => i.formality != null);
  const formal = rated.length
    ? rated.reduce((a, i) => a + (i.formality! - 1) / 4, 0) / rated.length
    : share(items, (i) => i.occasions.some((o) => ["office", "formal", "events"].includes(o)));
  return [
    { label: "Formal", value: formal },
    { label: "Minimal", value: share(items, (i) => !i.pattern || /solid|plain/i.test(i.pattern)) },
    { label: "Neutral", value: share(items, (i) => { const c = hsl(i.color); return !!c && (c.s < 0.25 || c.l < 0.15 || c.l > 0.88); }) },
    { label: "All-season", value: items.reduce((a, i) => a + (i.seasons?.length ?? 0) / 4, 0) / items.length },
    { label: "Everyday", value: share(items, (i) => i.occasions.includes("casual")) },
    { label: "Worn", value: share(items, (i) => i.timesWorn > 0) },
  ].map((d) => ({ ...d, value: Math.max(0.06, Math.min(1, d.value)) }));
}

const CylindricalToggle = ({ value, onValueChange }: { value: boolean; onValueChange: (v: boolean) => void }) => {
  const colors = useColors();
  const offset = useSharedValue(value ? 1 : 0);

  React.useEffect(() => {
    offset.value = withSpring(value ? 1 : 0, { damping: 15, stiffness: 120 });
  }, [value]);

  const thumbStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateX: offset.value * 22 }],
      backgroundColor: interpolateColor(
        offset.value,
        [0, 1],
        [colors.mutedForeground, colors.brass]
      ),
    };
  });

  const trackStyle = useAnimatedStyle(() => {
    return {
      backgroundColor: interpolateColor(
        offset.value,
        [0, 1],
        [colors.secondary, colors.brassGlow]
      ),
    };
  });

  return (
    <TouchableOpacity 
      activeOpacity={0.9} 
      onPress={() => onValueChange(!value)}
    >
      <Animated.View style={[styles.customToggleTrack, trackStyle]}>
        <Animated.View style={[styles.customToggleThumb, thumbStyle]} />
      </Animated.View>
    </TouchableOpacity>
  );
};

export default function IdentityScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute();
  const colors = useColors();
  const { signOut } = useAuth();
  const { data: user } = useUser();
  const { data: wardrobe } = useWardrobe();
  const { theme, setTheme } = useTheme();
  const { data: outfits } = useOutfits();
  const mirror = useMirror();
  const { session } = useAuthState();
  const handleSignOut = async () => {
    ReactNativeHapticFeedback.trigger("impactMedium");
    await signOut();
    navigation.reset({ index: 0, routes: [{ name: "Door" }] });
  };

  const dna = styleDNA(wardrobe);
  const worn = wardrobe.filter((i) => i.timesWorn > 0).length;
  const utilised = wardrobe.length ? Math.round((worn / wardrobe.length) * 100) : null;
  const year = new Date().getFullYear();

  const settingsData = [
    {
      icon: "user-check",
      label: "Personal details",
      status: user?.profileCompleted
        ? [user.shopsFor, user.heightCm ? `${user.heightCm} cm` : null, user.topSize, user.city].filter(Boolean).join(" · ") || "added"
        : "Add them for better suggestions",
      onPress: () => navigation.navigate("ProfileSetup"),
    },
    {
      icon: "sliders",
      label: "Style profile",
      status: user?.moodKeywords.length ? user.moodKeywords.join(" · ") : "Not set up yet",
      onPress: () => navigation.navigate("Interview"),
    },
    {
      icon: "monitor",
      label: "Smart mirror",
      status:
        mirror.status === "connected"
          ? `${mirror.screenName ?? "mirror"} · ${mirror.screenOnline ? "online" : "offline"}`
          : "Not paired",
      onPress: () => navigation.navigate("ScreenRemote"),
    },
    {
      icon: "user",
      label: "Account",
      status: session ? user?.email ?? session.user.email ?? "signed in" : "Guest — sign in to keep your own wardrobe",
      onPress: session ? undefined : () => navigation.reset({ index: 0, routes: [{ name: "Door" }] }),
    },
  ];

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const radarSize = width - 80;
  const radarCenter = radarSize / 2;
  const radarRadius = radarSize * 0.38;

  const getRadarPoint = (index: number, value: number, total: number, r: number) => {
    const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
    return {
      x: radarCenter + Math.cos(angle) * r * value,
      y: radarCenter + Math.sin(angle) * r * value,
    };
  };

  const getAxisPoint = (index: number, total: number, r: number) => {
    const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
    return {
      x: radarCenter + Math.cos(angle) * r,
      y: radarCenter + Math.sin(angle) * r,
    };
  };

  // Both strips read the real wardrobe. Hardcoding them meant the profile
  // reported wear counts for clothes the person had never owned.
  const byWear = [...wardrobe].sort((a, b) => b.timesWorn - a.timesWorn);
  const mostLoved = byWear
    .slice(0, 3)
    .map((i) => ({ name: i.name, color: i.color, times: i.timesWorn, image: i.image }));
  // "Year in Style" was four invented milestones — a coat nobody owned worn
  // 20 times, an outfit nobody wore. Derived from the real wardrobe now, and
  // the section hides itself rather than inventing a retrospective.
  const top = byWear[0];
  const yearInStyle = top
    ? [
        {
          label: 'Most-worn piece',
          value: top.name,
          stat: `${top.timesWorn}×`,
          color: '#1A1A2A',
          copy: top.timesWorn ? 'Your most reached-for piece' : 'Nothing worn yet',
        },
        {
          label: 'Pieces catalogued',
          value: `${wardrobe.length} item${wardrobe.length === 1 ? '' : 's'}`,
          stat: `${wardrobe.filter((i) => i.image).length}`,
          color: '#1A2218',
          copy: 'Photographed into your wardrobe',
        },
      ]
    : [];

  const dusty = [...wardrobe]
    .sort((a, b) => a.timesWorn - b.timesWorn)
    .slice(0, 3)
    .map((i) => ({ name: i.name, color: i.color, times: i.timesWorn, image: i.image }));

  const initial = (user?.name ?? "Z").trim().charAt(0).toUpperCase();
  const facePath = useFacePhoto(Boolean(session)).data?.image;
  const photo = facePath?.startsWith("/") ? `${API_BASE_URL}${facePath}` : facePath;
  const palette = user?.palette.length ? user.palette : [];

  const Row = ({ icon, label, status, onPress, tone }: { icon: string; label: string; status?: string; onPress?: () => void; tone?: string }) => (
    <TouchableOpacity
      disabled={!onPress}
      onPress={() => {
        ReactNativeHapticFeedback.trigger("impactLight");
        onPress?.();
      }}
      style={styles.row}
      accessibilityRole={onPress ? "button" : undefined}
    >
      <View style={[styles.rowIcon, { backgroundColor: tone ? colors.danger + "1A" : colors.brassSubtle }]}>
        <Feather name={icon as any} size={17} color={tone ?? colors.brassText} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: tone ?? colors.text }]}>{label}</Text>
        {!!status && <Text style={[styles.rowStatus, { color: colors.mutedForeground }]} numberOfLines={1}>{status}</Text>}
      </View>
      {onPress && <Feather name="chevron-right" size={18} color={colors.mutedForeground} />}
    </TouchableOpacity>
  );

  const PieceRail = ({ items, dim }: { items: typeof mostLoved; dim?: boolean }) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 20 }} style={{ marginRight: -20 }}>
      {items.map((item, i) => (
        <View key={i} style={[styles.pieceCard, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <GarmentPhoto uri={item.image} color={item.color} style={[styles.piecePhoto, dim && { opacity: 0.55 }]} iconSize={16} />
          <Text style={[styles.pieceName, { color: colors.text }]} numberOfLines={2}>{item.name}</Text>
          <Text style={[styles.pieceTimes, { color: dim ? colors.mutedForeground : colors.brassText }]}>{item.times}× worn</Text>
        </View>
      ))}
    </ScrollView>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingTop: topPad + 8, paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE }]}
      >
        {/* Back arrow only when pushed over something; as a tab there is nothing behind it. */}
        <ScreenHeader
          title="Me"
          onBack={route.name === "Identity" ? () => navigation.goBack() : undefined}
          right={<IconButton name="edit-2" accessibilityLabel="Edit personal details" onPress={() => navigation.navigate("ProfileSetup")} />}
        />

        <View style={[styles.idCard, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <View style={styles.idTop}>
            <View style={[styles.avatar, { backgroundColor: colors.brassSubtle, borderColor: colors.brassGlow }]}>
              {photo ? (
                <Image source={{ uri: photo }} style={styles.avatarImage} />
              ) : (
                <Text style={[styles.avatarText, { color: colors.brassText }]}>{initial}</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.idName, { color: colors.text }]} numberOfLines={1}>{user?.name ?? "—"}</Text>
              <Text style={[styles.idMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                {user ? [user.handle, session ? user.email : "guest"].filter(Boolean).join(" · ") : "Loading…"}
              </Text>
            </View>
          </View>

          {!!user?.moodKeywords.length && (
            <View style={styles.chips}>
              {user.moodKeywords.map((k) => (
                <View key={k} style={[styles.chip, { backgroundColor: colors.brassSubtle }]}>
                  <Text style={[styles.chipText, { color: colors.brassText }]}>{k}</Text>
                </View>
              ))}
            </View>
          )}

          {!!palette.length && (
            <View style={styles.palette}>
              {palette.map((c, i) => <View key={i} style={[styles.paletteCell, { backgroundColor: c }]} />)}
            </View>
          )}

          <View style={[styles.stats, { borderTopColor: colors.hairline }]}>
            {[
              [String(wardrobe.length), "Pieces"],
              [String(outfits.length), "Outfits"],
              [utilised === null ? "—" : `${utilised}%`, "Worn"],
            ].map(([n, l], i) => (
              <View key={l} style={[styles.stat, i > 0 && { borderLeftWidth: 1, borderLeftColor: colors.hairline }]}>
                <Text style={[styles.statNum, { color: colors.text }]}>{n}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{l}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.editBtn, { borderColor: colors.hairline, backgroundColor: colors.background }]}
            onPress={() => navigation.navigate("Interview")}
            accessibilityRole="button"
          >
            <Feather name="sliders" size={15} color={colors.text} />
            <Text style={[styles.editBtnText, { color: colors.text }]}>
              {user?.moodKeywords.length ? "Edit style profile" : "Set up your style profile"}
            </Text>
          </TouchableOpacity>
        </View>

        <SectionHeader title="Style DNA" meta={dna ? `from ${wardrobe.length} pieces` : undefined} style={styles.sec} />
        {!dna ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>Add at least 3 pieces to your wardrobe to see your style DNA.</Text>
        ) : (
          <View style={[styles.dnaCard, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
            {dna.map((d) => (
              <View key={d.label} style={styles.dnaItem}>
                <View style={styles.dnaHead}>
                  <Text style={[styles.dnaLabel, { color: colors.text }]}>{d.label}</Text>
                  <Text style={[styles.dnaValue, { color: colors.mutedForeground }]}>{Math.round(d.value * 100)}</Text>
                </View>
                <View style={[styles.track, { backgroundColor: colors.secondary }]}>
                  <View style={[styles.fill, { width: `${Math.round(d.value * 100)}%`, backgroundColor: colors.brass }]} />
                </View>
              </View>
            ))}
          </View>
        )}

        <SectionHeader title="Reusability" meta={utilised === null ? undefined : `${utilised}% worn`} style={styles.sec} />
        <View style={[styles.dnaCard, { backgroundColor: colors.card, borderColor: colors.hairline, gap: 8 }]}>
          <Text style={[styles.rowStatus, { color: colors.mutedForeground }]}>
            {wardrobe.length ? `You've worn ${worn} of your ${wardrobe.length} pieces.` : "Add pieces to see how much of your wardrobe you use."}
          </Text>
          <View style={[styles.track, { backgroundColor: colors.secondary, height: 8 }]}>
            <View style={[styles.fill, { width: `${utilised ?? 0}%`, backgroundColor: colors.success }]} />
          </View>
        </View>

        <Text style={[styles.subLabel, { color: colors.text }]}>Most loved</Text>
        {mostLoved.length ? <PieceRail items={mostLoved} /> : <Text style={[styles.empty, { color: colors.mutedForeground }]}>Nothing worn yet.</Text>}

        <Text style={[styles.subLabel, { color: colors.text }]}>Collecting dust</Text>
        {dusty.length ? <PieceRail items={dusty} dim /> : <Text style={[styles.empty, { color: colors.mutedForeground }]}>Add pieces to see what you neglect.</Text>}

        {!!yearInStyle.length && (
          <>
            <SectionHeader title="Year in style" meta={String(year)} style={styles.sec} />
            <View style={{ flexDirection: "row", gap: 10 }}>
              {yearInStyle.map((card, i) => (
                <View key={i} style={[styles.yearCard, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
                  <Text style={[styles.rowStatus, { color: colors.mutedForeground }]}>{card.label}</Text>
                  <Text style={[styles.yearStat, { color: colors.brassText }]}>{card.stat}</Text>
                  <Text style={[styles.rowLabel, { color: colors.text }]} numberOfLines={2}>{card.value}</Text>
                  <Text style={[styles.rowStatus, { color: colors.mutedForeground }]}>{card.copy}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <SectionHeader title="Face for mirror try-on" style={styles.sec} />
        <FaceCard />

        <SectionHeader title="Morning reminder" style={styles.sec} />
        <ReminderCard />

        <SectionHeader title="Community" style={styles.sec} />
        <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <Row icon="users" label="Friends" status="Ask them about a look" onPress={() => navigation.navigate("Friends")} />
          <View style={[styles.sep, { backgroundColor: colors.hairline }]} />
          <Row icon="compass" label="For you" status="Looks curated for your style" onPress={() => navigation.navigate("ForYou")} />
        </View>

        <SectionHeader title="Settings" style={styles.sec} />
        <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <View style={styles.row}>
            <View style={[styles.rowIcon, { backgroundColor: colors.brassSubtle }]}>
              <Feather name={theme === "dark" ? "moon" : "sun"} size={17} color={colors.brassText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: colors.text }]}>Appearance</Text>
              <Text style={[styles.rowStatus, { color: colors.mutedForeground }]}>{theme === "dark" ? "Dark · night and indigo" : "Light · porcelain and indigo"}</Text>
            </View>
            <CylindricalToggle value={theme === "light"} onValueChange={(v) => setTheme(v ? "light" : "dark")} />
          </View>
          {settingsData.map((tile) => (
            <React.Fragment key={tile.label}>
              <View style={[styles.sep, { backgroundColor: colors.hairline }]} />
              <Row icon={tile.icon} label={tile.label} status={tile.status} onPress={tile.onPress} />
            </React.Fragment>
          ))}
        </View>

        <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.hairline, marginTop: 12 }]}>
          <Row icon={session ? "log-out" : "log-in"} label={session ? "Log out" : "Sign in"} onPress={handleSignOut} tone={session ? colors.danger : undefined} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingHorizontal: 20 },
  sec: { marginTop: 28, marginBottom: 12 },
  idCard: { borderWidth: 1, borderRadius: 24, padding: 18, gap: 14 },
  idTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatarImage: { width: "100%", height: "100%", borderRadius: 30 },
  avatar: { width: 60, height: 60, borderRadius: 30, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 26 },
  idName: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 24, lineHeight: 29 },
  idMeta: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 13, marginTop: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderRadius: 14, paddingHorizontal: 12, height: 28, justifyContent: "center" },
  chipText: { fontFamily: "SchibstedGrotesk_500Medium", fontSize: 12 },
  palette: { flexDirection: "row", height: 12, borderRadius: 6, overflow: "hidden" },
  paletteCell: { flex: 1 },
  stats: { flexDirection: "row", borderTopWidth: 1, paddingTop: 14 },
  stat: { flex: 1, alignItems: "center" },
  statNum: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 24 },
  statLabel: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 12, marginTop: 2 },
  editBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 46, borderRadius: 23, borderWidth: 1 },
  editBtnText: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14 },
  dnaCard: { borderWidth: 1, borderRadius: 20, padding: 16, flexDirection: "row", flexWrap: "wrap", rowGap: 14, columnGap: 18 },
  dnaItem: { width: "46%", flexGrow: 1 },
  dnaHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 6 },
  dnaLabel: { fontFamily: "SchibstedGrotesk_500Medium", fontSize: 13 },
  dnaValue: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 13 },
  track: { height: 6, borderRadius: 4, overflow: "hidden", width: "100%" },
  fill: { height: "100%", borderRadius: 4 },
  subLabel: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 14, marginTop: 18, marginBottom: 10 },
  pieceCard: { width: 116, borderWidth: 1, borderRadius: 16, padding: 8 },
  piecePhoto: { width: "100%", height: 112, borderRadius: 12 },
  pieceName: { fontFamily: "SchibstedGrotesk_500Medium", fontSize: 12, lineHeight: 16, marginTop: 8 },
  pieceTimes: { fontFamily: "SchibstedGrotesk_500Medium", fontSize: 12, marginTop: 2 },
  yearCard: { flex: 1, borderWidth: 1, borderRadius: 20, padding: 14, gap: 4 },
  yearStat: { fontFamily: "SchibstedGrotesk_800ExtraBold", fontSize: 28 },
  list: { borderWidth: 1, borderRadius: 20, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 64 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontFamily: "SchibstedGrotesk_600SemiBold", fontSize: 15 },
  rowStatus: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 13, lineHeight: 18 },
  sep: { height: 1, marginLeft: 68 },
  empty: { fontFamily: "SchibstedGrotesk_400Regular", fontSize: 14, lineHeight: 20 },
  customToggleTrack: { width: 50, height: 28, borderRadius: 14, padding: 3, justifyContent: "center" },
  customToggleThumb: { width: 22, height: 22, borderRadius: 11 },
});
