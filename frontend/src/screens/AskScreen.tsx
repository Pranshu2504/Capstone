/**
 * Ask ZORA: a chat with the stylist. Each question goes to
 * POST /api/recommend/ask and comes back as a short reply, swipeable looks
 * from the person's own closet, and shopping ideas with store links.
 */
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';

import { useAmbient, useAskZora, useReactToLook, useWearLook, type AskTurn } from '@/api/hooks';
import { useVoice } from '@/components/voice/VoiceAgent';
import type { AskAnswer, RecLook } from '@/api/types';
import GarmentPhoto from '@/components/GarmentPhoto';
import { Arch, IconButton, Orb, OrbWord, Pill, type } from '@/components/ui';
import { useColors } from '@/hooks/useColors';

type Turn = { id: number; role: 'me'; text: string } | { id: number; role: 'zora'; answer: AskAnswer } | { id: number; role: 'error'; text: string };

const STARTERS = ['Office tomorrow', 'Dinner tonight, smart but not stiff', 'Something festive', 'An easy weekend look'];

export default function AskScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { data: ambient } = useAmbient();
  const ask = useAskZora();
  const wear = useWearLook();
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [worn, setWorn] = useState<string | null>(null);
  const react = useReactToLook();
  /** Looks passed on: hidden here; the next answers learn from them. */
  const [passed, setPassed] = useState<string[]>([]);
  const scroll = useRef<ScrollView>(null);
  const nextId = useRef(1);

  const topPad = Platform.OS === 'web' ? 52 : insets.top + 8;

  const send = async (raw: string) => {
    const message = raw.trim();
    if (!message || ask.isPending) return;
    ReactNativeHapticFeedback.trigger('impactLight');
    setText('');
    setTurns((t) => [...t, { id: nextId.current++, role: 'me', text: message }]);
    try {
      const history = turns.flatMap((t): AskTurn[] =>
        t.role === 'me'
          ? [{ role: 'user', text: t.text }]
          : t.role === 'zora'
            ? [{ role: 'zora', text: t.answer.reply, itemIds: [...new Set(t.answer.looks.flatMap((l) => l.itemIds))].slice(0, 30) }]
            : [],
      );
      const answer = await ask.mutateAsync({ message, history, weather: ambient ? { tempC: ambient.temperature, summary: ambient.label } : null });
      setTurns((t) => [...t, { id: nextId.current++, role: 'zora', answer }]);
    } catch (err) {
      setTurns((t) => [...t, { id: nextId.current++, role: 'error', text: err instanceof Error ? err.message : "Couldn't reach ZORA. Try again." }]);
    }
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
  };

  const wearLook = async (look: RecLook, occasion?: string) => {
    ReactNativeHapticFeedback.trigger('impactMedium');
    try {
      await wear.mutateAsync({ ...look, occasion });
      setWorn(look.id);
    } catch {
      /* the button stays available to retry */
    }
  };

  const voice = useVoice();
  // A question asked by voice, with its answer, shows up in the chat.
  const spoken = useRoute<any>().params as { voice?: { question: string; answer: AskAnswer }; at?: number } | undefined;
  React.useEffect(() => {
    const v = spoken?.voice;
    if (!v) return;
    setTurns((t) => [...t, { id: nextId.current++, role: 'me', text: v.question }, { id: nextId.current++, role: 'zora', answer: v.answer }]);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
  }, [spoken?.at]);

  const empty = !turns.length;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.top, { paddingTop: topPad }]}>
        {!!turns.length && <IconButton name="rotate-ccw" accessibilityLabel="New chat" onPress={() => setTurns([])} />}
      </View>

      <ScrollView ref={scroll} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {empty ? (
          <View style={s.hello}>
            <Orb size={112}>
              <OrbWord size={112} />
            </Orb>
            <Text style={[type.display, { color: c.text, textAlign: 'center', marginTop: 22 }]}>What are we dressing for?</Text>
            <Text style={[type.body, { color: c.mutedForeground, textAlign: 'center', marginTop: 8, maxWidth: 300 }]}>
              Trust your stylist. It knows what's trending, what's timeless, and what's you.
            </Text>
            <View style={s.starters}>
              {STARTERS.map((q) => (
                <Pressable key={q} onPress={() => send(q)} style={[s.starter, { backgroundColor: c.card, borderColor: c.hairline }]} accessibilityRole="button">
                  <Feather name="arrow-up-right" size={16} color={c.brassText} />
                  <Text style={[type.label, { color: c.text, flex: 1 }]}>{q}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          turns.map((t) =>
            t.role === 'me' ? (
              <View key={t.id} style={[s.me, { backgroundColor: c.text }]}>
                <Text style={[type.body, { color: c.background }]}>{t.text}</Text>
              </View>
            ) : t.role === 'error' ? (
              <View key={t.id} style={[s.zo, { backgroundColor: c.card, borderColor: c.hairline }]}>
                <Text style={[type.body, { color: c.danger }]}>{t.text}</Text>
              </View>
            ) : (
              <View key={t.id}>
                <View style={s.byline}>
                  <Orb size={22} />
                  <Text style={[type.small, { color: c.mutedForeground }]}>ZORA{t.answer.aiGenerated ? ' · stylist' : ''}</Text>
                </View>
                <View style={[s.zo, { backgroundColor: c.card, borderColor: c.hairline }]}>
                  <Text style={[type.body, { color: c.text }]}>{t.answer.reply}</Text>
                </View>
                {!!t.answer.looks.length && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 20 }} style={{ marginTop: 10, marginRight: -20 }}>
                    {t.answer.looks.filter((l) => !passed.includes(l.id)).map((l) => (
                      <View key={l.id} style={[s.look, { backgroundColor: c.card, borderColor: c.hairline }]}>
                        <View style={s.lookPhotos}>
                          <Arch style={{ flex: 1.15 }}>
                            <GarmentPhoto uri={l.items[0]?.image} color={l.items[0]?.color} style={{ flex: 1 }} iconSize={18} />
                          </Arch>
                          <View style={{ flex: 1, gap: 4 }}>
                            {l.items.slice(1, 3).map((it) => (
                              <GarmentPhoto key={it.id} uri={it.image} color={it.color} style={{ flex: 1, borderRadius: 12 }} iconSize={14} />
                            ))}
                          </View>
                        </View>
                        <View style={{ padding: 10, gap: 4 }}>
                          <View style={s.row}>
                            <Text style={[type.h3, { color: c.text, flex: 1, textTransform: 'capitalize' }]} numberOfLines={2}>{l.headline}</Text>
                            <Pill label={`${l.match}%`} />
                          </View>
                          {!!l.reasons[0] && <Text style={[type.small, { color: c.mutedForeground }]} numberOfLines={2}>{l.reasons[0][0].toUpperCase() + l.reasons[0].slice(1)}</Text>}
                          <View style={[s.row, { marginTop: 6 }]}>
                            <Pressable
                              onPress={() => wearLook(l, t.answer.context.occasion)}
                              disabled={worn === l.id}
                              style={[s.btn, { backgroundColor: c.brass, flex: 1 }]}
                              accessibilityRole="button"
                            >
                              <Feather name="check" size={15} color={c.onBrass} />
                              <Text style={[s.btnText, { color: c.onBrass }]}>{worn === l.id ? "Today's look" : 'Wear this'}</Text>
                            </Pressable>
                            <Pressable onPress={() => navigation.navigate('ScreenRemote', { live: true })} style={[s.round, { borderColor: c.hairline }]} accessibilityLabel="Try on the mirror">
                              <Feather name="monitor" size={16} color={c.text} />
                            </Pressable>
                            {worn !== l.id && (
                              <Pressable
                                onPress={() => {
                                  ReactNativeHapticFeedback.trigger('impactLight');
                                  react.mutate({ itemIds: l.itemIds, liked: false, source: 'ask' });
                                  setPassed((p) => [...p, l.id]);
                                }}
                                style={[s.round, { borderColor: c.hairline }]}
                                accessibilityRole="button"
                                accessibilityLabel="Not for me"
                              >
                                <Feather name="thumbs-down" size={16} color={c.text} />
                              </Pressable>
                            )}
                          </View>
                        </View>
                      </View>
                    ))}
                  </ScrollView>
                )}
                {t.answer.shopping.slice(0, 1).map((sh) => (
                  <View key={sh.title} style={[s.shop, { backgroundColor: c.brassSubtle }]}>
                    <Text style={[type.h3, { color: c.text }]}>Worth adding: {sh.title.toLowerCase()}</Text>
                    <Text style={[type.meta, { color: c.secondaryForeground, marginTop: 4 }]}>{sh.reason} {sh.priceHint}</Text>
                    <View style={s.stores}>
                      {sh.links.map((ln) => (
                        <Pressable key={ln.store} onPress={() => Linking.openURL(ln.url).catch(() => {})} style={[s.store, { backgroundColor: c.card }]} accessibilityRole="link">
                          <Text style={[type.label, { color: c.text }]}>{ln.store}</Text>
                          <Feather name="external-link" size={12} color={c.mutedForeground} />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            ),
          )
        )}
        {ask.isPending && (
          <View style={[s.byline, { marginTop: 14 }]}>
            <Orb size={22} />
            <ActivityIndicator color={c.brass} size="small" />
            <Text style={[type.small, { color: c.mutedForeground }]}>Looking through your closet…</Text>
          </View>
        )}
      </ScrollView>

      <View style={[s.composer, { paddingBottom: Platform.OS === 'web' ? 12 : 8 }]}>
        {!empty && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginBottom: 10 }}>
            {['Warmer', 'More formal', 'Show another', 'What should I buy?'].map((q) => (
              <Pressable key={q} onPress={() => send(q)} style={[s.chip, { backgroundColor: c.card, borderColor: c.hairline }]}>
                <Text style={[type.label, { color: c.text }]}>{q}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        <View style={[s.box, { backgroundColor: c.card, borderColor: c.hairline }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Ask about an outfit…"
            placeholderTextColor={c.mutedForeground}
            style={[s.input, { color: c.text }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
            onSubmitEditing={() => send(text)}
            returnKeyType="send"
            accessibilityLabel="Ask ZORA"
          />
          <Pressable
            onPress={voice.listen}
            style={[s.send, { backgroundColor: c.tile }]}
            accessibilityRole="button"
            accessibilityLabel="Talk to ZORA"
          >
            <Feather name="mic" size={18} color={c.onTile} />
          </Pressable>
          <Pressable
            onPress={() => send(text)}
            disabled={!text.trim() || ask.isPending}
            style={[s.send, { backgroundColor: c.brass, opacity: text.trim() ? 1 : 0.45 }]}
            accessibilityRole="button"
            accessibilityLabel="Send"
          >
            <Feather name="send" size={18} color={c.onBrass} />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 8 },
  body: { paddingHorizontal: 20, paddingBottom: 24, flexGrow: 1 },
  hello: { alignItems: 'center', paddingTop: 28 },
  starters: { width: '100%', gap: 8, marginTop: 26 },
  starter: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1 },
  me: { alignSelf: 'flex-end', maxWidth: '84%', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 20, borderBottomRightRadius: 6, marginTop: 18 },
  byline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, marginBottom: 6 },
  zo: { alignSelf: 'flex-start', maxWidth: '90%', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 20, borderBottomLeftRadius: 6, borderWidth: 1 },
  look: { width: 250, borderRadius: 22, borderWidth: 1, overflow: 'hidden', padding: 6 },
  lookPhotos: { flexDirection: 'row', gap: 4, height: 150 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btn: { height: 42, borderRadius: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  btnText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 14 },
  round: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  shop: { marginTop: 12, borderRadius: 20, padding: 14 },
  stores: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  store: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17 },
  composer: { paddingHorizontal: 16, paddingTop: 8 },
  chip: { height: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, justifyContent: 'center' },
  box: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 58, borderRadius: 29, borderWidth: 1, paddingLeft: 18, paddingRight: 6 },
  input: { flex: 1, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 16, height: 56 },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
});
