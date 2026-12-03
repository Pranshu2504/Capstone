import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { useFindLinkImages, useImportLink, useUploadGarments } from '@/api/hooks';
import type { ApiWardrobeItem, LinkImage, LinkImages } from '@/api/types';
import { useColors } from '@/hooks/useColors';
import { pickImages } from '@/utils/pickImage';

const MAX_PICK = 6;

interface Props {
  visible: boolean;
  /** Link to look up as soon as the sheet opens. */
  initialUrl?: string;
  onClose: () => void;
  onAdded: (items: ApiWardrobeItem[]) => void;
}

/**
 * Add clothes from any link: a shop page, an article, a Google Images result
 * or a picture's own address. Finds the photos, the person picks, each pick
 * becomes a wardrobe item.
 */
export function LinkImportSheet({ visible, initialUrl, onClose, onAdded }: Props) {
  const colors = useColors();
  const find = useFindLinkImages();
  const add = useImportLink();
  const upload = useUploadGarments();
  const [url, setUrl] = useState('');
  const [found, setFound] = useState<LinkImages | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [broken, setBroken] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const busy = find.isPending || progress !== null;

  /** The way in for shops that refuse the server: a screenshot or saved photo. */
  const addFromPhone = async () => {
    const images = await pickImages('gallery');
    if (!images.length) return;
    setError(null);
    setProgress('Adding…');
    try {
      const items = await upload.mutateAsync(images);
      onAdded(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add that photo.");
    }
    setProgress(null);
  };

  const reset = () => {
    setFound(null);
    setPicked([]);
    setBroken([]);
    setError(null);
  };

  const lookUp = async (link: string) => {
    if (!link.trim()) return;
    reset();
    try {
      const res = await find.mutateAsync(link.trim());
      setFound(res);
      if (res.images.length === 1) setPicked([res.images[0].url]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that link.");
    }
  };

  useEffect(() => {
    if (!visible) return;
    setUrl(initialUrl ?? '');
    reset();
    if (initialUrl) lookUp(initialUrl);
  }, [visible, initialUrl]);

  const toggle = (u: string) =>
    setPicked((cur) => (cur.includes(u) ? cur.filter((x) => x !== u) : cur.length < MAX_PICK ? [...cur, u] : cur));

  const addPicked = async () => {
    if (!found || !picked.length) return;
    setError(null);
    const chosen = picked.map((u) => found.images.find((i) => i.url === u)).filter(Boolean) as LinkImage[];
    const done: ApiWardrobeItem[] = [];
    const failed: string[] = [];
    let reason = '';
    for (const [n, image] of chosen.entries()) {
      setProgress(chosen.length > 1 ? `Adding ${n + 1} of ${chosen.length}…` : 'Adding…');
      try {
        done.push(await add.mutateAsync({ url: found.pageUrl, imageUrl: image.url, title: image.title ?? found.title }));
      } catch (err) {
        failed.push(image.url);
        reason = err instanceof Error ? err.message : 'Please try again.';
      }
    }
    setProgress(null);
    if (!failed.length) return onAdded(done);
    // Keep only what failed selected, so a retry doesn't add duplicates.
    setPicked(failed);
    setError(`${done.length ? `Added ${done.length}. ` : ''}${failed.length} couldn't be added: ${reason}`);
  };

  const shown = found?.images.filter((i) => !broken.includes(i.url)) ?? [];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={busy ? undefined : onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <View style={styles.head}>
          <Text style={[styles.title, { color: colors.text }]}>Add from a link</Text>
          <TouchableOpacity onPress={onClose} disabled={progress !== null} hitSlop={12} accessibilityLabel="Close">
            <Feather name="x" size={20} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>
        <Text style={[styles.sub, { color: colors.mutedForeground }]}>
          Paste a shop page, any web page with an outfit photo, or a picture's own address.
        </Text>

        <View style={styles.inputRow}>
          <View style={[styles.input, { backgroundColor: colors.background, borderColor: colors.hairline }]}>
            <Feather name="link" size={16} color={colors.mutedForeground} />
            <TextInput
              style={[styles.inputText, { color: colors.text }]}
              placeholder="https://"
              placeholderTextColor={colors.mutedForeground}
              value={url}
              onChangeText={setUrl}
              onSubmitEditing={() => lookUp(url)}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="search"
              accessibilityLabel="Link"
            />
          </View>
          <TouchableOpacity
            style={[styles.go, { backgroundColor: colors.brass, opacity: !url.trim() || busy ? 0.5 : 1 }]}
            onPress={() => lookUp(url)}
            disabled={!url.trim() || busy}
            accessibilityLabel="Find photos"
          >
            {find.isPending ? <ActivityIndicator color={colors.onBrass} /> : <Feather name="arrow-right" size={20} color={colors.onBrass} />}
          </TouchableOpacity>
        </View>

        {error && <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>}
        {error && !found && (
          <>
            <Text style={[styles.sub, { color: colors.mutedForeground, marginTop: 10 }]}>
              Tip: take a screenshot of the product and add it here.
            </Text>
            <TouchableOpacity style={[styles.submit, { backgroundColor: colors.brass, opacity: busy ? 0.5 : 1 }]} onPress={addFromPhone} disabled={busy}>
              <Text style={[styles.submitText, { color: colors.onBrass }]}>{progress ?? 'Add a screenshot or photo'}</Text>
            </TouchableOpacity>
          </>
        )}

        {found && (
          <>
            <Text style={[styles.sub, { color: colors.mutedForeground, marginTop: 14 }]}>
              {shown.length === 0
                ? "Those photos couldn't be shown. Try the picture's own address."
                : shown.length === 1
                  ? '1 photo found'
                  : `${shown.length} photos found. Tap the clothes you want (up to ${MAX_PICK}).`}
              {found.size ? ` Size ${found.size} is in the link.` : ''}
            </Text>
            <ScrollView style={styles.scroll} contentContainerStyle={styles.grid}>
              {shown.map((image) => {
                const on = picked.includes(image.url);
                return (
                  <Pressable
                    key={image.url}
                    onPress={() => toggle(image.url)}
                    disabled={progress !== null}
                    style={[styles.cell, { backgroundColor: colors.tile, borderColor: on ? colors.brass : 'transparent' }]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={image.title ?? 'Photo'}
                  >
                    <Image source={{ uri: image.url }} style={styles.photo} resizeMode="contain" onError={() => setBroken((b) => [...b, image.url])} />
                    {on && (
                      <View style={[styles.tick, { backgroundColor: colors.brass }]}>
                        <Feather name="check" size={13} color={colors.onBrass} />
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>
            <TouchableOpacity
              style={[styles.submit, { backgroundColor: colors.brass, opacity: !picked.length || busy ? 0.5 : 1 }]}
              onPress={addPicked}
              disabled={!picked.length || busy}
            >
              <Text style={[styles.submitText, { color: colors.onBrass }]}>
                {progress ?? (picked.length > 1 ? `Add ${picked.length} to closet` : 'Add to closet')}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { position: 'absolute', bottom: 0, left: 0, right: 0, maxHeight: '88%', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, paddingBottom: Platform.OS === 'web' ? 24 : 40 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 22 },
  sub: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, lineHeight: 20 },
  inputRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  input: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, height: 52 },
  inputText: { flex: 1, minWidth: 0, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 16 },
  go: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  error: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 13, lineHeight: 19, marginTop: 10 },
  scroll: { flexGrow: 0, flexShrink: 1, marginTop: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', columnGap: '2%', rowGap: 8 },
  cell: { width: '32%', aspectRatio: 3 / 4, borderRadius: 14, borderWidth: 2, overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
  tick: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  submit: { borderRadius: 26, height: 52, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  submitText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
});
