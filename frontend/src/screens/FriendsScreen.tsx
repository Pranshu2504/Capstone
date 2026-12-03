/**
 * Ask friends about a look: pick pieces, send the link, read their answers.
 * Friends answer on a web page; nothing to install and no public feed.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';

import { useCreateShare, useDeleteShare, useShares, useWardrobe } from '@/api/hooks';
import type { SharedLook } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { ScreenHeader, SectionHeader } from '@/components/ui';
import { API_BASE_URL } from '@/config/api';
import { useColors } from '@/hooks/useColors';
import { shareLink } from '@/lib/shareLink';

const VERDICT = { love: 'Loves it', maybe: 'Not sure', no: 'Not this one' } as const;

export default function FriendsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { data: wardrobe } = useWardrobe();
  const shares = useShares();
  const create = useCreateShare();
  const remove = useDeleteShare();
  const [picked, setPicked] = useState<string[]>([]);
  const [question, setQuestion] = useState('');
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  const send = async (path: string, text: string) => setNote({ text: await shareLink(`${API_BASE_URL}${path}`, text) });

  const ask = async () => {
    setNote(null);
    try {
      const q = question.trim() || 'What do you think of this look?';
      const made = await create.mutateAsync({ itemIds: picked, question: q });
      setPicked([]);
      setQuestion('');
      await send(made.path, q);
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : "Couldn't share that.", bad: true });
    }
  };

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 6 ? [...p, id] : p));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: Platform.OS === 'web' ? 52 : insets.top + 8, paddingBottom: insets.bottom + 60 }]}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader title="Friends" onBack={() => navigation.goBack()} />

      <SectionHeader title="Ask about a look" />
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
        {wardrobe.length ? (
          <>
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>Pick up to six pieces. Anyone with the link can see them and answer, for 14 days.</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {wardrobe.map((i) => {
                const on = picked.includes(i.id);
                return (
                  <TouchableOpacity key={i.id} onPress={() => toggle(i.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={i.name} style={[styles.pick, { borderColor: on ? colors.brass : 'transparent' }]}>
                    <GarmentPhoto uri={i.image} color={i.color} label={i.colorName} style={styles.photo} iconSize={14} />
                    {on && (
                      <View style={[styles.tick, { backgroundColor: colors.brass }]}>
                        <Feather name="check" size={12} color={colors.onBrass} />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TextInput value={question} onChangeText={(v) => setQuestion(v.slice(0, 140))} placeholder="What do you think of this look?" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }]} accessibilityLabel="Your question" />
            <TouchableOpacity onPress={ask} disabled={!picked.length || create.isPending} accessibilityRole="button" style={[styles.button, { backgroundColor: colors.brass, opacity: !picked.length || create.isPending ? 0.5 : 1 }]}>
              <Text style={[styles.buttonText, { color: colors.onBrass }]}>{create.isPending ? 'Creating link…' : 'Share with friends'}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>Add some clothes to your closet first.</Text>
        )}
        {note?.text ? <Text selectable style={[styles.meta, { color: note.bad ? colors.danger : colors.success }]}>{note.text}</Text> : null}
      </View>

      <SectionHeader title="Replies" style={{ marginTop: 28 }} />
      {shares.isLoading && <ActivityIndicator color={colors.brass} />}
      {shares.isError && <Text style={[styles.meta, { color: colors.danger }]}>Couldn't load your shared looks.</Text>}
      {shares.data?.length === 0 && <Text style={[styles.meta, { color: colors.mutedForeground }]}>Nothing shared yet.</Text>}
      <View style={{ gap: 12 }}>
        {shares.data?.map((s) => (
          <Look key={s.id} look={s} onShare={() => send(s.path, s.question)} onDelete={() => remove.mutate(s.id)} />
        ))}
      </View>
    </ScrollView>
  );
}

function Look({ look, onShare, onDelete }: { look: SharedLook; onShare: () => void; onDelete: () => void }) {
  const colors = useColors();
  const count = (v: string) => look.opinions.filter((o) => o.verdict === v).length;
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
      <Text style={[styles.title, { color: colors.text }]}>{look.question}</Text>
      <View style={styles.row}>
        {look.items.map((i) => (
          <GarmentPhoto key={i.id} uri={i.image} color={i.color} style={styles.small} iconSize={10} />
        ))}
      </View>
      <Text style={[styles.meta, { color: colors.mutedForeground }]}>
        {look.opinions.length ? `${count('love')} love it · ${count('maybe')} not sure · ${count('no')} not this one` : 'Waiting for answers.'}
      </Text>
      {look.opinions.slice(0, 8).map((o) => (
        <Text key={o.id} style={[styles.meta, { color: colors.text }]}>
          <Text style={styles.bold}>{o.name}</Text> · {VERDICT[o.verdict]}
          {o.comment ? `: ${o.comment}` : ''}
        </Text>
      ))}
      <View style={[styles.row, { gap: 18 }]}>
        <TouchableOpacity onPress={onShare} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.bold, styles.meta, { color: colors.brassText }]}>Share again</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onDelete} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>Delete link</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  pick: { borderWidth: 2, borderRadius: 14, padding: 2 },
  photo: { width: 72, height: 94, borderRadius: 10 },
  small: { width: 44, height: 56, borderRadius: 8 },
  tick: { position: 'absolute', top: 6, right: 6, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  input: { height: 44, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 14 },
  button: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
  title: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 15 },
  meta: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 13, lineHeight: 19 },
  bold: { fontFamily: 'SchibstedGrotesk_600SemiBold' },
});
