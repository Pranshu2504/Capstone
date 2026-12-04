import React from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

import { useFacePhoto, useSetFacePhoto } from '@/api/hooks';
import { API_BASE_URL } from '@/config/api';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { pickImage, type PickSource } from '@/utils/pickImage';

/** Add, replace or remove the profile photo; the mirror recognises you by it. */
export function FaceCard() {
  const colors = useColors();
  const { session } = useAuth();
  const face = useFacePhoto(Boolean(session));
  const save = useSetFacePhoto();
  const path = face.data?.image;
  const uri = path?.startsWith('/') ? `${API_BASE_URL}${path}` : path;
  const error = save.error ?? face.error;

  const add = async (source: PickSource) => {
    const picked = await pickImage(source);
    if (picked) save.mutate(picked);
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
      <View style={styles.row}>
        <View style={[styles.photo, { backgroundColor: colors.tile }]}>
          {uri ? <Image source={{ uri }} style={styles.image} /> : <Feather name="user" size={26} color={colors.mutedForeground} />}
        </View>
        <Text style={[styles.text, { color: colors.mutedForeground }]}>
          {!session
            ? 'Sign in to add your profile photo.'
            : uri
              ? 'The mirror dresses only you, even with other people in view.'
              : 'Add a clear, front-facing photo of only you. The mirror uses it to find and dress just you.'}
        </Text>
      </View>
      {session ? (
        <>
          <Text style={[styles.note, { color: colors.mutedForeground }]}>
            Your profile photo is stored privately and shown only to a mirror you've paired. Faces are matched on the mirror itself.
          </Text>
          <View style={styles.actions}>
            {save.isPending ? (
              <>
                <ActivityIndicator color={colors.brass} />
                <Text style={[styles.note, { color: colors.mutedForeground }]}>Checking your photo…</Text>
              </>
            ) : (
              <>
                <Action label="Take photo" onPress={() => add('camera')} filled />
                <Action label={uri ? 'Replace' : 'From gallery'} onPress={() => add('gallery')} />
                {uri ? <Action label="Remove" onPress={() => save.mutate(null)} /> : null}
              </>
            )}
          </View>
        </>
      ) : null}
      {error ? <Text style={[styles.note, { color: colors.danger }]}>{error.message}</Text> : null}
    </View>
  );
}

function Action({ label, onPress, filled }: { label: string; onPress: () => void; filled?: boolean }) {
  const colors = useColors();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.button, filled ? { backgroundColor: colors.brass, borderColor: colors.brass } : { borderColor: colors.hairline }]}
    >
      <Text style={[styles.buttonText, { color: filled ? colors.onBrass : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photo: { width: 72, height: 72, borderRadius: 36, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  text: { flex: 1, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14, lineHeight: 20 },
  note: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, minHeight: 40, alignItems: 'center' },
  button: { height: 40, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, justifyContent: 'center' },
  buttonText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
});
