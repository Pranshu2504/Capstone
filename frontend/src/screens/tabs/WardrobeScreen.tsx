import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Text,
  Platform,
  Modal,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import { useColors } from '@/hooks/useColors';
import { pickImage, pickImages, type PickSource } from '@/utils/pickImage';
import { useDeleteWardrobeItem, useOutfits, useUploadGarments, useWardrobe } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { FLOATING_CTA_CLEARANCE } from '@/constants/layout';
import GarmentPhoto from '@/components/GarmentPhoto';
import { IconButton, ScreenHeader, Segmented } from '@/components/ui';

// ─── Wardrobe materials ──────────────────────────────────────────────────────
// The tab is drawn as a real wardrobe: each category is a wooden compartment
// with a brass rod for hanging pieces or a shelf for folded ones.
/** "2026-08-14" → "14 Aug"; anything unparseable is shown as-is. */
function formatDay(value?: string | null) {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(+d) ? value : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/**
 * Adapts a stored wardrobe item to the props the rail components take. The
 * swatch stands in as the card background so a photo that is still loading —
 * or an item added before uploads existed — still reads as the right colour.
 */
function toRailItem(item: ApiWardrobeItem) {
  return {
    id: item.id,
    name: item.name,
    bg: item.color,
    wears: item.timesWorn,
    cat: item.colorName,
    image: item.image,
  };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

/** One closet piece: product photo on a light tile, wear count, favourite. */
function PieceCard({ item, onPress, onLongPress, tall }: { item: ApiWardrobeItem; onPress: () => void; onLongPress: () => void; tall?: boolean }) {
  const colors = useColors();
  const today = item.lastWorn && new Date(item.lastWorn).toDateString() === new Date().toDateString();
  return (
    <TouchableOpacity onPress={onPress} onLongPress={onLongPress} activeOpacity={0.88} accessibilityLabel={`${item.name}, worn ${item.timesWorn} times`}>
      <View style={[pc.tile, tall && pc.tall]}>
        <GarmentPhoto uri={item.image} color={item.color} label={item.colorName} style={StyleSheet.absoluteFill} iconSize={22} />
        <View style={[pc.badge, { backgroundColor: today ? colors.brass : 'rgba(255,255,255,0.92)' }]}>
          <Text style={[pc.badgeText, { color: today ? colors.onBrass : '#121215' }]}>{today ? 'Today' : `${item.timesWorn}× worn`}</Text>
        </View>
      </View>
      <Text style={[pc.name, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
      <View style={pc.meta}>
        <View style={[pc.dot, { backgroundColor: item.color, borderColor: colors.hairline }]} />
        <Text style={[pc.metaText, { color: colors.mutedForeground }]} numberOfLines={1}>{[item.colorName, item.fabric].filter(Boolean).join(' · ')}</Text>
      </View>
    </TouchableOpacity>
  );
}
const pc = StyleSheet.create({
  tile: { height: 190, borderRadius: 20, overflow: 'hidden' },
  tall: { height: 236 },
  badge: { position: 'absolute', left: 8, top: 8, borderRadius: 12, paddingHorizontal: 9, height: 24, justifyContent: 'center' },
  badgeText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 11 },
  name: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14, marginTop: 8, textTransform: 'capitalize' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
  metaText: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, flex: 1, textTransform: 'capitalize' },
});

function OutfitCard({ name, occasion, date, pieces }: { name: string; occasion: string; date: string; pieces: { image?: string | null; color: string }[] }) {
  const colors = useColors();
  return (
    <View style={[oc.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
      <View style={oc.mosaic}>
        {pieces.map((p, i) => (
          <GarmentPhoto key={i} uri={p.image} color={p.color} style={oc.piece} iconSize={12} />
        ))}
      </View>
      <Text style={[oc.name, { color: colors.text }]} numberOfLines={1}>{name}</Text>
      <Text style={[oc.meta, { color: colors.mutedForeground }]} numberOfLines={1}>{[occasion, date].filter(Boolean).join(' · ')}</Text>
    </View>
  );
}
const oc = StyleSheet.create({
  card: { width: 132, borderRadius: 16, borderWidth: 1, overflow: 'hidden', paddingBottom: 10 },
  mosaic: { flexDirection: 'row', flexWrap: 'wrap', gap: 3, padding: 6 },
  piece: { width: '48%', aspectRatio: 1, borderRadius: 8 },
  name: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13, paddingHorizontal: 10, paddingTop: 4 },
  meta: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, paddingHorizontal: 10, paddingTop: 2 },
});

const CATS = [
  { key: 'all', label: 'All' },
  { key: 'tops', label: 'Tops' },
  { key: 'bottoms', label: 'Bottoms' },
  { key: 'dresses', label: 'Dresses & ethnic' },
  { key: 'outerwear', label: 'Outerwear' },
  { key: 'other', label: 'Shoes & more' },
];
const catOf = (i: ApiWardrobeItem) => {
  const c = i.category.toLowerCase();
  return ['tops', 'bottoms', 'dresses', 'outerwear'].includes(c) ? c : 'other';
};

// ─── Main Screen ─────────────────────────────────────────────────────────────
export default function WardrobeScreen() {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [showImportModal, setShowImportModal] = useState(false);
  const [importLink, setImportLink] = useState('');
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const uploadGarments = useUploadGarments();
  const { data: wardrobe } = useWardrobe();
  const { data: outfits } = useOutfits();
  const deleteItem = useDeleteWardrobeItem();
  const [pendingDelete, setPendingDelete] = useState<ApiWardrobeItem | null>(null);

  const inCategory = (...names: string[]) =>
    wardrobe.filter((i) => names.includes(i.category.toLowerCase()));

  const tops = inCategory('tops');
  const dresses = inCategory('dresses');
  const bottoms = inCategory('bottoms');
  const outerwear = inCategory('outerwear');
  const everythingElse = wardrobe.filter(
    (i) => !['tops', 'dresses', 'bottoms', 'outerwear'].includes(i.category.toLowerCase()),
  );

  /**
   * Long-press asks before deleting. Deleting a garment also removes its
   * photo from storage, so it is not something to trigger by mis-tapping a
   * rail you were trying to scroll.
   */
  const confirmDelete = (item: ApiWardrobeItem) => {
    ReactNativeHapticFeedback.trigger('impactMedium');
    setPendingDelete(item);
  };

  const doDelete = async () => {
    if (!pendingDelete) return;
    const item = pendingDelete;
    setPendingDelete(null);
    try {
      await deleteItem.mutateAsync(item.id);
      ReactNativeHapticFeedback.trigger('notificationSuccess');
      setUploadNote(`removed "${item.name}"`);
    } catch (err) {
      ReactNativeHapticFeedback.trigger('notificationError');
      setUploadNote(err instanceof Error ? err.message : 'could not remove that piece');
    }
  };

  const openItem = (item: ApiWardrobeItem, _displayType?: 'hanger' | 'folded') =>
    navigation.navigate('ClothingCategory', { itemId: item.id });

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'pieces' | 'outfits'>('pieces');
  const [catFilter, setCatFilter] = useState<string>('all');
  const q = query.trim().toLowerCase();
  const shown = wardrobe.filter(
    (i) =>
      (catFilter === 'all' || catOf(i) === catFilter) &&
      (!q || [i.name, i.colorName, i.fabric, i.category, ...i.occasions, ...(i.styleTags ?? [])].join(' ').toLowerCase().includes(q)),
  );
  const colourCounts = new Map<string, number>();
  for (const i of wardrobe) colourCounts.set(i.colorName, (colourCounts.get(i.colorName) ?? 0) + 1);
  const topColour = [...colourCounts].sort((a, b) => b[1] - a[1])[0]?.[0];

  const topPad = Platform.OS === 'web' ? 52 : insets.top + 8;
  const countLabel = (n: number, noun = 'piece') => (n ? `${n} ${noun}${n === 1 ? '' : 's'}` : 'empty');

  /**
   * A captured garment is catalogued into the wardrobe: uploaded, read by the
   * vision pass server-side, and stored as a real item the stylist can pick
   * from later. Permission prompts and the web/native split live in pickImage().
   */
  const captureGarment = async (source: PickSource) => {
    ReactNativeHapticFeedback.trigger('impactLight');

    const garments = source === 'gallery' ? await pickImages('gallery') : await (async () => {
      const g = await pickImage('camera');
      return g ? [g] : [];
    })();

    if (!garments.length) return; // Cancelled, or permission denied.

    setUploadNote(null);
    try {
      const items = await uploadGarments.mutateAsync(garments);
      ReactNativeHapticFeedback.trigger('notificationSuccess');
      setUploadNote(`added ${items.length} ${items.length === 1 ? 'item' : 'items'} to your wardrobe`);
    } catch (err) {
      ReactNativeHapticFeedback.trigger('notificationError');
      setUploadNote(err instanceof Error ? err.message : 'upload failed');
    }
  };

  const handleCamera = () => captureGarment('camera');
  const handleGallery = () => captureGarment('gallery');

  const handleImportSubmit = () => {
    const link = importLink.trim();
    if (!link) return;
    ReactNativeHapticFeedback.trigger('impactLight');
    setShowImportModal(false);
    setImportLink('');
    navigation.navigate('lens', { link });
  };

  return (
    <View style={[s.root, { paddingTop: topPad, backgroundColor: colors.background }]}>

      {/* ── Main Scroll ── */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <ScreenHeader
          eyebrow={`${wardrobe.length} ${wardrobe.length === 1 ? 'piece' : 'pieces'} · ${outfits.length} ${outfits.length === 1 ? 'look' : 'looks'} saved`}
          title="Closet"
          style={{ marginBottom: 14 }}
          right={<IconButton name="user" accessibilityLabel="Profile" onPress={() => navigation.navigate('Identity')} />}
        />

        <View style={[s.search, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <Feather name="search" size={18} color={colors.mutedForeground} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search colour, fabric, occasion…"
            placeholderTextColor={colors.mutedForeground}
            style={[s.searchInput, { color: colors.text }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
            accessibilityLabel="Search your closet"
          />
          {!!query && (
            <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Clear search">
              <Feather name="x" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>

        <Segmented
          style={{ marginTop: 14 }}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pieces', label: 'Pieces' },
            { value: 'outfits', label: 'Outfits' },
          ]}
        />

        {tab === 'pieces' ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 20 }} style={{ marginTop: 14, marginRight: -20 }}>
              {CATS.map((cat) => {
                const n = cat.key === 'all' ? wardrobe.length : wardrobe.filter((i) => catOf(i) === cat.key).length;
                const on = cat.key === catFilter;
                return (
                  <TouchableOpacity
                    key={cat.key}
                    onPress={() => setCatFilter(cat.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    style={[s.chip, { backgroundColor: on ? colors.text : colors.card, borderColor: on ? colors.text : colors.hairline }]}
                  >
                    <Text style={[s.chipText, { color: on ? colors.background : colors.text }]}>{cat.label} {n}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={s.stats}>
              {[
                [wardrobe.length ? `${Math.round((wardrobe.filter((i) => i.timesWorn > 0).length / wardrobe.length) * 100)}%` : '—', 'worn at least once'],
                [topColour ?? '—', 'your top colour'],
                [String(wardrobe.filter((i) => !i.timesWorn).length), 'never worn'],
              ].map(([n, l]) => (
                <View key={l} style={[s.stat, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
                  <Text style={[s.statNum, { color: colors.text }]} numberOfLines={1}>{n}</Text>
                  <Text style={[s.statLabel, { color: colors.mutedForeground }]}>{l}</Text>
                </View>
              ))}
            </View>

            {!!uploadNote && <Text style={[s.uploadNote, { color: colors.brassText }]}>{uploadNote}</Text>}
            {!!shown.length && !uploadNote && <Text style={[s.uploadNote, { color: colors.mutedForeground }]}>Tap a piece for details · hold to remove</Text>}

            {shown.length ? (
              <View style={s.grid}>
                {[0, 1].map((col) => (
                  <View key={col} style={[s.col, col === 1 && { marginTop: 24 }]}>
                    {shown.filter((_, i) => i % 2 === col).map((item, i) => (
                      <PieceCard key={item.id} item={item} tall={(i + col) % 2 === 0} onPress={() => openItem(item)} onLongPress={() => confirmDelete(item)} />
                    ))}
                  </View>
                ))}
              </View>
            ) : (
              <View style={[s.emptyBox, { borderColor: colors.hairline }]}>
                <Feather name={wardrobe.length ? 'search' : 'camera'} size={20} color={colors.mutedForeground} />
                <Text style={[s.uploadNote, { color: colors.mutedForeground, paddingTop: 0, textAlign: 'center' }]}>
                  {wardrobe.length ? 'Nothing matches — try another word or category.' : 'Your closet is empty. Photograph your first piece.'}
                </Text>
              </View>
            )}
          </>
        ) : outfits.length ? (
          <View style={[s.grid, { marginTop: 16 }]}>
            {[0, 1].map((col) => (
              <View key={col} style={s.col}>
                {outfits.filter((_, i) => i % 2 === col).map((o) => (
                  <OutfitCard key={o.id} name={o.headline} occasion={o.occasion ?? 'Saved'} date={formatDay(o.date)} pieces={o.itemDetails.slice(0, 4).map((i) => ({ image: i.image, color: i.color }))} />
                ))}
              </View>
            ))}
          </View>
        ) : (
          <View style={[s.emptyBox, { borderColor: colors.hairline, marginTop: 16 }]}>
            <Feather name="star" size={20} color={colors.mutedForeground} />
            <Text style={[s.uploadNote, { color: colors.mutedForeground, paddingTop: 0 }]}>No saved looks yet — wear one from Home or Ask ZORA.</Text>
          </View>
        )}
      </ScrollView>

      {/* Add a piece: camera, gallery or a shop link */}
      <View style={s.addBar} pointerEvents="box-none">
        <TouchableOpacity onPress={handleGallery} disabled={uploadGarments.isPending} style={[s.addRound, { backgroundColor: colors.card, borderColor: colors.hairline }]} accessibilityLabel="Add from gallery">
          <Feather name="image" size={19} color={colors.text} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setShowImportModal(true)} style={[s.addRound, { backgroundColor: colors.card, borderColor: colors.hairline }]} accessibilityLabel="Import from a shop link">
          <Feather name="link" size={19} color={colors.text} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleCamera}
          disabled={uploadGarments.isPending}
          style={[s.addMain, { backgroundColor: colors.text, opacity: uploadGarments.isPending ? 0.6 : 1 }]}
          accessibilityRole="button"
        >
          <Feather name="camera" size={19} color={colors.background} />
          <Text style={[s.addText, { color: colors.background }]}>{uploadGarments.isPending ? 'Reading…' : 'Add piece'}</Text>
        </TouchableOpacity>
      </View>

      {/* ── Remove a garment ── */}
      <Modal visible={!!pendingDelete} transparent animationType="fade">
        <View style={[s.modalBackdrop, s.confirmBackdrop]}>
          <View style={[s.confirmCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[s.confirmTitle, { color: colors.text }]}>
              Remove “{pendingDelete?.name}”?
            </Text>
            <Text style={[s.confirmBody, { color: colors.mutedForeground }]}>
              This deletes the photo too, and ZORA will stop styling you with it.
            </Text>
            <View style={s.confirmRow}>
              <TouchableOpacity
                style={[s.confirmBtn, { borderColor: colors.border }]}
                onPress={() => setPendingDelete(null)}
                activeOpacity={0.85}
              >
                <Text style={[s.confirmBtnText, { color: colors.text }]}>Keep it</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.confirmBtn, { backgroundColor: colors.destructive, borderColor: colors.destructive }]}
                onPress={doDelete}
                activeOpacity={0.85}
              >
                <Text style={[s.confirmBtnText, { color: '#FFFFFF' }]}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Import Link Modal ── */}
      <Modal visible={showImportModal} transparent animationType="fade">
        <TouchableOpacity 
          style={s.modalBackdrop} 
          activeOpacity={1} 
          onPress={() => setShowImportModal(false)}
        />
        <View style={[s.importModal, { backgroundColor: colors.card }]}>
          <Text style={[s.importModalTitle, { color: colors.text }]}>Import from link</Text>
          <Text style={[s.importModalSub, { color: colors.mutedForeground }]}>Paste a link from Zara, H&M, Myntra, etc. to digitally try on this garment.</Text>
          
          <View style={[s.inputWrapper, { backgroundColor: colors.background, borderColor: colors.hairline }]}>
            <Feather name="link" size={16} color={colors.mutedForeground} style={{ marginRight: 8 }} />
            <TextInput
              style={[s.linkInput, { color: colors.text }]}
              placeholder="https://"
              placeholderTextColor={colors.mutedForeground}
              value={importLink}
              onChangeText={setImportLink}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
          </View>
 
          <TouchableOpacity 
            style={[s.importSubmitBtn, { backgroundColor: colors.brass }, !importLink && { opacity: 0.5 }]}
            onPress={handleImportSubmit}
            disabled={!importLink}
          >
            <Text style={[s.importSubmitText, { color: colors.onBrass }]}>Import and try on</Text>
          </TouchableOpacity>
        </View>
      </Modal>

    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 120 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: 25, borderWidth: 1, paddingHorizontal: 16 },
  searchInput: { flex: 1, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 15, height: 48 },
  chip: { height: 38, paddingHorizontal: 15, borderRadius: 19, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 14 },
  stat: { flex: 1, borderRadius: 18, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 12 },
  statNum: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 20, letterSpacing: -0.5, textTransform: 'capitalize' },
  statLabel: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, marginTop: 1 },
  grid: { flexDirection: 'row', gap: 12, marginTop: 12 },
  col: { flex: 1, gap: 16 },
  emptyBox: { alignItems: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 20, paddingVertical: 28, paddingHorizontal: 20, marginTop: 14 },
  uploadNote: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, paddingTop: 10 },
  addBar: { position: 'absolute', right: 20, bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  addRound: { width: 50, height: 50, borderRadius: 25, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  addMain: { height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  addText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },

  confirmBackdrop: { alignItems: 'center', justifyContent: 'center' },
  confirmCard: { width: '84%', maxWidth: 340, borderRadius: 20, borderWidth: 1, padding: 22, gap: 12 },
  confirmTitle: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 19, lineHeight: 25 },
  confirmBody: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, lineHeight: 20 },
  confirmRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  confirmBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 46, borderRadius: 23, borderWidth: 1 },
  confirmBtnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  importModal: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 24, paddingBottom: Platform.OS === 'web' ? 28 : 44 },
  importModalTitle: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 22, marginBottom: 6 },
  importModalSub: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, marginBottom: 20, lineHeight: 20 },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, height: 52, marginBottom: 16 },
  linkInput: { flex: 1, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 16 },
  importSubmitBtn: { borderRadius: 26, height: 52, alignItems: 'center', justifyContent: 'center' },
  importSubmitText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
});
