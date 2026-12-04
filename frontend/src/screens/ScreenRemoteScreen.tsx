/**
 * The phone as a remote for the mirror monitor: pair, wake/sleep it, put
 * wardrobe pieces (or a photo, or a described look) on the person standing in
 * front of it, push today's outfit to it, and grab snapshots.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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

import { useFacePhoto, useOutfitToday, useUploadGarments, useUser, useWardrobe } from '@/api/hooks';
import type { ApiWardrobeItem } from '@/api/types';
import { API_BASE_URL } from '@/config/api';
import { useAuth } from '@/context/AuthContext';
import { useMirror } from '@/context/MirrorContext';
import { FaceCard } from '@/components/FaceCard';
import { FitNotice } from '@/components/fit/FitNotice';
import { PhotoFit } from '@/components/fit/PhotoFit';
import { brandHeading } from '@/constants/brand';
import { useColors } from '@/hooks/useColors';
import { withFitWarnings } from '@/lib/fit/api';
import { garmentFromItem, garmentPhoto } from '@/mirror/garment';
import type { Garment, SnapshotReply } from '@/mirror/protocol';
import { pickImages, type PickedImage } from '@/utils/pickImage';

/** Picked photo (blob:/file:/content: URI) → data URI the relay can carry. */
async function readBlob(uri: string): Promise<Blob> {
  try {
    return await (await fetch(uri)).blob();
  } catch {
    // Some Android browsers and WebViews refuse fetch() on blob:/content: URIs.
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.responseType = 'blob';
      xhr.onload = () => resolve(xhr.response as Blob);
      xhr.onerror = () => reject(new Error('Could not read that photo. Try picking it again.'));
      xhr.open('GET', uri);
      xhr.send();
    });
  }
}

async function toDataUri(uri: string): Promise<string> {
  const blob = await readBlob(uri);
  if (blob.size > 5_500_000) throw new Error('That photo is too large — pick one under 5 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the photo.'));
    reader.readAsDataURL(blob);
  });
}

/** For showing the photo on this device. */
function displayPhoto(item: ApiWardrobeItem): string | undefined {
  const img = garmentPhoto(item);
  return img?.startsWith('/') ? `${API_BASE_URL}${img}` : img;
}

/**
 * What the person is wearing on the mirror, by body area. Adding a garment
 * replaces only the one in the same area, so a top and trousers added one
 * after the other end up worn together (the screen stitches them into one
 * outfit image, since providers take one reference at a time).
 */
type Slot = 'top' | 'bottom' | 'full';
interface Worn {
  key: string;
  slot: Slot;
  garment: Garment;
  /** For the tray on this phone. */
  thumb?: string;
  swatch?: string;
}
const SLOT_LABEL: Record<Slot, string> = { top: 'Top', bottom: 'Bottom', full: 'Full outfit' };
const SLOT_CATEGORY: Record<Slot, string> = { top: 'Tops', bottom: 'Bottoms', full: 'Dresses' };
const SLOT_ORDER: Record<Slot, number> = { top: 0, full: 1, bottom: 2 };

function slotOfItem(item: ApiWardrobeItem): Slot {
  const t = `${item.category} ${item.name}`.toLowerCase();
  if (/dress|jumpsuit|romper|one-?piece|saree|sari|gown/.test(t)) return 'full';
  if (/bottom|pant|trouser|jean|chino|jogger|legging|skirt|short/.test(t)) return 'bottom';
  return 'top';
}

/** A full outfit replaces everything; a top or bottom replaces its own area (and any full outfit). */
function addWorn(list: Worn[], w: Worn): Worn[] {
  const next = w.slot === 'full' ? [w] : [...list.filter((x) => x.slot !== w.slot && x.slot !== 'full'), w];
  return next.sort((a, b) => SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot]);
}

const SESSION_LABEL: Record<string, string> = {
  off: 'Not trying on',
  connecting: 'Starting try-on…',
  connected: 'Try-on live',
  generating: 'Try-on live',
  reconnecting: 'Reconnecting…',
  error: 'Try-on error',
};

export default function ScreenRemoteScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  /** Opened from "Real-time try-on": wake the camera and lead with garments. */
  const live = Boolean(route.params?.live);
  const mirror = useMirror();
  const { session, isLoaded: authLoaded } = useAuth();
  const { data: wardrobe, isLoading: wardrobeLoading, isError: wardrobeFailed, refetch: reloadWardrobe } = useWardrobe();
  const { data: user } = useUser();
  const face = useFacePhoto(Boolean(session));
  const upload = useUploadGarments();
  const [source, setSource] = useState<'wardrobe' | 'gallery'>('wardrobe');
  const [addingFace, setAddingFace] = useState(false);
  const { data: outfitToday } = useOutfitToday();

  const [code, setCode] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  /** Everything currently put on the person, by area. */
  const [wearing, setWearing] = useState<Worn[]>([]);
  /** Photos picked from the gallery, waiting for "Top / Bottom / Full outfit". */
  const [pendingPhotos, setPendingPhotos] = useState<{ url: string; file: PickedImage }[]>([]);

  /** Sends the whole current look: one garment as is, several as one outfit. */
  const wear = async (next: Worn[]) => {
    const photoBytes = next.reduce((n, w) => n + (w.garment.imageUrl?.startsWith('data:') ? w.garment.imageUrl.length : 0), 0);
    if (photoBytes > 14_000_000) throw new Error('Those photos are too large together. Use smaller ones.');
    // Fit warnings ride along to the mirror; the try-on happens either way.
    const { garments } = await withFitWarnings(next.map((w) => w.garment));
    if (!garments.length) await mirror.send({ action: 'tryon.clear' });
    else if (garments.length === 1) await mirror.send({ action: 'tryon.garment', garment: garments[0] });
    else await mirror.send({ action: 'tryon.outfit', garments });
    setWearing(next);
  };

  const addPhotoAs = (slot: Slot) => {
    const [first, ...rest] = pendingPhotos;
    if (!first) return;
    const dataUrl = first.url;
    setPendingPhotos(rest);
    const w: Worn = {
      key: `photo-${Date.now()}`,
      slot,
      thumb: dataUrl,
      garment: { name: `${SLOT_LABEL[slot]} (your photo)`, category: SLOT_CATEGORY[slot], imageUrl: dataUrl },
    };
    void run('wear', () => wear(addWorn(wearing, w)));
  };

  // Surface what the screen itself reports (camera denied, Decart busy, …).
  useEffect(() => {
    if (mirror.screen?.message) setNotice(mirror.screen.message);
  }, [mirror.screen?.message]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setNotice(null);
    ReactNativeHapticFeedback.trigger('impactLight');
    try {
      await fn();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const chooseFromGallery = () =>
    run('photo', async () => {
      // One photo at a time is fine (some phones only allow one):
      // each is added to what is already being worn.
      const picked = (await pickImages('gallery', { maxSize: 1280 })).slice(0, 3);
      if (!picked.length) return;
      const photos = await Promise.all(picked.map(async (file) => ({ url: await toDataUri(file.uri), file })));
      setPendingPhotos((q) => [...q, ...photos]);
      setSource('gallery');
    });

  /** Catalogues photos into the closet, so they can be picked from the wardrobe from now on. */
  const addToWardrobe = (files?: PickedImage[]) =>
    run('closet', async () => {
      const chosen = files ?? (await pickImages('gallery')).slice(0, 6);
      if (!chosen.length) return;
      const items = await upload.mutateAsync(chosen);
      setNotice({ kind: 'info', text: `Added ${items.length === 1 ? items[0].name : `${items.length} pieces`} to your wardrobe.` });
      setSource('wardrobe');
    });

  const signIn = async () => {
    await mirror.connectAfterSignIn();
    navigation.reset({ index: 0, routes: [{ name: 'Door' }] });
  };

  const topPad = Platform.OS === 'web' ? 24 : insets.top + 8;
  const s = mirror.screen;
  const paired = mirror.status !== 'unpaired';
  const ready = mirror.status === 'connected' && mirror.screenOnline;

  // Real-time try-on: put the mirror's camera on as soon as the screen is
  // reachable, so you see yourself before picking a garment. Free: billing
  // only starts with the first garment.
  const woke = useRef(false);
  useEffect(() => {
    if (!live || woke.current || !ready || !s || s.view !== 'idle') return;
    woke.current = true;
    void run('wake', () => mirror.send({ action: 'view', view: 'mirror' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, ready, s?.view]);

  // Real photos first: those come out as *your* garment. Colour-only items
  // can only be approximated from their description.
  const garments = [...wardrobe].sort((a, b) => Number(Boolean(garmentPhoto(b))) - Number(Boolean(garmentPhoto(a))));

  // ── Header ──
  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12} style={styles.back}>
        <Feather name="chevron-left" size={22} color={colors.warmWhite} />
      </TouchableOpacity>
      <Text style={[styles.title, { color: colors.warmWhite }]}>{live ? 'Real-time try-on' : 'Screen'}</Text>
      <View style={{ width: 22 }} />
    </View>
  );

  const noticeView = notice && (
    <View
      style={[
        styles.notice,
        { borderLeftColor: notice.kind === 'error' ? colors.danger : colors.brass, backgroundColor: colors.card },
      ]}
    >
      <Text style={[styles.noticeText, { color: colors.warmWhite }]}>{notice.text}</Text>
      <TouchableOpacity onPress={() => setNotice(null)} hitSlop={10}>
        <Feather name="x" size={14} color={colors.mutedForeground} />
      </TouchableOpacity>
    </View>
  );

  // ── Signed out: the mirror shows a wardrobe, so it needs to know whose ──
  if (!session) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: topPad }]}>
        {header}
        {!authLoaded ? (
          <ActivityIndicator color={colors.brass} style={{ marginTop: 60 }} />
        ) : (
          <View style={styles.pairBody}>
            <Feather name="user" size={36} color={colors.brass} />
            <Text style={[styles.pairTitle, { color: colors.warmWhite }]}>Sign in to connect</Text>
            <Text style={[styles.pairHint, { color: colors.mutedForeground }]}>
              Your mirror shows your wardrobe and dresses you, so it needs your account.
            </Text>
            <TouchableOpacity onPress={signIn} style={[styles.primary, { width: 260, backgroundColor: colors.brass }]}>
              <Text style={[styles.primaryText, { color: colors.charcoal }]}>Sign in or sign up</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  }

  // ── No profile photo yet: the mirror finds you by it, so set it up first ──
  if (!face.data?.image) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: topPad }]}>
        {header}
        {face.isLoading ? (
          <ActivityIndicator color={colors.brass} style={{ marginTop: 60 }} />
        ) : (
          <ScrollView contentContainerStyle={[styles.body, { paddingTop: 20, paddingBottom: insets.bottom + 40 }]}>
            <Text style={[styles.pairTitle, { color: colors.warmWhite }]}>Set up your profile photo</Text>
            <Text style={[styles.pairHint, { color: colors.mutedForeground, textAlign: 'left' }]}>
              The mirror compares faces with this photo, so that try-on goes on you and nobody else. Add it once to continue.
            </Text>
            <FaceCard />
            {face.isError && (
              <TouchableOpacity onPress={() => face.refetch()}>
                <Text style={[styles.errorText]}>Couldn't check your profile photo. Tap to retry.</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        )}
      </View>
    );
  }

  // ── Unpaired: enter the code ──
  if (!paired) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: topPad }]}>
        {header}
        <ScrollView contentContainerStyle={styles.pairBody} keyboardShouldPersistTaps="handled">
          <Feather name="monitor" size={36} color={colors.brass} />
          <Text style={[styles.pairTitle, { color: colors.warmWhite }]}>Connect to your mirror</Text>
          <Text style={[styles.pairHint, { color: colors.mutedForeground }]}>
            Enter the 6-digit code shown on the screen, or scan its QR code with your camera.
          </Text>
          <TextInput
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
            placeholder="000 000"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="number-pad"
            maxLength={6}
            autoFocus
            style={[styles.codeInput, { color: colors.warmWhite, borderColor: colors.brass }]}
            onSubmitEditing={() => code.length === 6 && mirror.pair(code).catch(() => {})}
          />
          <TouchableOpacity
            disabled={code.length !== 6 || mirror.pairing}
            onPress={() => mirror.pair(code).catch(() => {})}
            style={[
              styles.primary,
              { backgroundColor: colors.brass, opacity: code.length === 6 && !mirror.pairing ? 1 : 0.4 },
            ]}
          >
            {mirror.pairing ? (
              <ActivityIndicator color={colors.charcoal} />
            ) : (
              <Text style={[styles.primaryText, { color: colors.charcoal }]}>Connect</Text>
            )}
          </TouchableOpacity>
          {mirror.error && <Text style={styles.errorText}>{mirror.error}</Text>}
        </ScrollView>
      </View>
    );
  }

  // ── Paired: the remote ──
  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: topPad }]}>
      {header}
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Status */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <View style={styles.row}>
            <View
              style={[
                styles.dot,
                { backgroundColor: ready ? colors.success : mirror.status === 'connected' ? colors.brass : colors.danger },
              ]}
            />
            <Text style={[styles.cardTitle, brandHeading, { color: colors.warmWhite }]}>
              {mirror.screenName ?? 'ZORA Mirror'}
            </Text>
            <TouchableOpacity onPress={mirror.unpair} hitSlop={10}>
              <Text style={[styles.link, { color: colors.mutedForeground }]}>Disconnect</Text>
            </TouchableOpacity>
          </View>
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>
            {mirror.status === 'reconnecting' || mirror.status === 'connecting'
              ? 'Reconnecting to the server…'
              : !mirror.screenOnline
                ? 'Screen is offline. Is the monitor on and online?'
                : s
                  ? `${s.view === 'idle' ? 'Sleeping' : s.camera === 'on' ? 'Camera on' : 'Camera ' + s.camera} · ${SESSION_LABEL[s.session] ?? s.session}`
                  : 'Connected'}
          </Text>
          {s && !s.tryonEnabled && (
            <Text style={[styles.meta, { color: colors.brassText }]}>
              Live try-on isn't available right now.
            </Text>
          )}
        </View>

        {/* Whose mirror this is now */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <Text style={[styles.cardTitle, { color: colors.warmWhite, flex: 0 }]}>{user?.name ?? 'Loading your profile…'}</Text>
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>
            {wardrobeLoading ? 'Loading your wardrobe…' : `${wardrobe.length} ${wardrobe.length === 1 ? 'piece' : 'pieces'} in your wardrobe`}
            {mirror.profileOnScreen === 'yes' ? ' · on the mirror' : mirror.profileOnScreen === 'failed' ? " · the mirror couldn't load your profile; reconnect to retry" : ''}
          </Text>
          <View style={styles.row}>
            <Text style={[styles.meta, { flex: 1, color: colors.mutedForeground }]}>Profile photo set: the mirror dresses only you.</Text>
            <TouchableOpacity onPress={() => setAddingFace((v) => !v)} hitSlop={8}>
              <Text style={[styles.link, { color: colors.brassText }]}>{addingFace ? 'Done' : 'Change'}</Text>
            </TouchableOpacity>
          </View>
        </View>
        {addingFace && <FaceCard />}

        {noticeView}

        {/* Controls */}
        <View style={styles.controls}>
          <Control
            icon={s?.view === 'idle' || !s ? 'sun' : 'moon'}
            label={s?.view === 'idle' || !s ? 'Wake' : 'Sleep'}
            busy={busy === 'wake'}
            disabled={!ready}
            onPress={() =>
              run('wake', async () => {
                const sleeping = s?.view === 'idle' || !s;
                await mirror.send({ action: 'view', view: sleeping ? 'mirror' : 'idle' });
                if (!sleeping) setWearing([]);
              })
            }
          />
          <Control
            icon="rotate-ccw"
            label="Clear"
            busy={busy === 'clear'}
            disabled={!ready || !s || s.session === 'off'}
            onPress={() => run('clear', () => wear([]))}
          />
          <Control
            icon="camera"
            label="Snapshot"
            busy={busy === 'snap'}
            disabled={!ready || s?.view === 'idle'}
            onPress={() =>
              run('snap', async () => {
                const r = await mirror.send<SnapshotReply>({ action: 'snapshot' });
                setSnapshot(r.image);
              })
            }
          />
          <Control icon="image" label="Gallery" busy={busy === 'photo'} disabled={!ready} onPress={chooseFromGallery} />
        </View>

        {/* Compare two looks side by side on the mirror; uses frames already on screen. */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
          <Text style={[styles.section, { color: colors.brassText, marginTop: 0 }]}>COMPARE LOOKS</Text>
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>
            {s?.compare?.labels.length ? `Kept: ${s.compare.labels.join('  ·  ')}` : 'Keep a look, try another, keep that too, then compare.'}
          </Text>
          <View style={[styles.row, { flexWrap: 'wrap', gap: 14 }]}>
            <TouchableOpacity disabled={!ready || s?.view === 'idle' || Boolean(busy)} onPress={() => run('keep', () => mirror.send({ action: 'compare.keep' }))} hitSlop={8}>
              <Text style={[styles.link, { color: colors.brassText, opacity: !ready || s?.view === 'idle' ? 0.4 : 1 }]}>Keep this look</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={!ready || (s?.compare?.labels.length ?? 0) < 2 || Boolean(busy)}
              onPress={() => run('compare', () => mirror.send({ action: s?.compare?.showing ? 'compare.hide' : 'compare.show' }))}
              hitSlop={8}
            >
              <Text style={[styles.link, { color: colors.brassText, opacity: (s?.compare?.labels.length ?? 0) < 2 ? 0.4 : 1 }]}>{s?.compare?.showing ? 'Close comparison' : 'Show side by side'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {snapshot && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
            <View style={styles.row}>
              <Text style={[styles.section, { color: colors.brassText }]}>SNAPSHOT</Text>
              <TouchableOpacity onPress={() => setSnapshot(null)} hitSlop={10}>
                <Feather name="x" size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <Image source={{ uri: snapshot }} style={styles.snapshot} resizeMode="contain" />
            {Platform.OS === 'web' && (
              <TouchableOpacity
                onPress={() => {
                  // Web only (guarded above); typed loosely so the native build compiles.
                  const doc = (globalThis as unknown as { document: { createElement: (t: string) => { href: string; download: string; click: () => void } } }).document;
                  const a = doc.createElement('a');
                  a.href = snapshot;
                  a.download = `zora-${Date.now()}.jpg`;
                  a.click();
                }}
              >
                <Text style={[styles.link, { color: colors.brassText, marginTop: 8 }]}>Save image</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* What is on the person now */}
        {wearing.length > 0 && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.brass }]}>
            <View style={styles.row}>
              <Text style={[styles.section, { color: colors.brassText, marginTop: 0, flex: 1 }]}>WEARING NOW</Text>
              <TouchableOpacity disabled={!ready || Boolean(busy)} onPress={() => run('clear', () => wear([]))} hitSlop={8}>
                <Text style={[styles.link, { color: colors.mutedForeground }]}>Clear all</Text>
              </TouchableOpacity>
            </View>
            {wearing.map((w) => (
              <React.Fragment key={w.key}>
              <View style={styles.row}>
                {w.thumb ? (
                  <Image source={{ uri: w.thumb }} style={styles.wornThumb} />
                ) : (
                  <View style={[styles.wornThumb, { backgroundColor: w.swatch ?? colors.muted }]} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>{SLOT_LABEL[w.slot]}</Text>
                  <Text style={[styles.cardTitle, { color: colors.warmWhite }]} numberOfLines={1}>
                    {w.garment.name}
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityLabel={`Take off ${w.garment.name}`}
                  disabled={!ready || Boolean(busy)}
                  onPress={() => run('wear', () => wear(wearing.filter((x) => x.key !== w.key)))}
                  hitSlop={10}
                >
                  <Feather name="x" size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              </View>
              {(() => {
                const item = wardrobe.find((x) => x.id === w.garment.id);
                return item ? <FitNotice item={item} /> : <PhotoFit photoKey={w.key} />;
              })()}
              </React.Fragment>
            ))}
            {busy === 'wear' && <ActivityIndicator color={colors.brass} style={{ alignSelf: 'flex-start' }} />}
          </View>
        )}

        {/* Where the garment comes from */}
        <Text style={[styles.section, { color: colors.brassText }]}>SELECT A GARMENT</Text>
        <View style={styles.slotRow} accessibilityRole="tablist">
          {(['wardrobe', 'gallery'] as const).map((key) => (
            <TouchableOpacity
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: source === key }}
              onPress={() => setSource(key)}
              style={[styles.sourceBtn, { borderColor: colors.brass, backgroundColor: source === key ? colors.brass : 'transparent' }]}
            >
              <Text style={[styles.slotText, { color: source === key ? colors.onBrass : colors.warmWhite }]}>
                {key === 'wardrobe' ? 'My wardrobe' : 'From gallery'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {pendingPhotos.length > 0 && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.brass }]}>
            <View style={styles.row}>
              <Image source={{ uri: pendingPhotos[0].url }} style={styles.pendingThumb} />
              <View style={{ flex: 1, gap: 8 }}>
                <Text style={[styles.cardTitle, { color: colors.warmWhite }]}>
                  What is this?{pendingPhotos.length > 1 ? ` (1 of ${pendingPhotos.length})` : ''}
                </Text>
                <View style={styles.slotRow}>
                  {(['top', 'bottom', 'full'] as Slot[]).map((slot) => (
                    <TouchableOpacity
                      key={slot}
                      disabled={!ready || Boolean(busy)}
                      onPress={() => addPhotoAs(slot)}
                      style={[styles.slotBtn, { borderColor: colors.brass }]}
                    >
                      <Text style={[styles.slotText, { color: colors.warmWhite }]}>{SLOT_LABEL[slot]}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity disabled={Boolean(busy)} onPress={() => addToWardrobe([pendingPhotos[0].file])} hitSlop={8}>
                  <Text style={[styles.link, { color: colors.brassText }]}>{busy === 'closet' ? 'Saving…' : 'Save to my wardrobe'}</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity onPress={() => setPendingPhotos((q) => q.slice(1))} hitSlop={10}>
                <Feather name="x" size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {source === 'gallery' && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>
              Try on any garment photo from this phone, then say whether it is a top, bottom or full outfit.
            </Text>
            <TouchableOpacity disabled={!ready || Boolean(busy)} onPress={chooseFromGallery} style={[styles.sourceBtn, { borderColor: colors.brass, opacity: ready ? 1 : 0.4 }]}>
              {busy === 'photo' ? <ActivityIndicator color={colors.brass} /> : <Text style={[styles.slotText, { color: colors.warmWhite }]}>Choose photo</Text>}
            </TouchableOpacity>
          </View>
        )}

        {source === 'wardrobe' && (
        <>
        <TouchableOpacity disabled={Boolean(busy)} onPress={() => addToWardrobe()} style={[styles.sourceBtn, { borderColor: colors.border }]}>
          {busy === 'closet' ? <ActivityIndicator color={colors.brass} /> : <Text style={[styles.slotText, { color: colors.brassText }]}>+ Upload a photo to my wardrobe</Text>}
        </TouchableOpacity>
        {wardrobeLoading ? (
          <ActivityIndicator color={colors.brass} />
        ) : wardrobeFailed ? (
          <TouchableOpacity onPress={() => reloadWardrobe()}>
            <Text style={[styles.meta, { color: colors.danger }]}>Couldn't load your wardrobe. Tap to retry.</Text>
          </TouchableOpacity>
        ) : !garments.length ? (
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>Your wardrobe is empty. Upload a photo of a garment to start.</Text>
        ) : null}
        <Text style={[styles.meta, { color: colors.mutedForeground, marginTop: -6 }]}>
          Stand in front of the mirror. Each garment you tap is added to what you are wearing: a top
          and a bottom go on together, a new top swaps the old top. Tap again to take it off. Keep
          your legs in view for bottoms.
        </Text>
        <View style={styles.grid}>
          {garments.map((item) => {
            const active = wearing.some((w) => w.key === item.id);
            const loading = busy === `item:${item.id}`;
            return (
              <TouchableOpacity
                key={item.id}
                disabled={!ready || Boolean(busy)}
                onPress={() =>
                  run(`item:${item.id}`, () =>
                    wear(
                      active
                        ? wearing.filter((w) => w.key !== item.id)
                        : addWorn(wearing, {
                            key: item.id,
                            slot: slotOfItem(item),
                            garment: garmentFromItem(item),
                            thumb: displayPhoto(item),
                            swatch: item.color,
                          }),
                    ),
                  )
                }
                style={[
                  styles.tile,
                  { backgroundColor: colors.card, borderColor: active ? colors.brass : colors.border, opacity: ready ? 1 : 0.5 },
                ]}
              >
                {displayPhoto(item) ? (
                  <Image source={{ uri: displayPhoto(item) }} style={styles.tileImg} />
                ) : (
                  <View style={[styles.tileImg, { backgroundColor: item.color }]}>
                    <Text style={styles.noPhoto}>No photo · approximate</Text>
                  </View>
                )}
                <Text style={[styles.tileName, { color: colors.warmWhite }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={[styles.tileMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {item.category}
                </Text>
                {loading && (
                  <View style={styles.tileBusy}>
                    <ActivityIndicator color={colors.brass} />
                  </View>
                )}
                {active && (
                  <View style={[styles.wornBadge, { backgroundColor: colors.brass }]}>
                    <Feather name="check" size={12} color={colors.onBrass} />
                    <Text style={[styles.wornBadgeText, { color: colors.onBrass }]}>Wearing</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
        </>
        )}

        {/* Describe a look */}
        <Text style={[styles.section, { color: colors.brassText }]}>DESCRIBE A LOOK</Text>
        <View style={styles.promptRow}>
          <TextInput
            value={prompt}
            onChangeText={setPrompt}
            placeholder="A navy blazer over a white tee"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.promptInput, { color: colors.warmWhite, borderColor: colors.border, backgroundColor: colors.card }]}
            returnKeyType="send"
            onSubmitEditing={() =>
              prompt.trim() && run('prompt', () => mirror.send({ action: 'tryon.prompt', prompt: prompt.trim() }))
            }
          />
          <TouchableOpacity
            disabled={!ready || !prompt.trim() || busy === 'prompt'}
            onPress={() => run('prompt', () => mirror.send({ action: 'tryon.prompt', prompt: prompt.trim() }))}
            style={[styles.send, { backgroundColor: colors.brass, opacity: ready && prompt.trim() ? 1 : 0.4 }]}
          >
            {busy === 'prompt' ? (
              <ActivityIndicator size="small" color={colors.onBrass} />
            ) : (
              <Feather name="arrow-up" size={18} color={colors.onBrass} />
            )}
          </TouchableOpacity>
        </View>

        {/* Today's outfit */}
        {outfitToday && (
          <TouchableOpacity
            disabled={!ready}
            onPress={() =>
              run('outfit', () =>
                mirror.send({
                  action: 'outfit.show',
                  outfit: {
                    headline: outfitToday.headline,
                    subhead: outfitToday.subhead ?? undefined,
                    reasoning: outfitToday.reasoning?.slice(0, 4),
                    items: (outfitToday.itemDetails ?? []).slice(0, 6).map((i) => {
                      const g = garmentFromItem(i);
                      return { id: g.id, name: g.name, category: g.category, imageUrl: g.imageUrl };
                    }),
                  },
                }),
              )
            }
            style={[styles.card, styles.row, { backgroundColor: colors.card, borderColor: colors.border, opacity: ready ? 1 : 0.5 }]}
          >
            <Feather name="layout" size={16} color={colors.brass} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.warmWhite }]}>Show today's look on screen</Text>
              <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>
                {outfitToday.headline}
              </Text>
            </View>
            {busy === 'outfit' ? <ActivityIndicator color={colors.brass} /> : <Feather name="send" size={16} color={colors.mutedForeground} />}
          </TouchableOpacity>
        )}

        <TouchableOpacity
          disabled={!ready}
          onPress={() =>
            run('reset', async () => {
              await mirror.send({ action: 'pairing.reset' });
              // The relay drops every phone (this one included) once the screen re-keys.
            })
          }
          style={{ alignSelf: 'center', marginTop: 16, opacity: ready ? 1 : 0.4 }}
        >
          <Text style={[styles.link, { color: colors.mutedForeground }]}>
            Reset pairing — new code, disconnects every phone
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

function Control({
  icon,
  label,
  onPress,
  busy,
  disabled,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const colors = useColors();
  return (
    <TouchableOpacity
      disabled={disabled || busy}
      onPress={onPress}
      style={[styles.control, { backgroundColor: colors.card, borderColor: colors.border, opacity: disabled ? 0.4 : 1 }]}
    >
      {busy ? <ActivityIndicator color={colors.brass} /> : <Feather name={icon} size={20} color={colors.brass} />}
      <Text style={[styles.controlLabel, { color: colors.warmWhite }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 12 },
  back: { width: 22 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 20 },
  pairBody: { alignItems: 'center', paddingHorizontal: 28, paddingTop: 40, gap: 14 },
  pairTitle: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 24, marginTop: 8 },
  pairHint: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, textAlign: 'center', lineHeight: 20, maxWidth: 320 },
  codeInput: {
    marginTop: 12,
    width: 220,
    borderBottomWidth: 1,
    fontFamily: 'SchibstedGrotesk_500Medium',
    fontSize: 34,
    letterSpacing: 10,
    textAlign: 'center',
    paddingVertical: 8,
  },
  primary: { marginTop: 12, width: 220, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14, letterSpacing: 1, textTransform: 'uppercase' },
  errorText: { color: '#d2554f', fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, textAlign: 'center', marginTop: 4 },
  body: { paddingHorizontal: 20, gap: 14 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  cardTitle: { flex: 1, fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
  meta: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, lineHeight: 17 },
  link: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderLeftWidth: 3, borderRadius: 8, padding: 12 },
  noticeText: { flex: 1, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, lineHeight: 18 },
  controls: { flexDirection: 'row', gap: 10 },
  control: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, minHeight: 72 },
  controlLabel: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 11, letterSpacing: 0.5 },
  snapshot: { width: '100%', aspectRatio: 16 / 9, borderRadius: 6, backgroundColor: '#000' },
  section: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 11, letterSpacing: 0.2, marginTop: 8 },
  promptRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  promptInput: { flex: 1, height: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 23, paddingHorizontal: 18, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14 },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  sourceBtn: { flexGrow: 1, minHeight: 40, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  tile: { width: '31%', flexGrow: 1, maxWidth: '32%', borderRadius: 10, borderWidth: 1, padding: 8, gap: 4 },
  tileImg: { width: '100%', aspectRatio: 0.8, borderRadius: 6, justifyContent: 'flex-end' },
  noPhoto: {
    margin: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.55)',
    color: '#F0ECE4',
    fontFamily: 'SchibstedGrotesk_500Medium',
    fontSize: 9,
  },
  tileName: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12 },
  tileMeta: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 10 },
  wornBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10,
  },
  wornBadgeText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 10 },
  wornThumb: { width: 40, height: 48, borderRadius: 6 },
  pendingThumb: { width: 64, height: 80, borderRadius: 6, backgroundColor: '#fff' },
  slotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotBtn: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  slotText: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12 },
  tileBusy: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 10 },
});
