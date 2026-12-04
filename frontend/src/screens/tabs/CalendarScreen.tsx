/**
 * The Calendar: your plans (PlannedDay) and the look saved for each day
 * (Outfit.forDate), week or month at a time. Everything here is read from and
 * written to the backend: /api/calendar and /api/outfits.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import {
  useAmbient,
  useCalendar,
  useDailyWeather,
  useDeleteOutfit,
  useDeletePlannedDay,
  useOutfits,
  useSaveOutfit,
  useSavePlannedDay,
  useUser,
  useWardrobe,
} from '@/api/hooks';
import type { ApiOutfit } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { FLOATING_CTA_CLEARANCE } from '@/constants/layout';
import { useColors } from '@/hooks/useColors';
import { weatherIcon } from '@/lib/ambient';
import { addDays, fromISODate, localISODate } from '@/lib/dates';
import { ScreenHeader, Segmented } from '@/components/ui';

const DAY_ABR = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const PLAN_COLORS = ['#7EB89A', '#C9A84C', '#9EB4E0', '#C48A9A', '#B48CFF', '#E5843F'];

const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));

export default function CalendarScreen() {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const today = localISODate();

  const { data: calendar, isLoading: calLoading, isError: calError, refetch: refetchCal } = useCalendar();
  const { data: outfits } = useOutfits();
  const { data: wardrobe } = useWardrobe();
  const { data: user } = useUser();
  const { data: ambient } = useAmbient();
  const daily = useDailyWeather();
  /** The day tapped on Home, if that's how we got here. */
  const wanted: string | undefined = useRoute<any>().params?.date;
  const savePlan = useSavePlannedDay();
  const deletePlan = useDeletePlannedDay();
  const saveOutfit = useSaveOutfit();
  const deleteOutfit = useDeleteOutfit();

  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(() => (wanted ? fromISODate(wanted) : new Date()));
  const [selected, setSelected] = useState(wanted ?? today);
  const [planDraft, setPlanDraft] = useState<{ label: string; color: string } | null>(null);
  const [builder, setBuilder] = useState<{ headline: string; itemIds: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!wanted) return;
    setSelected(wanted);
    setAnchor(fromISODate(wanted));
  }, [wanted]);

  const plansByDate = useMemo(() => new Map(calendar.days.map((d) => [d.date, d])), [calendar.days]);
  const outfitByDate = useMemo(() => {
    const m = new Map<string, ApiOutfit>();
    for (const o of outfits) if (!m.has(o.date)) m.set(o.date, o);
    return m;
  }, [outfits]);

  const weekStart = mondayOf(anchor);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const monthGridStart = mondayOf(monthStart);
  const monthDays = Array.from({ length: 42 }, (_, i) => addDays(monthGridStart, i));

  const plan = plansByDate.get(selected);
  const look = outfitByDate.get(selected);
  const selDate = fromISODate(selected);
  const isPast = selected < today;

  // The weather of the day being looked at: live for today, the day's high and low otherwise.
  const dayWeather = daily.data?.[selected];
  const weather =
    selected === today && ambient
      ? { icon: weatherIcon(ambient.code, ambient.isDay), text: `${ambient.temperature}° ${ambient.label.toLowerCase()}` }
      : dayWeather
        ? { icon: weatherIcon(dayWeather.code), text: `${dayWeather.high}° / ${dayWeather.low}° ${dayWeather.label.toLowerCase()}` }
        : daily.isLoading
          ? null
          : { icon: 'cloud-off', text: daily.isError ? 'Weather unavailable' : 'No forecast yet' };

  const shift = (dir: number) => {
    ReactNativeHapticFeedback.trigger('selection');
    setAnchor((a) => (mode === 'week' ? addDays(a, 7 * dir) : new Date(a.getFullYear(), a.getMonth() + dir, 1)));
  };

  const pick = (iso: string) => {
    ReactNativeHapticFeedback.trigger('selection');
    setSelected(iso);
    setPlanDraft(null);
    setError(null);
  };

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      ReactNativeHapticFeedback.trigger('notificationSuccess');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something went wrong');
    }
  };

  const palette = user?.palette.length ? [...new Set([...user.palette, ...PLAN_COLORS])].slice(0, 8) : PLAN_COLORS;
  const headerLabel =
    mode === 'week'
      ? `${weekDays[0].toLocaleDateString([], { day: 'numeric', month: 'short' })} – ${weekDays[6].toLocaleDateString([], { day: 'numeric', month: 'short' })}`
      : anchor.toLocaleDateString([], { month: 'long', year: 'numeric' });

  const DayCell = ({ d, compact }: { d: Date; compact?: boolean }) => {
    const iso = localISODate(d);
    const p = plansByDate.get(iso);
    const o = outfitByDate.get(iso);
    const isSel = iso === selected;
    const isToday = iso === today;
    const outOfMonth = mode === 'month' && d.getMonth() !== anchor.getMonth();
    return (
      <TouchableOpacity
        key={iso}
        onPress={() => pick(iso)}
        accessibilityLabel={`${d.toDateString()}${p ? `, ${p.label}` : ''}${o ? ', look saved' : ''}`}
        style={[
          compact ? st.monthCell : st.weekCell,
          {
            borderColor: isSel ? colors.text : isToday ? colors.brass : colors.hairline,
            backgroundColor: isSel ? colors.text : colors.card,
            opacity: outOfMonth ? 0.35 : 1,
          },
        ]}
      >
        {!compact && (
          <Text style={[st.cellDay, { color: isSel ? colors.background : colors.mutedForeground }]}>
            {DAY_ABR[(d.getDay() + 6) % 7]}
          </Text>
        )}
        <Text style={[st.cellNum, { color: isSel ? colors.background : isToday ? colors.brassText : colors.text, fontFamily: isToday || isSel ? 'SchibstedGrotesk_600SemiBold' : 'SchibstedGrotesk_400Regular' }]}>
          {d.getDate()}
        </Text>
        <View style={st.cellMarks}>
          {p && <View style={[st.mark, { backgroundColor: p.colors[0] ?? colors.brass }]} />}
          {o && <Feather name="layers" size={compact ? 8 : 10} color={isSel ? colors.background : colors.mutedForeground} />}
        </View>
      </TouchableOpacity>
    );
  };

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const bottomPad = Platform.OS === 'web' ? 34 : insets.bottom;

  return (
    <View style={[st.root, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={[st.content, { paddingTop: topPad + 8, paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE }]}>
        <ScreenHeader
          title="Plan"
          onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
          eyebrow={mode === 'week' ? 'This week' : 'This month'}
          style={{ marginBottom: 0 }}
          right={
            weather ? (
              <View style={[st.weather, { borderColor: colors.hairline, backgroundColor: colors.card }]}>
                <Feather name={weather.icon} size={14} color={colors.brassText} />
                <Text style={[st.weatherText, { color: colors.text }]}>{weather.text}</Text>
              </View>
            ) : undefined
          }
        />

        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
        />

        <View style={st.navRow}>
          <TouchableOpacity onPress={() => shift(-1)} style={[st.navBtn, { borderColor: colors.hairline, backgroundColor: colors.card }]} accessibilityLabel="Previous">
            <Feather name="chevron-left" size={18} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setAnchor(new Date()); pick(today); }}>
            <Text style={[st.navLabel, { color: colors.text }]}>{headerLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => shift(1)} style={[st.navBtn, { borderColor: colors.hairline, backgroundColor: colors.card }]} accessibilityLabel="Next">
            <Feather name="chevron-right" size={18} color={colors.text} />
          </TouchableOpacity>
        </View>

        {mode === 'month' && (
          <View style={st.dayNames}>
            {DAY_ABR.map((d, i) => (
              <Text key={i} style={[st.dayName, { color: colors.mutedForeground }]}>{d}</Text>
            ))}
          </View>
        )}
        {calLoading ? (
          <ActivityIndicator color={colors.brass} style={{ marginVertical: 20 }} />
        ) : calError ? (
          <TouchableOpacity onPress={() => refetchCal()} style={{ alignItems: 'center', marginVertical: 16 }}>
            <Text style={[st.muted, { color: colors.mutedForeground }]}>Couldn't load your calendar — tap to retry</Text>
          </TouchableOpacity>
        ) : mode === 'week' ? (
          <View style={st.grid}>{weekDays.map((d) => <DayCell key={d.toISOString()} d={d} />)}</View>
        ) : (
          <View style={st.grid}>{monthDays.map((d) => <DayCell key={d.toISOString()} d={d} compact />)}</View>
        )}

        {/* ── Selected day ── */}
        <View style={[st.dayCard, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <Text style={[st.dayTitle, { color: colors.text }]}>
            {selDate.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
          </Text>

          <Text style={[st.section, { color: colors.brassText }]}>Plan</Text>
          {planDraft ? (
            <View style={{ gap: 10 }}>
              <TextInput
                value={planDraft.label}
                onChangeText={(label) => setPlanDraft((d) => (d ? { ...d, label } : d))}
                placeholder="e.g. interview, dinner with friends"
                placeholderTextColor={colors.mutedForeground}
                maxLength={60}
                autoFocus
                accessibilityLabel="Plan"
                style={[st.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }]}
              />
              <View style={st.colorRow}>
                {palette.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setPlanDraft((d) => (d ? { ...d, color: c } : d))}
                    style={[st.colorDot, { backgroundColor: c, borderColor: planDraft.color === c ? colors.text : 'transparent' }]}
                    accessibilityLabel={`colour ${c}`}
                  />
                ))}
              </View>
              <View style={st.btnRow}>
                <TouchableOpacity style={[st.btn, { borderColor: colors.hairline }]} onPress={() => setPlanDraft(null)}>
                  <Text style={[st.btnText, { color: colors.mutedForeground }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[st.btn, { backgroundColor: colors.brass, borderColor: colors.brass }]}
                  disabled={!planDraft.label.trim() || savePlan.isPending}
                  onPress={() =>
                    run(async () => {
                      await savePlan.mutateAsync({ date: selected, label: planDraft.label.trim(), colors: [planDraft.color], outfitId: look?.id ?? null });
                      setPlanDraft(null);
                    })
                  }
                >
                  <Text style={[st.btnText, { color: colors.onBrass }]}>{savePlan.isPending ? 'Saving…' : 'Save plan'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : plan ? (
            <View style={st.planRow}>
              <View style={[st.mark, { backgroundColor: plan.colors[0] ?? colors.brass, width: 12, height: 12, borderRadius: 6 }]} />
              <Text style={[st.planText, { color: colors.text }]}>{plan.label}</Text>
              <TouchableOpacity onPress={() => setPlanDraft({ label: plan.label, color: plan.colors[0] ?? palette[0] })} accessibilityLabel="Edit plan">
                <Feather name="edit-2" size={14} color={colors.mutedForeground} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => run(() => deletePlan.mutateAsync(selected))} accessibilityLabel="Remove plan">
                <Feather name="x" size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity onPress={() => setPlanDraft({ label: '', color: palette[0] })} style={st.addRow}>
              <Feather name="plus" size={16} color={colors.brassText} />
              <Text style={[st.addText, { color: colors.brassText }]}>Add a plan for this day</Text>
            </TouchableOpacity>
          )}

          <Text style={[st.section, { color: colors.brassText }]}>Look</Text>
          {look ? (
            <>
              <Text style={[st.lookTitle, { color: colors.text }]}>{look.headline}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {look.itemDetails.map((it) => (
                  <TouchableOpacity key={it.id} onPress={() => navigation.navigate('ClothingCategory', { itemId: it.id })} style={{ width: 92 }}>
                    <GarmentPhoto uri={it.image} color={it.color} label={it.colorName} style={st.lookPhoto} iconSize={16} />
                    <Text style={[st.lookItem, { color: colors.mutedForeground }]} numberOfLines={1}>{it.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <View style={st.btnRow}>
                <TouchableOpacity style={[st.btn, { borderColor: colors.hairline }]} onPress={() => setBuilder({ headline: look.headline, itemIds: look.itemDetails.map((i) => i.id) })}>
                  <Text style={[st.btnText, { color: colors.text }]}>Change</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[st.btn, { borderColor: colors.hairline }]} onPress={() => run(() => deleteOutfit.mutateAsync(look.id))}>
                  <Text style={[st.btnText, { color: colors.mutedForeground }]}>Remove look</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={[st.muted, { color: colors.mutedForeground }]}>{isPast ? 'No look was saved for this day.' : 'No look planned yet.'}</Text>
              {!isPast && (
                <View style={st.btnRow}>
                  {selected === today && (
                    <TouchableOpacity style={[st.btn, { backgroundColor: colors.brass, borderColor: colors.brass }]} onPress={() => navigation.navigate('Stylist')}>
                      <Feather name="star" size={15} color={colors.onBrass} />
                      <Text style={[st.btnText, { color: colors.onBrass }]}>Let ZORA pick</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[st.btn, { borderColor: colors.hairline, backgroundColor: colors.background }]}
                    onPress={() => setBuilder({ headline: plan ? `for ${plan.label}` : '', itemIds: [] })}
                    disabled={!wardrobe.length}
                  >
                    <Feather name="grid" size={15} color={colors.text} />
                    <Text style={[st.btnText, { color: colors.text }]}>{wardrobe.length ? 'From wardrobe' : 'Add clothes first'}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}
          {!!error && <Text style={[st.error, { color: colors.danger }]}>{error}</Text>}
        </View>
      </ScrollView>

      {/* ── Build a look from the wardrobe ── */}
      <Modal visible={!!builder} transparent animationType="slide" onRequestClose={() => setBuilder(null)}>
        <View style={st.sheetBackdrop}>
          <View style={[st.sheet, { backgroundColor: colors.background, paddingBottom: bottomPad + 16 }]}>
            <Text style={[st.dayTitle, { color: colors.text }]}>Look for {selDate.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
            <TextInput
              value={builder?.headline ?? ''}
              onChangeText={(headline) => setBuilder((b) => (b ? { ...b, headline } : b))}
              placeholder="Name this look"
              placeholderTextColor={colors.mutedForeground}
              maxLength={80}
              accessibilityLabel="Look name"
              style={[st.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }]}
            />
            <Text style={[st.muted, { color: colors.mutedForeground, textAlign: 'left' }]}>Tap the pieces to wear ({builder?.itemIds.length ?? 0} chosen)</Text>
            <ScrollView contentContainerStyle={st.pickGrid}>
              {wardrobe.map((it) => {
                const on = builder?.itemIds.includes(it.id);
                return (
                  <TouchableOpacity
                    key={it.id}
                    style={[st.pickCell, { borderColor: on ? colors.brass : colors.hairline, backgroundColor: colors.card }]}
                    onPress={() =>
                      setBuilder((b) => (b ? { ...b, itemIds: on ? b.itemIds.filter((x) => x !== it.id) : [...b.itemIds, it.id] } : b))
                    }
                    accessibilityLabel={`${it.name}${on ? ', chosen' : ''}`}
                  >
                    <GarmentPhoto uri={it.image} color={it.color} label={it.colorName} style={st.pickPhoto} iconSize={14} />
                    {on && (
                      <View style={[st.pickTick, { backgroundColor: colors.brass }]}>
                        <Feather name="check" size={12} color={colors.onBrass} />
                      </View>
                    )}
                    <Text style={[st.lookItem, { color: colors.text }]} numberOfLines={1}>{it.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={st.btnRow}>
              <TouchableOpacity style={[st.btn, { borderColor: colors.hairline }]} onPress={() => setBuilder(null)}>
                <Text style={[st.btnText, { color: colors.mutedForeground }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[st.btn, { backgroundColor: colors.brass, borderColor: colors.brass, opacity: builder?.itemIds.length ? 1 : 0.5 }]}
                disabled={!builder?.itemIds.length || saveOutfit.isPending}
                onPress={() =>
                  builder &&
                  run(async () => {
                    await saveOutfit.mutateAsync({ date: selected, headline: builder.headline.trim() || 'my look', itemIds: builder.itemIds });
                    setBuilder(null);
                  })
                }
              >
                <Text style={[st.btnText, { color: colors.onBrass }]}>{saveOutfit.isPending ? 'Saving…' : 'Save look'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, gap: 14 },
  weather: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, height: 36 },
  weatherText: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13 },
  navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  navLabel: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
  dayNames: { flexDirection: 'row' },
  dayName: { flex: 1, textAlign: 'center', fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 },
  weekCell: { width: '13%', marginHorizontal: '0.64%', aspectRatio: 0.62, borderWidth: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 4 },
  monthCell: { width: '13%', marginHorizontal: '0.64%', aspectRatio: 1, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 3 },
  cellDay: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 11 },
  cellNum: { fontSize: 16 },
  cellMarks: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 10 },
  mark: { width: 8, height: 8, borderRadius: 4 },
  dayCard: { borderWidth: 1, borderRadius: 22, padding: 18, gap: 10, marginTop: 4 },
  dayTitle: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 20 },
  section: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13, marginTop: 8 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  planText: { flex: 1, fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 15 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  addText: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 14 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, height: 48, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 16 },
  colorRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  colorDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24, borderWidth: 1 },
  btnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
  lookTitle: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 16 },
  lookPhoto: { width: 92, height: 110, borderRadius: 14 },
  lookItem: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, marginTop: 6 },
  muted: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14 },
  error: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '85%', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 22, gap: 12 },
  pickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 6 },
  pickCell: { width: '30.5%', borderWidth: 1.5, borderRadius: 16, padding: 6 },
  pickPhoto: { width: '100%', aspectRatio: 0.85, borderRadius: 10 },
  pickTick: { position: 'absolute', top: 10, right: 10, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
