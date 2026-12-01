/**
 * The Calendar: your plans (PlannedDay) and the look saved for each day
 * (Outfit.forDate), week or month at a time. Everything here is read from and
 * written to the backend: /api/calendar and /api/outfits.
 */
import React, { useMemo, useState } from 'react';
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
import { useNavigation } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import {
  useAmbient,
  useCalendar,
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
import { addDays, fromISODate, localISODate } from '@/lib/dates';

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
  const savePlan = useSavePlannedDay();
  const deletePlan = useDeletePlannedDay();
  const saveOutfit = useSaveOutfit();
  const deleteOutfit = useDeleteOutfit();

  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(() => new Date());
  const [selected, setSelected] = useState(today);
  const [planDraft, setPlanDraft] = useState<{ label: string; color: string } | null>(null);
  const [builder, setBuilder] = useState<{ headline: string; itemIds: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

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
            borderColor: isSel ? colors.primary : colors.border,
            backgroundColor: isSel ? colors.brassGlow : colors.card,
            opacity: outOfMonth ? 0.35 : 1,
          },
        ]}
      >
        <Text style={[st.cellNum, { color: isToday ? colors.primary : colors.text, fontFamily: isToday ? 'Inter_600SemiBold' : 'Inter_400Regular' }]}>
          {d.getDate()}
        </Text>
        <View style={st.cellMarks}>
          {p && <View style={[st.mark, { backgroundColor: p.colors[0] ?? colors.primary }]} />}
          {o && <Feather name="layers" size={compact ? 8 : 10} color={colors.mutedForeground} />}
        </View>
      </TouchableOpacity>
    );
  };

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const bottomPad = Platform.OS === 'web' ? 34 : insets.bottom;

  return (
    <View style={[st.root, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={[st.content, { paddingTop: topPad + 8, paddingBottom: bottomPad + FLOATING_CTA_CLEARANCE }]}>
        <View style={st.header}>
          <Text style={[st.title, { color: colors.text }]}>The Calendar</Text>
          {ambient && (
            <View style={[st.weather, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <Feather name={ambient.isDay ? 'sun' : 'moon'} size={12} color={colors.primary} />
              <Text style={[st.weatherText, { color: colors.text }]}>
                {ambient.temperature}° {ambient.label.toLowerCase()}
              </Text>
            </View>
          )}
        </View>

        <View style={[st.toggle, { borderColor: colors.border, backgroundColor: colors.card }]}>
          {(['week', 'month'] as const).map((m) => (
            <TouchableOpacity key={m} style={[st.toggleBtn, mode === m && { backgroundColor: colors.primary }]} onPress={() => setMode(m)}>
              <Text style={[st.toggleText, { color: mode === m ? colors.background : colors.mutedForeground }]}>{m}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={st.navRow}>
          <TouchableOpacity onPress={() => shift(-1)} style={[st.navBtn, { borderColor: colors.border }]} accessibilityLabel="Previous">
            <Feather name="chevron-left" size={16} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setAnchor(new Date()); pick(today); }}>
            <Text style={[st.navLabel, { color: colors.text }]}>{headerLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => shift(1)} style={[st.navBtn, { borderColor: colors.border }]} accessibilityLabel="Next">
            <Feather name="chevron-right" size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <View style={st.dayNames}>
          {DAY_ABR.map((d, i) => (
            <Text key={i} style={[st.dayName, { color: colors.mutedForeground }]}>{d}</Text>
          ))}
        </View>
        {calLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
        ) : calError ? (
          <TouchableOpacity onPress={() => refetchCal()} style={{ alignItems: 'center', marginVertical: 16 }}>
            <Text style={[st.muted, { color: colors.mutedForeground }]}>couldn't load your calendar — tap to retry</Text>
          </TouchableOpacity>
        ) : mode === 'week' ? (
          <View style={st.grid}>{weekDays.map((d) => <DayCell key={d.toISOString()} d={d} />)}</View>
        ) : (
          <View style={st.grid}>{monthDays.map((d) => <DayCell key={d.toISOString()} d={d} compact />)}</View>
        )}

        {/* ── Selected day ── */}
        <View style={[st.dayCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[st.dayTitle, { color: colors.text }]}>
            {selDate.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
          </Text>

          <Text style={[st.section, { color: colors.primary }]}>plan</Text>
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
                style={[st.input, { color: colors.text, borderColor: colors.border }]}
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
                <TouchableOpacity style={[st.btn, { borderColor: colors.border }]} onPress={() => setPlanDraft(null)}>
                  <Text style={[st.btnText, { color: colors.mutedForeground }]}>cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[st.btn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  disabled={!planDraft.label.trim() || savePlan.isPending}
                  onPress={() =>
                    run(async () => {
                      await savePlan.mutateAsync({ date: selected, label: planDraft.label.trim(), colors: [planDraft.color], outfitId: look?.id ?? null });
                      setPlanDraft(null);
                    })
                  }
                >
                  <Text style={[st.btnText, { color: colors.background }]}>{savePlan.isPending ? 'saving…' : 'save plan'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : plan ? (
            <View style={st.planRow}>
              <View style={[st.mark, { backgroundColor: plan.colors[0] ?? colors.primary, width: 10, height: 10 }]} />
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
              <Feather name="plus" size={14} color={colors.primary} />
              <Text style={[st.addText, { color: colors.primary }]}>add a plan for this day</Text>
            </TouchableOpacity>
          )}

          <Text style={[st.section, { color: colors.primary }]}>look</Text>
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
                <TouchableOpacity style={[st.btn, { borderColor: colors.border }]} onPress={() => setBuilder({ headline: look.headline, itemIds: look.itemDetails.map((i) => i.id) })}>
                  <Text style={[st.btnText, { color: colors.text }]}>change</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[st.btn, { borderColor: colors.border }]} onPress={() => run(() => deleteOutfit.mutateAsync(look.id))}>
                  <Text style={[st.btnText, { color: colors.mutedForeground }]}>remove look</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={[st.muted, { color: colors.mutedForeground }]}>{isPast ? 'no look was saved for this day' : 'no look planned yet'}</Text>
              {!isPast && (
                <View style={st.btnRow}>
                  {selected === today && (
                    <TouchableOpacity style={[st.btn, { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={() => navigation.navigate('Stylist')}>
                      <Text style={[st.btnText, { color: colors.background }]}>let ZORA pick</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[st.btn, { borderColor: colors.primary }]}
                    onPress={() => setBuilder({ headline: plan ? `for ${plan.label}` : '', itemIds: [] })}
                    disabled={!wardrobe.length}
                  >
                    <Text style={[st.btnText, { color: colors.primary }]}>{wardrobe.length ? 'build from wardrobe' : 'add clothes first'}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}
          {!!error && <Text style={[st.error, { color: colors.destructive }]}>{error}</Text>}
        </View>
      </ScrollView>

      {/* ── Build a look from the wardrobe ── */}
      <Modal visible={!!builder} transparent animationType="slide" onRequestClose={() => setBuilder(null)}>
        <View style={st.sheetBackdrop}>
          <View style={[st.sheet, { backgroundColor: colors.background, paddingBottom: bottomPad + 16 }]}>
            <Text style={[st.dayTitle, { color: colors.text }]}>look for {selDate.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
            <TextInput
              value={builder?.headline ?? ''}
              onChangeText={(headline) => setBuilder((b) => (b ? { ...b, headline } : b))}
              placeholder="name this look"
              placeholderTextColor={colors.mutedForeground}
              maxLength={80}
              accessibilityLabel="Look name"
              style={[st.input, { color: colors.text, borderColor: colors.border }]}
            />
            <Text style={[st.muted, { color: colors.mutedForeground, textAlign: 'left' }]}>tap the pieces to wear ({builder?.itemIds.length ?? 0} chosen)</Text>
            <ScrollView contentContainerStyle={st.pickGrid}>
              {wardrobe.map((it) => {
                const on = builder?.itemIds.includes(it.id);
                return (
                  <TouchableOpacity
                    key={it.id}
                    style={[st.pickCell, { borderColor: on ? colors.primary : colors.border }]}
                    onPress={() =>
                      setBuilder((b) => (b ? { ...b, itemIds: on ? b.itemIds.filter((x) => x !== it.id) : [...b.itemIds, it.id] } : b))
                    }
                    accessibilityLabel={`${it.name}${on ? ', chosen' : ''}`}
                  >
                    <GarmentPhoto uri={it.image} color={it.color} label={it.colorName} style={st.pickPhoto} iconSize={14} />
                    {on && (
                      <View style={[st.pickTick, { backgroundColor: colors.primary }]}>
                        <Feather name="check" size={10} color={colors.background} />
                      </View>
                    )}
                    <Text style={[st.lookItem, { color: colors.text }]} numberOfLines={1}>{it.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={st.btnRow}>
              <TouchableOpacity style={[st.btn, { borderColor: colors.border }]} onPress={() => setBuilder(null)}>
                <Text style={[st.btnText, { color: colors.mutedForeground }]}>cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[st.btn, { backgroundColor: colors.primary, borderColor: colors.primary, opacity: builder?.itemIds.length ? 1 : 0.5 }]}
                disabled={!builder?.itemIds.length || saveOutfit.isPending}
                onPress={() =>
                  builder &&
                  run(async () => {
                    await saveOutfit.mutateAsync({ date: selected, headline: builder.headline.trim() || 'my look', itemIds: builder.itemIds });
                    setBuilder(null);
                  })
                }
              >
                <Text style={[st.btnText, { color: colors.background }]}>{saveOutfit.isPending ? 'saving…' : 'save look'}</Text>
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'CormorantGaramond_700Bold', fontSize: 24 },
  weather: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  weatherText: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  toggle: { flexDirection: 'row', borderWidth: 1, borderRadius: 22, padding: 3 },
  toggleBtn: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 18 },
  toggleText: { fontFamily: 'Inter_500Medium', fontSize: 12, letterSpacing: 1 },
  navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  navLabel: { fontFamily: 'Inter_500Medium', fontSize: 14 },
  dayNames: { flexDirection: 'row' },
  dayName: { flex: 1, textAlign: 'center', fontFamily: 'Inter_400Regular', fontSize: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 },
  weekCell: { width: '13%', marginHorizontal: '0.64%', aspectRatio: 0.72, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 6 },
  monthCell: { width: '13%', marginHorizontal: '0.64%', aspectRatio: 1, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 3 },
  cellNum: { fontSize: 14 },
  cellMarks: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 10 },
  mark: { width: 7, height: 7, borderRadius: 4 },
  dayCard: { borderWidth: 1, borderRadius: 16, padding: 18, gap: 10, marginTop: 6 },
  dayTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 18 },
  section: { fontFamily: 'Inter_500Medium', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', marginTop: 6 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 15 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addText: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontFamily: 'Inter_400Regular', fontSize: 14 },
  colorRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  colorDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  btn: { flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 22, borderWidth: 1 },
  btnText: { fontFamily: 'Inter_500Medium', fontSize: 12, letterSpacing: 0.5 },
  lookTitle: { fontFamily: 'Inter_500Medium', fontSize: 15 },
  lookPhoto: { width: 92, height: 110, borderRadius: 10 },
  lookItem: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 4 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '85%', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 12 },
  pickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 6 },
  pickCell: { width: '30.5%', borderWidth: 1.5, borderRadius: 12, padding: 5 },
  pickPhoto: { width: '100%', aspectRatio: 0.85, borderRadius: 8 },
  pickTick: { position: 'absolute', top: 9, right: 9, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
