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
import { useTheme } from '@/context/ThemeContext';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import { useColors } from '@/hooks/useColors';
import { pickImage, pickImages, type PickSource } from '@/utils/pickImage';
import { useDeleteWardrobeItem, useOutfits, useUploadGarments, useWardrobe } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { FLOATING_CTA_CLEARANCE } from '@/constants/layout';
import GarmentPhoto from '@/components/GarmentPhoto';
import { IconButton, ScreenHeader, SectionHeader } from '@/components/ui';

// ─── Wardrobe materials ──────────────────────────────────────────────────────
// The tab is drawn as a real wardrobe: each category is a wooden compartment
// with a brass rod for hanging pieces or a shelf for folded ones.
/** "2026-08-14" → "14 Aug"; anything unparseable is shown as-is. */
function formatDay(value?: string | null) {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(+d) ? value : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const getWood = (theme: 'light' | 'dark') =>
  theme === 'dark'
    ? { frame: '#24190E', frameEdge: '#3A2A16', interior: '#130E09', interiorTop: '#0B0806', rod: '#C9A84C', rodShade: '#8A6D2C', hanger: '#C9A87A', shelf: '#3A2814', shelfEdge: '#24180C', label: '#F0ECE4' }
    : { frame: '#B8976F', frameEdge: '#9C7B55', interior: '#F7F2EA', interiorTop: '#E9E0D1', rod: '#C9B27A', rodShade: '#8F7A45', hanger: '#A88456', shelf: '#C9AB84', shelfEdge: '#A98A63', label: '#1A1A1A' };

function useWood() {
  const { theme } = useTheme();
  return getWood(theme as 'light' | 'dark');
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

/** One wooden compartment. `rod` draws the hanging rail; otherwise a shelf sits at the bottom. */
function Compartment({ children, rod = true, empty }: { children?: React.ReactNode; rod?: boolean; empty?: string }) {
  const wood = useWood();
  const colors = useColors();
  return (
    <View style={[cm.frame, { backgroundColor: wood.frame, borderColor: wood.frameEdge }]}>
      <View style={[cm.inside, { backgroundColor: wood.interior }]}>
        <View style={[cm.topShade, { backgroundColor: wood.interiorTop }]} />
        {rod && (
          <View style={cm.rodRow} pointerEvents="none">
            <View style={[cm.bracket, { backgroundColor: wood.rodShade }]} />
            <View style={[cm.rod, { backgroundColor: wood.rod, borderBottomColor: wood.rodShade }]} />
            <View style={[cm.bracket, { backgroundColor: wood.rodShade }]} />
          </View>
        )}
        {empty ? (
          <View style={cm.empty}>
            {rod && <MiniHanger color={wood.hanger} />}
            <Text style={[cm.emptyText, { color: colors.mutedForeground }]}>{empty}</Text>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[cm.scroll, rod ? cm.scrollRod : cm.scrollShelf]}>
            {children}
          </ScrollView>
        )}
        {!rod && <View style={[cm.shelf, { backgroundColor: wood.shelf, borderBottomColor: wood.shelfEdge }]} />}
      </View>
    </View>
  );
}
const cm = StyleSheet.create({
  frame: { borderRadius: 18, padding: 7, borderWidth: 1, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  inside: { borderRadius: 12, overflow: 'hidden', minHeight: 96 },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 18, opacity: 0.9 },
  rodRow: { position: 'absolute', top: 14, left: 6, right: 6, flexDirection: 'row', alignItems: 'center', zIndex: 0 },
  rod: { flex: 1, height: 6, borderRadius: 3, borderBottomWidth: 1.5 },
  bracket: { width: 8, height: 16, borderRadius: 3 },
  scroll: { gap: 6, paddingHorizontal: 12, alignItems: 'flex-start' },
  scrollRod: { paddingTop: 10, paddingBottom: 14 },
  scrollShelf: { paddingTop: 18, paddingBottom: 0, alignItems: 'flex-end' },
  shelf: { height: 10, borderBottomWidth: 3 },
  empty: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 40, paddingBottom: 22, paddingHorizontal: 16 },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 13 },
});

/** A wire hanger drawn with views: hook over the rod, then the shoulders. */
function Hanger({ color }: { color: string }) {
  return (
    <View style={hg.wrap} pointerEvents="none">
      <View style={[hg.hook, { borderColor: color }]} />
      <View style={[hg.stem, { backgroundColor: color }]} />
      <View style={hg.shoulders}>
        <View style={[hg.armL, { backgroundColor: color }]} />
        <View style={[hg.armR, { backgroundColor: color }]} />
      </View>
      <View style={[hg.bar, { backgroundColor: color }]} />
    </View>
  );
}
const hg = StyleSheet.create({
  wrap: { width: 84, height: 30, alignItems: 'center' },
  hook: { width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderBottomColor: 'transparent', borderLeftColor: 'transparent', transform: [{ rotate: '-45deg' }] },
  stem: { width: 2, height: 4, marginTop: -2 },
  shoulders: { width: 76, height: 14, flexDirection: 'row' },
  armL: { position: 'absolute', left: 1, top: 6, width: 40, height: 2.5, borderRadius: 2, transform: [{ rotate: '-17deg' }] },
  armR: { position: 'absolute', right: 1, top: 6, width: 40, height: 2.5, borderRadius: 2, transform: [{ rotate: '17deg' }] },
  bar: { width: 78, height: 2.5, borderRadius: 2, marginTop: -2 },
});

function MiniHanger({ color }: { color: string }) {
  return <View style={{ transform: [{ scale: 0.55 }], width: 46, height: 18, alignItems: 'center', justifyContent: 'center' }}><Hanger color={color} /></View>;
}

function WearBadge({ wears }: { wears: number }) {
  return (
    <View style={wb.badge}>
      <Text style={wb.text}>{wears}×</Text>
    </View>
  );
}
const wb = StyleSheet.create({
  badge: { position: 'absolute', top: 6, left: 6, backgroundColor: 'rgba(0,0,0,0.66)', borderRadius: 9, paddingHorizontal: 7, paddingVertical: 2 },
  text: { fontSize: 11, fontFamily: 'Inter_600SemiBold', color: '#FFFFFF' },
});

function HangerItem({
  name, bg, wears, cat, isDress, image, onPress, onLongPress,
}: { name: string; bg: string; wears: number; cat: string; isDress?: boolean; image?: string | null; onPress?: () => void; onLongPress?: () => void }) {
  const wood = useWood();
  const colors = useColors();
  return (
    <TouchableOpacity style={hi.wrapper} onPress={onPress} onLongPress={onLongPress} activeOpacity={0.85} accessibilityLabel={`${name}, worn ${wears} times`}>
      <Hanger color={wood.hanger} />
      <View style={[hi.garment, isDress && hi.dress, { shadowColor: '#000' }]}>
        <GarmentPhoto uri={image} color={bg} label={cat} style={StyleSheet.absoluteFill} iconSize={20} />
        <WearBadge wears={wears} />
      </View>
      <Text style={[hi.name, { color: wood.label }]} numberOfLines={2}>{name}</Text>
      {!!cat && <Text style={[hi.cat, { color: colors.mutedForeground }]} numberOfLines={1}>{cat}</Text>}
    </TouchableOpacity>
  );
}
const hi = StyleSheet.create({
  wrapper: { width: 96, alignItems: 'center' },
  garment: { width: 84, height: 108, borderRadius: 14, overflow: 'hidden', marginTop: -6, shadowOpacity: 0.22, shadowRadius: 6, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  dress: { height: 132 },
  name: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 15, marginTop: 8, textAlign: 'center', width: 90 },
  cat: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 1 },
});

function FoldedItem({ name, bg, wears, image, onPress, onLongPress }: { name: string; bg: string; wears: number; image?: string | null; onPress?: () => void; onLongPress?: () => void }) {
  const wood = useWood();
  return (
    <TouchableOpacity style={fi.wrapper} onPress={onPress} onLongPress={onLongPress} activeOpacity={0.85} accessibilityLabel={`${name}, worn ${wears} times`}>
      <Text style={[fi.name, { color: wood.label }]} numberOfLines={2}>{name}</Text>
      <View style={fi.stack}>
        <GarmentPhoto uri={image} color={bg} style={StyleSheet.absoluteFill} iconSize={18} />
        <WearBadge wears={wears} />
      </View>
    </TouchableOpacity>
  );
}
const fi = StyleSheet.create({
  wrapper: { width: 96, alignItems: 'center' },
  name: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 15, textAlign: 'center', width: 90, marginBottom: 8 },
  stack: { width: 88, height: 84, borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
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
  name: { fontFamily: 'Inter_600SemiBold', fontSize: 13, paddingHorizontal: 10, paddingTop: 4 },
  meta: { fontFamily: 'Inter_400Regular', fontSize: 12, paddingHorizontal: 10, paddingTop: 2 },
});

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
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.scroll}>
        <ScreenHeader
          eyebrow={`ZORA · ${wardrobe.length} ${wardrobe.length === 1 ? 'piece' : 'pieces'}`}
          title="The Wardrobe"
          style={{ marginBottom: 14 }}
          right={<IconButton name="user" accessibilityLabel="Profile" onPress={() => navigation.navigate('Identity')} />}
        />

        {/* Add to Wardrobe Strip */}
        <View style={s.addStrip}>
          <TouchableOpacity
            style={[s.addPrimary, { backgroundColor: colors.brass, opacity: uploadGarments.isPending ? 0.6 : 1 }]}
            activeOpacity={0.85}
            onPress={handleCamera}
            disabled={uploadGarments.isPending}
            accessibilityRole="button"
          >
            <Feather name="camera" size={16} color={colors.onBrass} />
            <Text style={[s.addText, { color: colors.onBrass }]}>{uploadGarments.isPending ? 'Reading…' : 'Photograph'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.addSecondary, { backgroundColor: colors.card, borderColor: colors.hairline }]}
            activeOpacity={0.85}
            accessibilityRole="button"
            onPress={() => {
              ReactNativeHapticFeedback.trigger('impactLight');
              setShowImportModal(true);
            }}
          >
            <Feather name="link" size={16} color={colors.text} />
            <Text style={[s.addText, { color: colors.text }]}>Link</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.addSecondary, { backgroundColor: colors.card, borderColor: colors.hairline, opacity: uploadGarments.isPending ? 0.6 : 1 }]}
            activeOpacity={0.85}
            onPress={handleGallery}
            disabled={uploadGarments.isPending}
            accessibilityRole="button"
          >
            <Feather name="image" size={16} color={colors.text} />
            <Text style={[s.addText, { color: colors.text }]}>Gallery</Text>
          </TouchableOpacity>
        </View>

        {!!uploadNote && <Text style={[s.uploadNote, { color: colors.brassText }]}>{uploadNote}</Text>}
        {!!wardrobe.length && !uploadNote && (
          <Text style={[s.uploadNote, { color: colors.mutedForeground }]}>Tap a piece for details · hold to remove</Text>
        )}

        {/* Rails are driven by what you have actually uploaded. An empty
            section says so rather than showing invented clothes. */}
        <SectionHeader title="Tops" meta={countLabel(tops.length)} style={s.sec} />
        {tops.length ? (
          <Compartment>
            {tops.map((item) => (
              <HangerItem key={item.id} {...toRailItem(item)} onPress={() => openItem(item, 'hanger')} onLongPress={() => confirmDelete(item)} />
            ))}
          </Compartment>
        ) : (
          <Compartment empty="Empty rail — add your first top" />
        )}

        <SectionHeader title="Dresses & ethnic" meta={countLabel(dresses.length)} style={s.sec} />
        {dresses.length ? (
          <Compartment>
            {dresses.map((item) => (
              <HangerItem key={item.id} {...toRailItem(item)} isDress onPress={() => openItem(item, 'hanger')} onLongPress={() => confirmDelete(item)} />
            ))}
          </Compartment>
        ) : (
          <Compartment empty="Empty rail — add a dress or ethnic piece" />
        )}

        <SectionHeader title="Bottoms" meta={countLabel(bottoms.length)} style={s.sec} />
        {bottoms.length ? (
          <Compartment rod={false}>
            {bottoms.map((item) => (
              <FoldedItem key={item.id} {...toRailItem(item)} onPress={() => openItem(item, 'folded')} onLongPress={() => confirmDelete(item)} />
            ))}
          </Compartment>
        ) : (
          <Compartment rod={false} empty="Empty shelf — add your first bottoms" />
        )}

        {!!outerwear.length && (
          <>
            <SectionHeader title="Outerwear" meta={countLabel(outerwear.length)} style={s.sec} />
            <Compartment>
              {outerwear.map((item) => (
                <HangerItem key={item.id} {...toRailItem(item)} isDress onPress={() => openItem(item, 'hanger')} onLongPress={() => confirmDelete(item)} />
              ))}
            </Compartment>
          </>
        )}

        {!!everythingElse.length && (
          <>
            <SectionHeader title="Shoes & accessories" meta={countLabel(everythingElse.length)} style={s.sec} />
            <Compartment rod={false}>
              {everythingElse.map((item) => (
                <FoldedItem key={item.id} {...toRailItem(item)} onPress={() => openItem(item, 'folded')} onLongPress={() => confirmDelete(item)} />
              ))}
            </Compartment>
          </>
        )}

        <SectionHeader title="Saved outfits" meta={countLabel(outfits.length, 'look')} style={s.sec} />
        {outfits.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.outfitScroll} style={{ marginRight: -20 }}>
            {outfits.map((o) => (
              <OutfitCard
                key={o.id}
                name={o.headline}
                occasion={o.occasion ?? 'Saved'}
                date={formatDay(o.date)}
                pieces={o.itemDetails.slice(0, 4).map((i) => ({ image: i.image, color: i.color }))}
              />
            ))}
          </ScrollView>
        ) : (
          <View style={[s.emptyOutfits, { borderColor: colors.hairline }]}>
            <Feather name="star" size={16} color={colors.mutedForeground} />
            <Text style={[s.uploadNote, { color: colors.mutedForeground, paddingTop: 0 }]}>ZORA hasn't styled you yet</Text>
          </View>
        )}
      </ScrollView>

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
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: FLOATING_CTA_CLEARANCE },
  sec: { marginTop: 26, marginBottom: 10 },
  addStrip: { flexDirection: 'row', gap: 8 },
  addPrimary: { flex: 1.15, height: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addSecondary: { flex: 1, height: 48, borderRadius: 16, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  uploadNote: { fontFamily: 'Inter_400Regular', fontSize: 13, paddingTop: 10 },
  outfitScroll: { gap: 10, paddingRight: 20 },
  emptyOutfits: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 16, paddingVertical: 20 },

  confirmBackdrop: { alignItems: 'center', justifyContent: 'center' },
  confirmCard: { width: '84%', maxWidth: 340, borderRadius: 20, borderWidth: 1, padding: 22, gap: 12 },
  confirmTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 19, lineHeight: 25 },
  confirmBody: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  confirmRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  confirmBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 46, borderRadius: 23, borderWidth: 1 },
  confirmBtnText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  importModal: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 24, paddingBottom: Platform.OS === 'web' ? 28 : 44 },
  importModalTitle: { fontFamily: 'PlayfairDisplay_700Bold', fontSize: 22, marginBottom: 6 },
  importModalSub: { fontFamily: 'Inter_400Regular', fontSize: 14, marginBottom: 20, lineHeight: 20 },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, height: 52, marginBottom: 16 },
  linkInput: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 16 },
  importSubmitBtn: { borderRadius: 26, height: 52, alignItems: 'center', justifyContent: 'center' },
  importSubmitText: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
});
