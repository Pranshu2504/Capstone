/**
 * Profile setup: the personal details recommendations need. Shown right after
 * sign-up (onboarding) and editable later from Profile → Personal details.
 * Everything except the name is optional; nothing is invented if skipped.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useUpdateProfile, useUser } from '@/api/hooks';
import type { ApiUser } from '@/api/types';
import { useColors } from '@/hooks/useColors';

type Palette = ReturnType<typeof useColors>;
type Opt = { value: string; label: string };

const SHOPS_FOR: Opt[] = [
  { value: 'menswear', label: 'menswear' },
  { value: 'womenswear', label: 'womenswear' },
  { value: 'both', label: 'both' },
];
const FIT: Opt[] = ['slim', 'regular', 'relaxed', 'oversized'].map((v) => ({ value: v, label: v }));
const TOP_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
const OCCUPATION: Opt[] = [
  { value: 'student', label: 'student' },
  { value: 'professional', label: 'working professional' },
  { value: 'business', label: 'own business' },
  { value: 'homemaker', label: 'homemaker' },
  { value: 'other', label: 'other' },
];
const DRESS_CODE: Opt[] = [
  { value: 'formal', label: 'formal' },
  { value: 'business-casual', label: 'business casual' },
  { value: 'smart-casual', label: 'smart casual' },
  { value: 'casual', label: 'casual' },
  { value: 'uniform', label: 'uniform' },
  { value: 'none', label: 'no office / remote' },
];
const OCCASIONS: Opt[] = [
  { value: 'office', label: 'office' },
  { value: 'college', label: 'college' },
  { value: 'gym', label: 'gym & sport' },
  { value: 'parties', label: 'parties' },
  { value: 'dates', label: 'dates' },
  { value: 'weddings', label: 'weddings' },
  { value: 'festivals', label: 'festivals & pujas' },
  { value: 'travel', label: 'travel' },
  { value: 'outdoors', label: 'outdoors' },
];
const RELATIONSHIP: Opt[] = [
  { value: 'single', label: 'single' },
  { value: 'relationship', label: 'in a relationship' },
  { value: 'married', label: 'married' },
];
const TEMPERATURE: Opt[] = [
  { value: 'cold', label: 'I usually feel cold' },
  { value: 'neutral', label: 'neither' },
  { value: 'hot', label: 'I usually feel hot' },
];
const UNDERTONE: Opt[] = [
  { value: 'warm', label: 'warm (golden, veins look green)' },
  { value: 'cool', label: 'cool (pink, veins look blue)' },
  { value: 'neutral', label: 'neutral / a mix' },
];
const AVOID: Opt[] = [
  { value: 'sleeveless', label: 'sleeveless' },
  { value: 'shorts', label: 'shorts' },
  { value: 'short-hemlines', label: 'short hemlines' },
  { value: 'tight-fits', label: 'tight fits' },
  { value: 'bold-prints', label: 'bold prints' },
  { value: 'bright-colours', label: 'bright colours' },
  { value: 'heels', label: 'heels' },
  { value: 'deep-necklines', label: 'deep necklines' },
];

type Form = {
  name: string;
  shopsFor: string | null;
  day: string;
  month: string;
  year: string;
  heightCm: string;
  weightKg: string;
  chestCm: string;
  waistCm: string;
  fitPreference: string | null;
  topSize: string | null;
  bottomSize: string;
  shoeSize: string;
  occupation: string | null;
  dressCode: string | null;
  occasions: string[];
  relationshipStatus: string | null;
  city: string;
  temperatureFeel: string | null;
  skinUndertone: string | null;
  avoid: string[];
};

const fromUser = (u: ApiUser): Form => {
  const [y, m, d] = (u.birthDate ?? '').split('-');
  return {
    name: u.name ?? '',
    shopsFor: u.shopsFor ?? null,
    day: d ?? '',
    month: m ?? '',
    year: y ?? '',
    heightCm: u.heightCm ? String(u.heightCm) : '',
    weightKg: u.weightKg ? String(u.weightKg) : '',
    chestCm: u.chestCm ? String(u.chestCm) : '',
    waistCm: u.waistCm ? String(u.waistCm) : '',
    fitPreference: u.fitPreference ?? null,
    topSize: u.topSize ?? null,
    bottomSize: u.bottomSize ?? '',
    shoeSize: u.shoeSize ?? '',
    occupation: u.occupation ?? null,
    dressCode: u.dressCode ?? null,
    occasions: u.occasions ?? [],
    relationshipStatus: u.relationshipStatus ?? null,
    city: u.city ?? '',
    temperatureFeel: u.temperatureFeel ?? null,
    skinUndertone: u.skinUndertone ?? null,
    avoid: u.avoid ?? [],
  };
};

const STEPS = ['About you', 'Your fit', 'Your days', 'Comfort and taste'];

// ── Small inputs (module level: an inner component would remount the TextInput each keystroke) ──

function Chips({ colors, options, value, onChange, multi }: {
  colors: Palette;
  options: Opt[];
  value: string | string[] | null;
  onChange: (v: string | string[] | null) => void;
  multi?: boolean;
}) {
  return (
    <View style={st.chips}>
      {options.map((o) => {
        const on = multi ? (value as string[]).includes(o.value) : value === o.value;
        return (
          <TouchableOpacity
            key={o.value}
            accessibilityRole={multi ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            onPress={() => {
              ReactNativeHapticFeedback.trigger('selection');
              if (multi) {
                const arr = value as string[];
                onChange(on ? arr.filter((x) => x !== o.value) : [...arr, o.value]);
              } else onChange(on ? null : o.value);
            }}
            style={[st.chip, { borderColor: on ? colors.brass : colors.hairline, backgroundColor: on ? colors.brassGlow : 'transparent' }]}
          >
            <Text style={[st.chipText, { color: on ? colors.brassText : colors.text }]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Field({ colors, label, hint, children }: { colors: Palette; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={st.field}>
      <Text style={[st.label, { color: colors.text }]}>{label}</Text>
      {!!hint && <Text style={[st.hint, { color: colors.mutedForeground }]}>{hint}</Text>}
      {children}
    </View>
  );
}

function Input({ colors, ...props }: { colors: Palette } & React.ComponentProps<typeof TextInput>) {
  return (
    <TextInput
      placeholderTextColor={colors.mutedForeground}
      {...props}
      style={[st.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }, props.style]}
    />
  );
}

export default function ProfileSetupScreen() {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const onboarding = Boolean(route.params?.onboarding) || !navigation.canGoBack();

  const { data: user, isLoading, isError, refetch } = useUser();
  const update = useUpdateProfile();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);
  const scroller = useRef<ScrollView>(null);

  useEffect(() => {
    if (user && !loaded.current) {
      loaded.current = true;
      setForm(fromUser(user));
    }
  }, [user]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const topPad = Platform.OS === 'web' ? 44 : insets.top;

  /** Checks what was typed; returns an error or the API payload. */
  const toPayload = (f: Form): string | Record<string, unknown> => {
    if (!f.name.trim()) return 'tell us what to call you';
    let birthDate: string | null = null;
    if (f.day || f.month || f.year) {
      const d = Number(f.day), m = Number(f.month), y = Number(f.year);
      const date = new Date(Date.UTC(y, m - 1, d));
      const valid = y >= 1900 && m >= 1 && m <= 12 && d >= 1 && date.getUTCDate() === d && date.getUTCMonth() === m - 1;
      const age = (Date.now() - date.getTime()) / 31_557_600_000;
      if (!valid || age < 10) return 'Check your date of birth (DD / MM / YYYY)';
      birthDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    const num = (s: string, min: number, max: number, what: string): number | null | string => {
      if (!s.trim()) return null;
      const n = Math.round(Number(s));
      return Number.isFinite(n) && n >= min && n <= max ? n : `${what} looks off (${min}–${max})`;
    };
    const heightCm = num(f.heightCm, 90, 250, 'height in cm');
    if (typeof heightCm === 'string') return heightCm;
    const weightKg = num(f.weightKg, 25, 300, 'weight in kg');
    if (typeof weightKg === 'string') return weightKg;
    const chestCm = num(f.chestCm, 60, 180, 'chest in cm');
    if (typeof chestCm === 'string') return chestCm;
    const waistCm = num(f.waistCm, 45, 180, 'waist in cm');
    if (typeof waistCm === 'string') return waistCm;
    return {
      name: f.name.trim(),
      shopsFor: f.shopsFor,
      birthDate,
      heightCm,
      weightKg,
      chestCm,
      waistCm,
      fitPreference: f.fitPreference,
      topSize: f.topSize,
      bottomSize: f.bottomSize.trim() || null,
      shoeSize: f.shoeSize.trim() || null,
      occupation: f.occupation,
      dressCode: f.occupation === 'professional' || f.occupation === 'business' ? f.dressCode : null,
      occasions: f.occasions,
      relationshipStatus: f.relationshipStatus,
      city: f.city.trim() || null,
      temperatureFeel: f.temperatureFeel,
      skinUndertone: f.skinUndertone,
      avoid: f.avoid,
    };
  };

  /** Saves everything entered so far (and marks setup done) — also used by "skip". */
  const finish = async () => {
    if (!form) return;
    const payload = toPayload(form);
    if (typeof payload === 'string') return setError(payload);
    setError(null);
    try {
      await update.mutateAsync({ ...(payload as Partial<ApiUser>), profileCompleted: true });
      ReactNativeHapticFeedback.trigger('notificationSuccess');
      if (onboarding) navigation.reset({ index: 0, routes: [{ name: 'Interview', params: { onboarding: true } }] });
      else navigation.goBack();
    } catch (err) {
      ReactNativeHapticFeedback.trigger('notificationError');
      setError(err instanceof Error ? err.message : 'could not save — try again');
    }
  };

  const next = () => {
    if (!form) return;
    if (step === 0 && !form.name.trim()) return setError('tell us what to call you');
    setError(null);
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      scroller.current?.scrollTo({ y: 0, animated: false });
    } else void finish();
  };

  const heightNote = (() => {
    const cm = Number(form?.heightCm);
    if (!cm || cm < 90 || cm > 250) return undefined;
    const inches = Math.round(cm / 2.54);
    return `${Math.floor(inches / 12)} ft ${inches % 12} in`;
  })();

  if (!form) {
    return (
      <View style={[st.root, st.center, { backgroundColor: colors.background }]}>
        {isLoading || !isError ? (
          <ActivityIndicator color={colors.brass} />
        ) : (
          <TouchableOpacity onPress={() => refetch()}>
            <Text style={[st.hint, { color: colors.mutedForeground }]}>Couldn't load your profile — tap to retry</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <View style={[st.root, { backgroundColor: colors.background }]}>
      <View style={[st.header, { paddingTop: topPad + 10 }]}>
        {step > 0 || !onboarding ? (
          <TouchableOpacity
            style={[st.iconBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
            onPress={() => (step > 0 ? setStep(step - 1) : navigation.goBack())}
            accessibilityLabel="Back"
          >
            <Feather name="arrow-left" size={18} color={colors.text} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 32 }} />
        )}
        <Text style={[st.kicker, { color: colors.brassText }]}>
          {onboarding ? 'Set up your profile' : 'Personal details'} · {step + 1}/{STEPS.length}
        </Text>
        {onboarding ? (
          <TouchableOpacity onPress={finish} disabled={update.isPending} accessibilityLabel="Skip for now">
            <Text style={[st.skip, { color: colors.mutedForeground }]}>Skip</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ width: 32 }} />
        )}
      </View>
      <View style={st.progress}>
        {STEPS.map((_, i) => (
          <View key={i} style={[st.bar, { backgroundColor: i <= step ? colors.brass : colors.hairline }]} />
        ))}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroller} contentContainerStyle={[st.content, { paddingBottom: insets.bottom + 120 }]} keyboardShouldPersistTaps="handled">
          <Text style={[st.title, { color: colors.text }]}>{STEPS[step]}</Text>

          {step === 0 && (
            <>
              <Text style={[st.hint, { color: colors.mutedForeground }]}>
                These help ZORA suggest clothes that suit you. Only your name is required.
              </Text>
              <Field colors={colors} label="Your name">
                <Input colors={colors} value={form.name} onChangeText={(v) => set('name', v)} placeholder="Name" accessibilityLabel="Name" maxLength={80} />
              </Field>
              <Field colors={colors} label="You mostly shop for">
                <Chips colors={colors} options={SHOPS_FOR} value={form.shopsFor} onChange={(v) => set('shopsFor', v as string | null)} />
              </Field>
              <Field colors={colors} label="Date of birth" hint="For age-appropriate suggestions · never shown to anyone">
                <View style={st.row}>
                  <Input colors={colors} value={form.day} onChangeText={(v) => set('day', v.replace(/\D/g, '').slice(0, 2))} placeholder="DD" keyboardType="number-pad" accessibilityLabel="Day of birth" style={st.small} />
                  <Input colors={colors} value={form.month} onChangeText={(v) => set('month', v.replace(/\D/g, '').slice(0, 2))} placeholder="MM" keyboardType="number-pad" accessibilityLabel="Month of birth" style={st.small} />
                  <Input colors={colors} value={form.year} onChangeText={(v) => set('year', v.replace(/\D/g, '').slice(0, 4))} placeholder="YYYY" keyboardType="number-pad" accessibilityLabel="Year of birth" style={st.medium} />
                </View>
              </Field>
            </>
          )}

          {step === 1 && (
            <>
              <Field colors={colors} label="Height" hint={heightNote ?? 'In centimetres'}>
                <Input colors={colors} value={form.heightCm} onChangeText={(v) => set('heightCm', v.replace(/\D/g, '').slice(0, 3))} placeholder="E.g. 172" keyboardType="number-pad" accessibilityLabel="Height in centimetres" />
              </Field>
              <Field colors={colors} label="Weight (optional)" hint="In kg · private, only used for fit">
                <Input colors={colors} value={form.weightKg} onChangeText={(v) => set('weightKg', v.replace(/\D/g, '').slice(0, 3))} placeholder="E.g. 65" keyboardType="number-pad" accessibilityLabel="Weight in kilograms" />
              </Field>
              <View style={st.row}>
                <View style={{ flex: 1 }}>
                  <Field colors={colors} label="Chest (optional)" hint="In cm, for fit checks">
                    <Input colors={colors} value={form.chestCm} onChangeText={(v) => set('chestCm', v.replace(/\D/g, '').slice(0, 3))} placeholder="E.g. 102" keyboardType="number-pad" accessibilityLabel="Chest in centimetres" />
                  </Field>
                </View>
                <View style={{ flex: 1 }}>
                  <Field colors={colors} label="Waist (optional)" hint="In cm">
                    <Input colors={colors} value={form.waistCm} onChangeText={(v) => set('waistCm', v.replace(/\D/g, '').slice(0, 3))} placeholder="E.g. 86" keyboardType="number-pad" accessibilityLabel="Waist in centimetres" />
                  </Field>
                </View>
              </View>
              <Field colors={colors} label="How you like clothes to fit">
                <Chips colors={colors} options={FIT} value={form.fitPreference} onChange={(v) => set('fitPreference', v as string | null)} />
              </Field>
              <Field colors={colors} label="Top size">
                <Chips colors={colors} options={TOP_SIZES.map((v) => ({ value: v, label: v }))} value={form.topSize} onChange={(v) => set('topSize', v as string | null)} />
              </Field>
              <View style={st.row}>
                <View style={{ flex: 1 }}>
                  <Field colors={colors} label="Bottom size" hint="Waist (e.g. 32) or S/M/L">
                    <Input colors={colors} value={form.bottomSize} onChangeText={(v) => set('bottomSize', v.slice(0, 12))} placeholder="32" accessibilityLabel="Bottom size" />
                  </Field>
                </View>
                <View style={{ flex: 1 }}>
                  <Field colors={colors} label="Shoe size" hint="UK / India">
                    <Input colors={colors} value={form.shoeSize} onChangeText={(v) => set('shoeSize', v.slice(0, 12))} placeholder="8" accessibilityLabel="Shoe size" />
                  </Field>
                </View>
              </View>
            </>
          )}

          {step === 2 && (
            <>
              <Field colors={colors} label="What do you do">
                <Chips colors={colors} options={OCCUPATION} value={form.occupation} onChange={(v) => set('occupation', v as string | null)} />
              </Field>
              {(form.occupation === 'professional' || form.occupation === 'business') && (
                <Field colors={colors} label="Dress code at work">
                  <Chips colors={colors} options={DRESS_CODE} value={form.dressCode} onChange={(v) => set('dressCode', v as string | null)} />
                </Field>
              )}
              <Field colors={colors} label="You dress up most for" hint="Pick any">
                <Chips colors={colors} options={OCCASIONS} value={form.occasions} onChange={(v) => set('occasions', v as string[])} multi />
              </Field>
              <Field colors={colors} label="Relationship status (optional)" hint="Helps plan for dates, weddings and family events">
                <Chips colors={colors} options={RELATIONSHIP} value={form.relationshipStatus} onChange={(v) => set('relationshipStatus', v as string | null)} />
              </Field>
              <Field colors={colors} label="City" hint="For weather-aware outfits">
                <Input colors={colors} value={form.city} onChangeText={(v) => set('city', v.slice(0, 60))} placeholder="E.g. Patiala" accessibilityLabel="City" autoCapitalize="words" />
              </Field>
            </>
          )}

          {step === 3 && (
            <>
              <Field colors={colors} label="Temperature">
                <Chips colors={colors} options={TEMPERATURE} value={form.temperatureFeel} onChange={(v) => set('temperatureFeel', v as string | null)} />
              </Field>
              <Field colors={colors} label="Skin undertone (optional)" hint="Look at the veins on your wrist in daylight — it guides which colours flatter you">
                <Chips colors={colors} options={UNDERTONE} value={form.skinUndertone} onChange={(v) => set('skinUndertone', v as string | null)} />
              </Field>
              <Field colors={colors} label="Never suggest" hint="ZORA will leave these out">
                <Chips colors={colors} options={AVOID} value={form.avoid} onChange={(v) => set('avoid', v as string[])} multi />
              </Field>
            </>
          )}

          {!!error && <Text style={[st.error, { color: colors.destructive }]}>{error}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={[st.footer, { paddingBottom: insets.bottom + 16, backgroundColor: colors.background, borderTopColor: colors.border }]}>
        <TouchableOpacity
          style={[st.next, { backgroundColor: colors.brass, opacity: update.isPending ? 0.6 : 1 }]}
          onPress={next}
          disabled={update.isPending}
        >
          <Text style={[st.nextText, { color: colors.onBrass }]}>
            {update.isPending ? 'Saving…' : step < STEPS.length - 1 ? 'Continue' : onboarding ? 'Save and continue' : 'Save'}
          </Text>
          {!update.isPending && <Feather name="arrow-right" size={16} color={colors.onBrass} />}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  iconBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  kicker: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13 },
  skip: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13, width: 32, textAlign: 'right' },
  progress: { flexDirection: 'row', gap: 6, paddingHorizontal: 20, marginTop: 14 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  content: { padding: 20, gap: 18 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 30, lineHeight: 36 },
  field: { gap: 8 },
  label: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 14 },
  hint: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, lineHeight: 17 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, height: 50, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 16 },
  row: { flexDirection: 'row', gap: 10 },
  small: { width: 64, textAlign: 'center' },
  medium: { width: 96, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 20, height: 40, justifyContent: 'center', paddingHorizontal: 16 },
  chipText: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13 },
  error: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  next: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 26, height: 52 },
  nextText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
});
