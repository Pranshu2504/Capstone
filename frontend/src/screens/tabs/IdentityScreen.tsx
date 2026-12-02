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
import { useNavigation } from "@react-navigation/native";
import Feather from "react-native-vector-icons/Feather";
import ReactNativeHapticFeedback from "react-native-haptic-feedback";
import Animated, { 
  useSharedValue, 
  useAnimatedStyle, 
  withSpring, 
  interpolateColor 
} from "react-native-reanimated";
import { useOutfits, useUser, useWardrobe } from "@/api/hooks";
import type { ApiWardrobeItem } from "@/api/types";
import { useMirror } from "@/context/MirrorContext";
import { useAuth as useAuthState } from "@/context/AuthContext";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import { SCREEN_WIDTH, FLOATING_CTA_CLEARANCE } from '@/constants/layout';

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
        [colors.mutedForeground, colors.primary]
      ),
    };
  });

  const trackStyle = useAnimatedStyle(() => {
    return {
      backgroundColor: interpolateColor(
        offset.value,
        [0, 1],
        [colors.card, colors.brassSubtle]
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
        : "add them for better suggestions",
      onPress: () => navigation.navigate("ProfileSetup"),
    },
    {
      icon: "sliders",
      label: "Style profile",
      status: user?.moodKeywords.length ? user.moodKeywords.join(" · ") : "not set up yet",
      onPress: () => navigation.navigate("Interview"),
    },
    {
      icon: "monitor",
      label: "Smart mirror",
      status:
        mirror.status === "connected"
          ? `${mirror.screenName ?? "mirror"} · ${mirror.screenOnline ? "online" : "offline"}`
          : "not paired",
      onPress: () => navigation.navigate("ScreenRemote"),
    },
    {
      icon: "user",
      label: "Account",
      status: session ? user?.email ?? session.user.email ?? "signed in" : "guest — sign in to keep your own wardrobe",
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
          label: 'most-worn piece',
          value: top.name,
          stat: `${top.timesWorn}×`,
          color: '#1A1A2A',
          copy: top.timesWorn ? 'your most reached-for piece' : 'nothing worn yet',
        },
        {
          label: 'pieces catalogued',
          value: `${wardrobe.length} item${wardrobe.length === 1 ? '' : 's'}`,
          stat: `${wardrobe.filter((i) => i.image).length}`,
          color: '#1A2218',
          copy: 'photographed into your wardrobe',
        },
      ]
    : [];

  const dusty = [...wardrobe]
    .sort((a, b) => a.timesWorn - b.timesWorn)
    .slice(0, 3)
    .map((i) => ({ name: i.name, color: i.color, times: i.timesWorn, image: i.image }));

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad + 8 }]}>
        <View style={styles.headerLeft}>
          {/* Shown only when this was pushed over something — as a tab there
              is nothing behind it, and a dead back arrow is worse than none. */}
          {navigation.canGoBack() && (
            <TouchableOpacity
              style={[styles.iconBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => navigation.goBack()}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Feather name="chevron-left" size={18} color={colors.primary} />
            </TouchableOpacity>
          )}
          <Text style={[styles.screenTitle, { color: colors.text }]}>The Identity</Text>
        </View>

      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE }]}
      >
        <View style={[styles.styleCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.colorStripes}>
            {(user?.palette.length ? user.palette : [colors.border]).map((color, i) => (
              <View key={i} style={[styles.colorStripe, { backgroundColor: color }]} />
            ))}
          </View>
          <View style={styles.styleCardContent}>
            <Text style={[styles.styleCardKeyword, { color: colors.text }]} numberOfLines={1}>
              {user?.name ?? "—"}
            </Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground, textTransform: "none", letterSpacing: 0.3 }]}>
              {user ? [user.handle, session ? user.email : "guest"].filter(Boolean).join(" · ") : "loading…"}
            </Text>
            {!!user?.moodKeywords.length && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {user.moodKeywords.map((k) => (
                  <View key={k} style={{ borderWidth: 1, borderColor: colors.brassSubtle, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 }}>
                    <Text style={{ color: colors.primary, fontFamily: "Inter_400Regular", fontSize: 11 }}>{k}</Text>
                  </View>
                ))}
              </View>
            )}
            <View style={styles.styleCardStats}>
              <View style={styles.statItem}>
                <Text style={[styles.statNum, { color: colors.text }]}>{wardrobe.length}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>items</Text>
              </View>
              <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
              <View style={styles.statItem}>
                <Text style={[styles.statNum, { color: colors.text }]}>{outfits.length}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>outfits</Text>
              </View>
              <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
              <View style={styles.statItem}>
                <Text style={[styles.statNum, { color: colors.text }]}>{utilised === null ? "—" : `${utilised}%`}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>worn</Text>
              </View>
            </View>
            <TouchableOpacity
              style={[styles.exportBtn, { borderColor: colors.brassSubtle, backgroundColor: colors.brassGlow }]}
              onPress={() => navigation.navigate("Interview")}
            >
              <Feather name="edit-2" size={11} color={colors.primary} />
              <Text style={[styles.exportBtnText, { color: colors.primary }]}>
                {user?.moodKeywords.length ? "edit style profile" : "set up your style profile"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Style DNA</Text>
            <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
              {dna ? `from your ${wardrobe.length} pieces` : ""}
            </Text>
          </View>
          {!dna ? (
            <Text style={[styles.emptyRail, { color: colors.mutedForeground }]}>
              add at least 3 pieces to your wardrobe to see your style DNA
            </Text>
          ) : (
          <View style={[styles.radarContainer, { height: radarSize }]}>
            <View style={styles.radarBackground}>
              {[0.25, 0.5, 0.75, 1].map((scale) => (
                <View
                  key={scale}
                  style={[
                    styles.radarRing,
                    {
                      width: radarRadius * 2 * scale,
                      height: radarRadius * 2 * scale,
                      borderRadius: radarRadius * scale,
                      borderColor: colors.border,
                    },
                  ]}
                />
              ))}
            </View>

            {dna!.map((dim, i) => {
              const axisEnd = getAxisPoint(i, dna!.length, radarRadius);
              const labelPoint = getAxisPoint(i, dna!.length, radarRadius + 28);
              const oppPoint = getAxisPoint(i, dna!.length, radarRadius + 28);
              return (
                <React.Fragment key={i}>
                  <View
                    style={[
                      styles.radarAxis,
                      {
                        position: "absolute",
                        left: radarCenter,
                        top: radarCenter,
                        width: radarRadius,
                        height: 0.5,
                        transformOrigin: "left center",
                        backgroundColor: colors.border,
                        transform: [
                          { rotate: `${(i / dna!.length) * 360 - 90}deg` },
                        ],
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.radarLabel,
                      {
                        position: "absolute",
                        left: labelPoint.x - 30,
                        top: labelPoint.y - 8,
                        color: colors.mutedForeground,
                      },
                    ]}
                  >
                    {dim.label}
                  </Text>
                </React.Fragment>
              );
            })}

            <View style={styles.radarFill}>
              {dna!.map((dim, i) => {
                const pt = getRadarPoint(i, dim.value, dna!.length, radarRadius);
                const size = 8;
                return (
                  <View
                    key={i}
                    style={[
                      styles.radarDot,
                      {
                        position: "absolute",
                        left: pt.x - size / 2,
                        top: pt.y - size / 2,
                        width: size,
                        height: size,
                        backgroundColor: colors.primary,
                      },
                    ]}
                  />
                );
              })}
            </View>
          </View>
          )}
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Reusability</Text>
            <View style={styles.sustainRow}>
              <Feather name="wind" size={13} color="#6A9A6A" />
              <Text style={[styles.sustainScore, { color: '#6A9A6A' }]}>{utilised === null ? "—" : `${utilised}%`}</Text>
              <Text style={[styles.sustainLabel, { color: colors.mutedForeground }]}>of your pieces worn</Text>
            </View>
          </View>

          <Text style={[styles.subLabel, { color: colors.primary }]}>most loved</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.itemRail}>
            {!mostLoved.length && (
              <Text style={[styles.emptyRail, { color: colors.mutedForeground }]}>
                nothing worn yet
              </Text>
            )}
            {mostLoved.map((item, i) => (
              <View key={i} style={[styles.reusabilityCard, styles.lovedCard, { backgroundColor: theme === 'dark' ? '#161208' : colors.card, borderColor: colors.brassSubtle }]}>
                {item.image ? (
                  <Image source={{ uri: item.image }} style={styles.reusabilityBlock} resizeMode="cover" />
                ) : (
                  <View style={[styles.reusabilityBlock, { backgroundColor: item.color }]} />
                )}
                <Text style={[styles.reusabilityName, { color: colors.text }]} numberOfLines={2}>{item.name}</Text>
                <Text style={[styles.reusabilityTimes, { color: colors.primary }]}>{item.times}× worn</Text>
              </View>
            ))}
          </ScrollView>

          <Text style={[styles.subLabel, { color: colors.mutedForeground }]}>collecting dust</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.itemRail}>
            {!dusty.length && (
              <Text style={[styles.emptyRail, { color: colors.mutedForeground }]}>
                add pieces to see what you neglect
              </Text>
            )}
            {dusty.map((item, i) => (
              <View key={i} style={[styles.reusabilityCard, styles.dustyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {item.image ? (
                  <Image source={{ uri: item.image }} style={[styles.reusabilityBlock, { opacity: 0.6 }]} resizeMode="cover" />
                ) : (
                  <View style={[styles.reusabilityBlock, { backgroundColor: item.color, opacity: 0.5 }]} />
                )}
                <Text style={[styles.reusabilityName, { color: colors.text, opacity: 0.6 }]} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={[styles.reusabilityTimes, { color: colors.mutedForeground }]}>{item.times}× worn</Text>
              </View>
            ))}
          </ScrollView>
        </View>

        {!!yearInStyle.length && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Year in Style</Text>
            <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>{year}</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.yearRail}>
            {yearInStyle.map((card, i) => (
              <View key={i} style={[styles.yearCard, { backgroundColor: theme === 'dark' ? card.color : colors.card, borderColor: colors.border }]}>
                <Text style={[styles.yearCardLabel, { color: colors.mutedForeground }]}>{card.label}</Text>
                <Text style={[styles.yearCardStat, { color: colors.primary }]}>{card.stat}</Text>
                <Text style={[styles.yearCardValue, { color: colors.text }]}>{card.value}</Text>
                <Text style={[styles.yearCardCopy, { color: colors.mutedForeground }]}>{card.copy}</Text>
              </View>
            ))}
          </ScrollView>
        </View>
        )}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Settings</Text>
          <View style={styles.settingsTiles}>
            <View style={[styles.settingsTile, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.settingsTileIcon, { backgroundColor: colors.brassSubtle, borderColor: colors.brassGlow }]}>
                <Feather name={theme === 'dark' ? "moon" : "sun"} size={16} color={colors.primary} />
              </View>
              <Text style={[styles.settingsTileLabel, { color: colors.text }]}>Appearance</Text>
              <Text style={[styles.settingsTileStatus, { color: colors.mutedForeground }]}>{theme === 'dark' ? 'Dark Mode' : 'Beige & Sage'}</Text>
              <CylindricalToggle 
                value={theme === 'light'} 
                onValueChange={(v) => setTheme(v ? 'light' : 'dark')} 
              />
            </View>

            {settingsData.map((tile) => (
              <TouchableOpacity
                key={tile.label}
                disabled={!tile.onPress}
                onPress={() => {
                  ReactNativeHapticFeedback.trigger("impactLight");
                  tile.onPress?.();
                }}
                style={[styles.settingsTile, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={[styles.settingsTileIcon, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Feather name={tile.icon as any} size={16} color={colors.primary} />
                </View>
                <Text style={[styles.settingsTileLabel, { color: colors.text }]}>{tile.label}</Text>
                <Text style={[styles.settingsTileStatus, { color: colors.mutedForeground }]} numberOfLines={1}>{tile.status}</Text>
                {tile.onPress && <Feather name="chevron-right" size={13} color={colors.mutedForeground} style={{ marginLeft: "auto" }} />}
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              onPress={handleSignOut}
              style={[
                styles.settingsTile,
                {
                  backgroundColor: colors.card,
                  borderColor: 'rgba(229,132,63,0.3)',
                  marginTop: 6,
                },
              ]}
              activeOpacity={0.8}
            >
              <View style={[styles.settingsTileIcon, { backgroundColor: 'rgba(229,132,63,0.12)', borderColor: 'rgba(229,132,63,0.3)' }]}>
                <Feather name="log-out" size={16} color="#E5843F" />
              </View>
              <Text style={[styles.settingsTileLabel, { color: "#E5843F", fontWeight: "600" }]}>{session ? "Log Out" : "Sign in"}</Text>
              <Feather name="chevron-right" size={13} color="#E5843F" style={{ marginLeft: "auto" }} />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#090909",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  screenTitle: {
    fontFamily: "CormorantGaramond_700Bold",
    fontSize: 22,
    color: "#F0ECE4",
    letterSpacing: 0.3,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#141414",
    borderWidth: 0.5,
    borderColor: "#2A2A2A",
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    paddingHorizontal: 20,
    gap: 28,
  },
  styleCard: {
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
  },
  colorStripes: {
    height: 14,
    flexDirection: "row",
  },
  colorStripe: {
    flex: 1,
  },
  styleCardOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(9,9,9,0.55)",
  },
  styleCardContent: {
    padding: 20,
    gap: 10,
  },
  styleCardKeyword: {
    fontFamily: "CormorantGaramond_700Bold",
    fontSize: 32,
    color: "#F0ECE4",
    letterSpacing: -0.5,
  },
  styleCardStats: {
    flexDirection: "row",
    alignItems: "center",
    gap: 0,
  },
  statItem: {
    alignItems: "center",
    gap: 1,
    paddingHorizontal: 12,
  },
  statNum: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 16,
    color: "#F0ECE4",
  },
  statLabel: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "rgba(240,236,228,0.5)",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  statDivider: {
    width: 0.5,
    height: 28,
    backgroundColor: "rgba(240,236,228,0.2)",
  },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: "rgba(201,168,76,0.4)",
    backgroundColor: "rgba(201,168,76,0.1)",
  },
  exportBtnText: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    color: "#C9A84C",
    letterSpacing: 0.5,
  },
  section: {
    gap: 14,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  sectionTitle: {
    fontFamily: "CormorantGaramond_600SemiBold",
    fontSize: 20,
    color: "#F0ECE4",
    letterSpacing: 0.3,
  },
  sectionSub: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "#A3A3A3",
    letterSpacing: 0.5,
  },
  radarContainer: {
    width: width - 40,
    position: "relative",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  radarBackground: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  radarRing: {
    position: "absolute",
    borderWidth: 0.5,
    borderColor: "rgba(201,168,76,0.12)",
  },
  radarAxis: {
    backgroundColor: "rgba(201,168,76,0.15)",
  },
  radarLabel: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "#A3A3A3",
    width: 60,
    textAlign: "center",
  },
  radarFill: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  radarDot: {
    borderRadius: 4,
    backgroundColor: "#C9A84C",
  },
  sustainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  sustainScore: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
    color: "#6A9A6A",
  },
  sustainLabel: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "#A3A3A3",
  },
  subLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  itemRail: {
    marginHorizontal: -20,
  },
  emptyRail: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    paddingVertical: 20,
    paddingHorizontal: 4,
  },
  reusabilityCard: {
    width: 110,
    borderRadius: 14,
    borderWidth: 0.5,
    padding: 10,
    gap: 8,
    marginLeft: 20,
  },
  lovedCard: {
    backgroundColor: "#161208",
    borderColor: "rgba(201,168,76,0.2)",
  },
  dustyCard: {
    backgroundColor: "#111111",
    borderColor: "#1A1A1A",
  },
  reusabilityBlock: {
    width: "100%",
    height: 50,
    borderRadius: 8,
  },
  reusabilityName: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "#E0D8CC",
    lineHeight: 15,
  },
  reusabilityTimes: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "#C9A84C",
  },
  yearRail: {
    marginHorizontal: -20,
  },
  yearCard: {
    width: 200,
    height: 200,
    borderRadius: 18,
    borderWidth: 0.5,
    borderColor: "#1A1A1A",
    padding: 20,
    gap: 8,
    justifyContent: "flex-end",
    marginLeft: 20,
  },
  yearCardLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    color: "#A3A3A3",
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },
  yearCardStat: {
    fontFamily: "CormorantGaramond_700Bold",
    fontSize: 40,
    color: "#C9A84C",
    letterSpacing: -1,
    lineHeight: 44,
  },
  yearCardValue: {
    fontFamily: "CormorantGaramond_600SemiBold",
    fontSize: 16,
    color: "#F0ECE4",
  },
  yearCardCopy: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "#A3A3A3",
    lineHeight: 15,
  },
  settingsTiles: {
    gap: 6,
  },
  settingsTile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#111111",
    borderWidth: 0.5,
    borderColor: "#1A1A1A",
    borderRadius: 14,
    padding: 14,
  },
  settingsTileIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#1F1A0D",
    borderWidth: 0.5,
    borderColor: "rgba(201,168,76,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  settingsTileLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    color: "#E0D8CC",
  },
  settingsTileStatus: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    color: "#A3A3A3",
    flex: 1,
    textAlign: "right",
    marginLeft: "auto" as any,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  settingsSheet: {
    backgroundColor: "#111111",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    gap: 20,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    backgroundColor: "#2A2A2A",
    borderRadius: 2,
    alignSelf: "center",
  },
  settingsSheetTitle: {
    fontFamily: "CormorantGaramond_700Bold",
    fontSize: 22,
    color: "#F0ECE4",
  },
  settingsSheetBody: {
    gap: 12,
  },
  settingsSheetNote: {
    fontFamily: "Inter_400Regular",
    fontSize: 14,
    color: "#D1D1D1",
    lineHeight: 22,
  },
  settingsSheetClose: {
    backgroundColor: "#C9A84C",
    borderRadius: 12,
    padding: 14,
    alignItems: "center",
  },
  settingsSheetCloseText: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    color: "#0A0A0A",
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  linkButton: {
    marginTop: 10,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(201,168,76,0.6)",
    alignItems: "center",
  },
  linkButtonText: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    color: "#C9A84C",
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },
  customToggleTrack: {
    width: 48,
    height: 26,
    borderRadius: 13,
    padding: 2,
    justifyContent: "center",
  },
  customToggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
});
