import React, { useEffect, useState } from 'react';
import { Image, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useUploadGarments } from '@/api/hooks';
import { LinkImportSheet } from '@/components/LinkImportSheet';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { clearShared, getShared, readSharedPhotos } from '@/lib/shared';
import type { PickedImage } from '@/utils/pickImage';

/**
 * Shows what another app shared to ZORA and adds it to the closet. Nothing is
 * saved until the person confirms.
 */
export function ShareReceiver({ onAdded }: { onAdded: () => void }) {
  const colors = useColors();
  const { session, isLoaded, isSynced } = useAuth();
  const upload = useUploadGarments();
  const [shared, setShared] = useState(getShared);
  const [asGuest, setAsGuest] = useState(false);
  const [later, setLater] = useState(false);
  const [photos, setPhotos] = useState<PickedImage[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (shared?.photos) readSharedPhotos().then(setPhotos).catch(() => setPhotos([]));
  }, [shared]);

  if (!shared || !isLoaded || (session && !isSynced)) return null;

  const dismiss = () => {
    clearShared();
    setShared(null);
  };
  const done = () => {
    dismiss();
    onAdded();
  };

  // Signed out: don't quietly put someone's clothes in the guest closet.
  if (!session && !asGuest) {
    if (later) return null;
    return (
      <Sheet title="Save to your closet" onClose={dismiss}>
        <Text style={[styles.sub, { color: colors.mutedForeground }]}>
          You're not signed in. Sign in and this will be waiting, or add it to the shared guest closet.
        </Text>
        <Button label="Sign in first" onPress={() => setLater(true)} filled />
        <Button label="Use guest closet" onPress={() => setAsGuest(true)} />
      </Sheet>
    );
  }

  if (!shared.photos) return <LinkImportSheet visible initialUrl={shared.link} onClose={dismiss} onAdded={done} />;

  const add = async () => {
    if (!photos?.length) return;
    setError(null);
    try {
      await upload.mutateAsync(photos);
      done();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add those photos.");
    }
  };

  return (
    <Sheet title="Add to your closet" onClose={upload.isPending ? undefined : dismiss}>
      {photos && !photos.length && <Text style={[styles.sub, { color: colors.danger }]}>The shared photo didn't arrive. Please share it again.</Text>}
      <ScrollView horizontal contentContainerStyle={styles.row}>
        {photos?.map((p) => (
          <Image key={p.uri} source={{ uri: p.uri }} style={[styles.photo, { backgroundColor: colors.tile }]} resizeMode="contain" />
        ))}
      </ScrollView>
      {error && <Text style={[styles.sub, { color: colors.danger }]}>{error}</Text>}
      <Button label={upload.isPending ? 'Adding…' : 'Add to closet'} onPress={add} disabled={!photos?.length || upload.isPending} filled />
    </Sheet>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose?: () => void; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        {children}
        {onClose && <Button label="Cancel" onPress={onClose} />}
      </View>
    </Modal>
  );
}

function Button({ label, onPress, filled, disabled }: { label: string; onPress: () => void; filled?: boolean; disabled?: boolean }) {
  const colors = useColors();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[styles.button, filled ? { backgroundColor: colors.brass, borderColor: colors.brass } : { borderColor: colors.hairline }, disabled && { opacity: 0.5 }]}
    >
      <Text style={[styles.buttonText, { color: filled ? colors.onBrass : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { position: 'absolute', bottom: 0, left: 0, right: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, paddingBottom: Platform.OS === 'web' ? 24 : 40, gap: 12 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 22 },
  sub: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, lineHeight: 20 },
  row: { gap: 10 },
  photo: { width: 120, height: 170, borderRadius: 14 },
  button: { height: 50, borderRadius: 25, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
});
