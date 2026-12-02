/**
 * One garment: its photo and everything saved about it, editable.
 * Route params: { itemId } (or the older { item: { id } }).
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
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

import { useDeleteWardrobeItem, useUpdateWardrobeItem, useWardrobeItem, useWearItem } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { FORMALITY_LABELS, GARMENT_CATEGORIES, GARMENT_OCCASIONS, GARMENT_SEASONS } from '@/constants/garments';
import { useColors } from '@/hooks/useColors';

type Draft = {
  name: string;
  category: string;
  colorName: string;
  color: string;
  fabric: string;
  pattern: string;
  description: string;
  occasions: string[];
  seasons: string[];
  formality: number | null;
};

const toDraft = (i: ApiWardrobeItem): Draft => ({
  name: i.name,
  category: i.category,
  colorName: i.colorName,
  color: i.color,
  fabric: i.fabric,
  pattern: i.pattern ?? '',
  description: i.description ?? '',
  occasions: i.occasions ?? [],
  seasons: i.seasons ?? [],
  formality: i.formality ?? null,
});

const HEX = /^#[0-9a-fA-F]{6}$/;

function lastWornText(lastWorn: string | null): string {
  if (!lastWorn) return 'never';
  const d = new Date(lastWorn);
  if (Number.isNaN(d.getTime())) return lastWorn;
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

type Palette = ReturnType<typeof useColors>;

// Defined at module level: a component declared inside the screen would be a new
// type on every render, remounting the TextInput and dropping focus per keystroke.
function Chip({ colors, label, on, onPress }: { colors: Palette; label: string; on: boolean; onPress?: () => void }) {
  return (
    <TouchableOpacity
      disabled={!onPress}
      onPress={onPress}
      style={[s.chip, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.brassGlow : 'transparent' }]}
    >
      <Text style={[s.chipText, { color: on ? colors.primary : colors.mutedForeground }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Row({ colors, label, children }: { colors: Palette; label: string; children: React.ReactNode }) {
  return (
    <View style={[s.row, { borderBottomColor: colors.border }]}>
      <Text style={[s.rowLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <View style={s.rowValue}>{children}</View>
    </View>
  );
}

function Field({ colors, label, value, onChange, placeholder, multiline }: { colors: Palette; label: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean }) {
  return (
    <View style={s.field}>
      <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        multiline={multiline}
        accessibilityLabel={label}
        style={[s.input, multiline && s.inputMulti, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]}
      />
    </View>
  );
}

export default function ClothingCategoryScreen() {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const itemId: string | undefined = route.params?.itemId ?? route.params?.item?.id;

  const { data: item, isLoading, isError, refetch } = useWardrobeItem(itemId);
  const update = useUpdateWardrobeItem();
  const wear = useWearItem();
  const remove = useDeleteWardrobeItem();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (item && !editing) setDraft(toDraft(item));
  }, [item, editing]);

  const topPad = Platform.OS === 'web' ? 44 : insets.top;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const toggle = (k: 'occasions' | 'seasons', v: string) =>
    setDraft((d) => (d ? { ...d, [k]: d[k].includes(v) ? d[k].filter((x) => x !== v) : [...d[k], v] } : d));

  const save = async () => {
    if (!item || !draft) return;
    setError(null);
    if (!draft.name.trim()) return setError('give it a name');
    if (!draft.colorName.trim()) return setError('name the colour');
    if (!HEX.test(draft.color)) return setError('colour code must look like #1D314E');
    if (!draft.fabric.trim()) return setError('add the fabric (or "unknown")');
    try {
      await update.mutateAsync({
        id: item.id,
        name: draft.name.trim(),
        category: draft.category,
        colorName: draft.colorName.trim(),
        color: draft.color,
        fabric: draft.fabric.trim(),
        pattern: draft.pattern.trim() || null,
        description: draft.description.trim() || null,
        occasions: draft.occasions,
        seasons: draft.seasons,
        formality: draft.formality,
      });
      ReactNativeHapticFeedback.trigger('notificationSuccess');
      setEditing(false);
      setNote('saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'could not save');
    }
  };

  const doDelete = async () => {
    if (!item) return;
    setConfirmDelete(false);
    try {
      await remove.mutateAsync(item.id);
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'could not remove it');
    }
  };

  const logWear = async () => {
    if (!item) return;
    try {
      await wear.mutateAsync(item.id);
      ReactNativeHapticFeedback.trigger('notificationSuccess');
      setNote('logged a wear for today');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'could not log that');
    }
  };

  let body: React.ReactNode;
  if (!itemId) {
    body = <Text style={[s.muted, { color: colors.mutedForeground }]}>no garment selected</Text>;
  } else if (isLoading && !item) {
    body = <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />;
  } else if (!item || !draft) {
    body = (
      <View style={s.center}>
        <Text style={[s.muted, { color: colors.mutedForeground }]}>{isError ? "couldn't load this garment" : 'this garment is no longer in your wardrobe'}</Text>
        {isError && (
          <TouchableOpacity onPress={() => refetch()}>
            <Text style={[s.link, { color: colors.primary }]}>try again</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  } else if (editing) {
    body = (
      <>
        <Field colors={colors} label="name" value={draft.name} onChange={(v) => set('name', v)} placeholder="e.g. navy wool overshirt" />
        <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>category</Text>
        <View style={s.chips}>
          {[...new Set([...GARMENT_CATEGORIES, draft.category])].map((c) => (
            <Chip colors={colors} key={c} label={c} on={draft.category === c} onPress={() => set('category', c)} />
          ))}
        </View>
        <View style={s.twoCols}>
          <View style={{ flex: 1 }}>
            <Field colors={colors} label="colour" value={draft.colorName} onChange={(v) => set('colorName', v)} placeholder="e.g. Navy" />
          </View>
          <View style={{ width: 130 }}>
            <Field colors={colors} label="colour code" value={draft.color} onChange={(v) => set('color', v.trim())} placeholder="#1D314E" />
          </View>
          <View style={[s.swatch, { backgroundColor: HEX.test(draft.color) ? draft.color : 'transparent', borderColor: colors.border }]} />
        </View>
        <View style={s.twoCols}>
          <View style={{ flex: 1 }}>
            <Field colors={colors} label="fabric" value={draft.fabric} onChange={(v) => set('fabric', v)} placeholder="e.g. Cotton" />
          </View>
          <View style={{ flex: 1 }}>
            <Field colors={colors} label="pattern" value={draft.pattern} onChange={(v) => set('pattern', v)} placeholder="e.g. solid" />
          </View>
        </View>
        <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>occasions</Text>
        <View style={s.chips}>
          {GARMENT_OCCASIONS.map((o) => (
            <Chip colors={colors} key={o} label={o} on={draft.occasions.includes(o)} onPress={() => toggle('occasions', o)} />
          ))}
        </View>
        <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>seasons</Text>
        <View style={s.chips}>
          {GARMENT_SEASONS.map((o) => (
            <Chip colors={colors} key={o} label={o} on={draft.seasons.includes(o)} onPress={() => toggle('seasons', o)} />
          ))}
        </View>
        <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>formality</Text>
        <View style={s.chips}>
          {FORMALITY_LABELS.map((l, i) => (
            <Chip colors={colors} key={l} label={l} on={draft.formality === i + 1} onPress={() => set('formality', draft.formality === i + 1 ? null : i + 1)} />
          ))}
        </View>
        <Field colors={colors} label="notes" value={draft.description} onChange={(v) => set('description', v)} placeholder="anything worth remembering about it" multiline />
        {!!error && <Text style={[s.error, { color: colors.destructive ?? '#C0563F' }]}>{error}</Text>}
        <View style={s.actions}>
          <TouchableOpacity style={[s.btn, { borderColor: colors.border }]} onPress={() => { setEditing(false); setError(null); }}>
            <Text style={[s.btnText, { color: colors.mutedForeground }]}>cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.btn, s.btnSolid, { backgroundColor: colors.primary }]} onPress={save} disabled={update.isPending}>
            <Text style={[s.btnText, { color: colors.background }]}>{update.isPending ? 'saving…' : 'save'}</Text>
          </TouchableOpacity>
        </View>
      </>
    );
  } else {
    body = (
      <>
        <Text style={[s.name, { color: colors.text }]}>{item.name}</Text>
        {!!item.description && <Text style={[s.desc, { color: colors.mutedForeground }]}>{item.description}</Text>}

        <View style={s.stats}>
          <View style={[s.stat, { borderColor: colors.border }]}>
            <Text style={[s.statNum, { color: colors.text }]}>{item.timesWorn}×</Text>
            <Text style={[s.statLabel, { color: colors.mutedForeground }]}>worn</Text>
          </View>
          <View style={[s.stat, { borderColor: colors.border }]}>
            <Text style={[s.statNum, { color: colors.text }]} numberOfLines={1}>{lastWornText(item.lastWorn)}</Text>
            <Text style={[s.statLabel, { color: colors.mutedForeground }]}>last worn</Text>
          </View>
        </View>

        <Row colors={colors} label="category"><Text style={[s.value, { color: colors.text }]}>{item.category}</Text></Row>
        <Row colors={colors} label="colour">
          <View style={[s.dot, { backgroundColor: item.color, borderColor: colors.border }]} />
          <Text style={[s.value, { color: colors.text }]}>{item.colorName}</Text>
        </Row>
        <Row colors={colors} label="fabric"><Text style={[s.value, { color: colors.text }]}>{item.fabric}</Text></Row>
        {!!item.pattern && <Row colors={colors} label="pattern"><Text style={[s.value, { color: colors.text }]}>{item.pattern}</Text></Row>}
        {item.formality != null && (
          <Row colors={colors} label="formality"><Text style={[s.value, { color: colors.text }]}>{FORMALITY_LABELS[item.formality - 1] ?? item.formality}</Text></Row>
        )}
        <Row colors={colors} label="occasions">
          {item.occasions.length ? item.occasions.map((o) => <Chip colors={colors} key={o} label={o} on={false} />) : <Text style={[s.value, { color: colors.mutedForeground }]}>none yet</Text>}
        </Row>
        <Row colors={colors} label="seasons">
          {item.seasons?.length ? item.seasons.map((o) => <Chip colors={colors} key={o} label={o} on={false} />) : <Text style={[s.value, { color: colors.mutedForeground }]}>none yet</Text>}
        </Row>
        {!!item.styleTags?.length && (
          <Row colors={colors} label="style">{item.styleTags.map((o) => <Chip colors={colors} key={o} label={o} on={false} />)}</Row>
        )}

        {!!note && <Text style={[s.note, { color: colors.primary }]}>{note}</Text>}
        {!!error && <Text style={[s.error, { color: colors.destructive ?? '#C0563F' }]}>{error}</Text>}

        <View style={s.actions}>
          <TouchableOpacity style={[s.btn, { borderColor: colors.primary }]} onPress={() => { setNote(null); setEditing(true); }}>
            <Feather name="edit-2" size={13} color={colors.primary} />
            <Text style={[s.btnText, { color: colors.primary }]}>edit details</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.btn, s.btnSolid, { backgroundColor: colors.primary }]} onPress={logWear} disabled={wear.isPending}>
            <Feather name="check" size={13} color={colors.background} />
            <Text style={[s.btnText, { color: colors.background }]}>{wear.isPending ? 'logging…' : 'wore it today'}</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={[s.btnWide, { borderColor: colors.border }]} onPress={() => navigation.navigate('ScreenRemote', { live: true })}>
          <Feather name="monitor" size={13} color={colors.text} />
          <Text style={[s.btnText, { color: colors.text }]}>try it on the mirror</Text>
        </TouchableOpacity>
      </>
    );
  }

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      <View style={[s.header, { paddingTop: topPad + 8, borderBottomColor: colors.border }]}>
        <TouchableOpacity style={[s.iconBtn, { backgroundColor: colors.card, borderColor: colors.border }]} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Feather name="arrow-left" size={14} color={colors.primary} />
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {item ? item.category.toUpperCase() : 'GARMENT'}
        </Text>
        {item ? (
          <TouchableOpacity style={[s.iconBtn, { backgroundColor: colors.card, borderColor: colors.border }]} onPress={() => setConfirmDelete(true)} accessibilityLabel="Remove from wardrobe">
            <Feather name="trash-2" size={14} color={colors.mutedForeground} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 32 }} />
        )}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
          {item && (
            <GarmentPhoto
              uri={item.image}
              color={editing && draft && HEX.test(draft.color) ? draft.color : item.color}
              label={item.colorName}
              style={[s.photo, { borderColor: colors.border }]}
              iconSize={36}
            />
          )}
          {body}
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={confirmDelete} transparent animationType="fade" onRequestClose={() => setConfirmDelete(false)}>
        <View style={s.modalBackdrop}>
          <View style={[s.modal, { backgroundColor: colors.card }]}>
            <Text style={[s.modalTitle, { color: colors.text }]}>remove "{item?.name}"?</Text>
            <Text style={[s.desc, { color: colors.mutedForeground }]}>its photo is deleted too. this can't be undone.</Text>
            <View style={s.actions}>
              <TouchableOpacity style={[s.btn, { borderColor: colors.border }]} onPress={() => setConfirmDelete(false)}>
                <Text style={[s.btnText, { color: colors.mutedForeground }]}>keep it</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.btn, s.btnSolid, { backgroundColor: '#C0563F' }]} onPress={doDelete}>
                <Text style={[s.btnText, { color: '#fff' }]}>{remove.isPending ? 'removing…' : 'remove'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1 },
  headerTitle: { fontFamily: 'Inter_500Medium', fontSize: 12, letterSpacing: 2, flex: 1, textAlign: 'center' },
  iconBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, gap: 10 },
  photo: { width: '100%', aspectRatio: 0.9, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
  name: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 24, textTransform: 'capitalize' },
  desc: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  stats: { flexDirection: 'row', gap: 10, marginVertical: 6 },
  stat: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 12, alignItems: 'center', gap: 2 },
  statNum: { fontFamily: 'Inter_500Medium', fontSize: 16 },
  statLabel: { fontFamily: 'Inter_400Regular', fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
  rowLabel: { width: 84, fontFamily: 'Inter_400Regular', fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
  rowValue: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  value: { fontFamily: 'Inter_400Regular', fontSize: 14 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  chip: { borderWidth: 1, borderRadius: 14, paddingVertical: 5, paddingHorizontal: 11 },
  chipText: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  field: { gap: 6, marginBottom: 6 },
  fieldLabel: { fontFamily: 'Inter_500Medium', fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', marginTop: 4 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontFamily: 'Inter_400Regular', fontSize: 14 },
  inputMulti: { minHeight: 80, textAlignVertical: 'top' },
  twoCols: { flexDirection: 'row', gap: 10, alignItems: 'flex-end' },
  swatch: { width: 40, height: 40, borderRadius: 8, borderWidth: 1, marginBottom: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 22, paddingVertical: 12 },
  btnSolid: { borderWidth: 0 },
  btnWide: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 22, paddingVertical: 12, marginTop: 4 },
  btnText: { fontFamily: 'Inter_500Medium', fontSize: 13, letterSpacing: 0.5 },
  note: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 8 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 8 },
  muted: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', marginTop: 40 },
  link: { fontFamily: 'Inter_500Medium', fontSize: 13, marginTop: 12 },
  center: { alignItems: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 28 },
  modal: { borderRadius: 14, padding: 22, gap: 8 },
  modalTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 18 },
});
