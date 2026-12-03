/**
 * The voice assistant: a mic button on every screen, a small panel with the
 * conversation, and an optional "Hey ZORA" mode that listens while the app is
 * open. Speech goes to the server (Sarvam); nothing is kept.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Feather from 'react-native-vector-icons/Feather';

import { useUploadGarments, useVoiceStatus } from '@/api/hooks';
import type { VoiceTurn } from '@/api/types';
import { LinkImportSheet } from '@/components/LinkImportSheet';
import { Orb } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { micSupported, openMic, playSpeech, stopSpeech, type Mic } from '@/lib/voice/mic';
import { isNo, isYes, parseWake } from '@/lib/voice/wake';
import { REPLY_LANGUAGES, sendCommand, speakText, transcribeClip, type ReplyLanguage } from '@/services/voiceApi';
import { pickImage, pickImages } from '@/utils/pickImage';
import { useVoiceActions, type Outcome } from './useVoiceActions';

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
const HEY_KEY = '@zora_hey_zora';
const LANGUAGE_KEY = '@zora_voice_language';
const FOLLOW_UP_MS = 15_000;

interface Voice {
  /** Opens the assistant and starts listening for one request. */
  listen: () => void;
}
const VoiceContext = createContext<Voice>({ listen: () => {} });
export const useVoice = () => useContext(VoiceContext);

interface Props {
  children: React.ReactNode;
  navigate: (name: string, params?: object) => void;
  /** Current screen, to keep the floating button out of the way. */
  route: string;
}

export function VoiceAgent({ children, navigate, route }: Props) {
  const colors = useColors();
  const status = useVoiceStatus();
  const upload = useUploadGarments();
  const speech = Boolean(status.data?.speech) && micSupported;

  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [hey, setHey] = useState(false);
  const [language, setLanguage] = useState<ReplyLanguage>('en-IN');
  const languageRef = useRef(language);
  languageRef.current = language;
  useEffect(() => {
    void AsyncStorage.getItem(LANGUAGE_KEY).then((v) => {
      if (REPLY_LANGUAGES.some((l) => l.code === v)) setLanguage(v as ReplyLanguage);
    });
  }, []);
  const chooseLanguage = (code: ReplyLanguage) => {
    setLanguage(code);
    void AsyncStorage.setItem(LANGUAGE_KEY, code);
  };
  const [extra, setExtra] = useState<Pick<Outcome, 'confirm' | 'button' | 'image'>>({});
  const [link, setLink] = useState<string | null>(null);

  const mic = useRef<Mic | null>(null);
  const opening = useRef<Promise<void> | null>(null);
  const heyRef = useRef(false);
  /** Until when speech counts as addressed to ZORA without the wake word. */
  const awake = useRef(0);
  const busy = useRef(false);
  /** A request made while ZORA was still answering the last one. */
  const queued = useRef<string | null>(null);
  const turnsRef = useRef<VoiceTurn[]>([]);
  turnsRef.current = turns;
  const confirmRef = useRef<{ question: string; run: () => Promise<string>; until: number } | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const add = (role: VoiceTurn['role'], line: string) => setTurns((t) => [...t.slice(-9), { role, text: line }]);

  const closeMic = useCallback(() => {
    clearTimeout(idleTimer.current);
    mic.current?.stop();
    mic.current = null;
  }, []);

  /** Back to waiting: for the wake word if that's on, otherwise the mic closes. */
  const settle = useCallback(() => {
    clearTimeout(idleTimer.current);
    const waiting = awake.current > Date.now();
    if (!heyRef.current && !waiting) closeMic();
    else mic.current?.pause(false);
    setPhase(waiting ? 'listening' : 'idle');
    if (waiting) {
      idleTimer.current = setTimeout(() => {
        awake.current = 0;
        if (!heyRef.current) closeMic();
        setPhase('idle');
      }, awake.current - Date.now());
    }
  }, [closeMic]);

  const say = useCallback(
    async (line: string) => {
      setPhase('speaking');
      mic.current?.pause(true);
      const spoken = status.data?.speech ? await speakText(line, languageRef.current).catch(() => null) : null;
      add('zora', spoken?.text ?? line);
      // Without Sarvam's audio the line is still English, so the browser reads it as such.
      await playSpeech(spoken?.audio ?? null, spoken?.text ?? line, spoken ? languageRef.current : 'en-IN');
    },
    [status.data?.speech],
  );

  const run = useVoiceActions({
    navigate,
    openLink: (url) => {
      setOpen(false);
      setLink(url);
    },
    pickPhoto: async (source) => {
      try {
        const images = source === 'gallery' ? await pickImages('gallery') : [await pickImage('camera')].filter((i) => i !== null);
        if (!images.length) return;
        setExtra({});
        add('zora', 'Adding to your closet…');
        const added = await upload.mutateAsync(images);
        await say(`Added ${added.map((i) => i.name).join(', ')}.`);
        settle();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't add that photo.");
      }
    },
  });
  const runRef = useRef(run);
  runRef.current = run;

  const handle = useCallback(
    async (request: string) => {
      if (busy.current) {
        queued.current = request;
        stopSpeech();
        return;
      }
      busy.current = true;
      awake.current = 0;
      clearTimeout(idleTimer.current);
      setOpen(true);
      setError(null);
      setPhase('thinking');
      mic.current?.pause(true);
      add('user', request);
      try {
        const pending = confirmRef.current;
        confirmRef.current = null;
        setExtra({});
        if (pending && Date.now() < pending.until && (isYes(request) || isNo(request))) {
          await say(isYes(request) ? await pending.run() : 'Okay, I left it as it is.');
          return;
        }
        const command = await sendCommand(request, turnsRef.current.slice(-6));
        let reply = command.reply;
        let shown: typeof extra = {};
        let stop = false;
        for (const action of command.actions) {
          const outcome = await runRef.current(action);
          if (outcome.say) reply = outcome.say;
          if (outcome.confirm) {
            confirmRef.current = { ...outcome.confirm, until: Date.now() + 30_000 };
            reply = outcome.confirm.question;
          }
          if (outcome.button || outcome.image || outcome.confirm) shown = { button: outcome.button, image: outcome.image, confirm: outcome.confirm };
          if (outcome.expectReply || outcome.confirm) awake.current = Number.MAX_SAFE_INTEGER;
          if (outcome.stop) stop = true;
        }
        // A question back deserves an answer without repeating the wake word.
        if (reply.trim().endsWith('?')) awake.current = Number.MAX_SAFE_INTEGER;
        setExtra(shown);
        await say(reply);
        if (awake.current) awake.current = Date.now() + FOLLOW_UP_MS;
        if (stop) {
          awake.current = 0;
          heyRef.current = false;
          setHey(false);
          void AsyncStorage.setItem(HEY_KEY, 'off');
          setOpen(false);
        }
      } catch (err) {
        awake.current = 0;
        const message = err instanceof Error ? err.message : 'Something went wrong.';
        setError(message);
        await playSpeech(null, "Sorry, that didn't work.");
      } finally {
        busy.current = false;
        settle();
        const next = queued.current;
        queued.current = null;
        if (next) setTimeout(() => void handleRef.current(next), 0);
      }
    },
    [say, settle],
  );
  const handleRef = useRef(handle);
  handleRef.current = handle;

  const onPhrase = useCallback(async (wav: Blob) => {
    if (busy.current) return;
    const addressed = awake.current > Date.now();
    try {
      if (addressed) setPhase('thinking');
      const heard = await transcribeClip(wav);
      if (!heard) return void (addressed && setPhase('listening'));
      const { woke, rest } = parseWake(heard);
      if (!woke && !addressed) return;
      if (woke && !rest) {
        setOpen(true);
        awake.current = Number.MAX_SAFE_INTEGER;
        busy.current = true;
        try {
          await say('Yes?');
        } finally {
          busy.current = false;
        }
        awake.current = Date.now() + FOLLOW_UP_MS;
        return settle();
      }
      await handleRef.current(rest);
    } catch (err) {
      // Background listening stays quiet about hiccups; a request in progress doesn't.
      if (addressed) setError(err instanceof Error ? err.message : "I couldn't hear that.");
      settle();
    }
  }, [say, settle]);
  const phraseRef = useRef(onPhrase);
  phraseRef.current = onPhrase;
  const settleRef = useRef(settle);
  settleRef.current = settle;

  const ensureMic = useCallback(async () => {
    if (mic.current) return;
    opening.current ??= openMic({
      onPhrase: (wav) => void phraseRef.current(wav),
      // Someone started speaking: don't let the follow-up window run out mid-sentence.
      onStart: () => {
        if (awake.current <= Date.now()) return;
        awake.current = Date.now() + FOLLOW_UP_MS;
        settleRef.current();
      },
    })
      .then((m) => {
        mic.current = m;
      })
      .finally(() => {
        opening.current = null;
      });
    await opening.current;
  }, []);

  const listen = useCallback(async () => {
    setOpen(true);
    setError(null);
    stopSpeech();
    if (!speech) return;
    try {
      await ensureMic();
      awake.current = Date.now() + FOLLOW_UP_MS;
      settle();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open the microphone.");
    }
  }, [ensureMic, settle, speech]);

  const setHeyZora = useCallback(
    async (on: boolean) => {
      heyRef.current = on;
      setHey(on);
      void AsyncStorage.setItem(HEY_KEY, on ? 'on' : 'off');
      if (!on) {
        awake.current = 0;
        closeMic();
        return setPhase('idle');
      }
      try {
        await ensureMic();
        settle();
      } catch (err) {
        heyRef.current = false;
        setHey(false);
        setError(err instanceof Error ? err.message : "Couldn't open the microphone.");
      }
    },
    [closeMic, ensureMic, settle],
  );

  // Resume "Hey ZORA" if it was left on.
  useEffect(() => {
    if (!speech) return;
    void AsyncStorage.getItem(HEY_KEY).then((v) => {
      if (v === 'on') void setHeyZora(true);
    });
  }, [speech, setHeyZora]);

  useEffect(() => () => closeMic(), [closeMic]);

  const close = () => {
    setOpen(false);
    stopSpeech();
    awake.current = 0;
    confirmRef.current = null;
    setExtra({});
    if (!heyRef.current) closeMic();
    setPhase('idle');
  };

  const submit = () => {
    const request = text.trim();
    if (!request) return;
    setText('');
    void handle(request);
  };

  const hidden = ['Door', 'Interview', 'ProfileSetup', ''].includes(route);
  const label = { idle: hey ? 'Say “Hey ZORA”' : 'Tap the mic and speak', listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…' }[phase];

  return (
    <VoiceContext.Provider value={{ listen }}>
      <View style={styles.fill}>
        {children}
        {!hidden && !open && route !== 'ask' && (
          <Pressable style={styles.fab} onPress={listen} accessibilityRole="button" accessibilityLabel="Talk to ZORA">
            <Orb size={52}>
              <Feather name="mic" size={20} color="#FFFFFF" />
            </Orb>
            {hey && <View style={[styles.live, { backgroundColor: colors.success, borderColor: colors.background }]} />}
          </Pressable>
        )}
        {open && (
          <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
            <View style={styles.head}>
              <Text style={[styles.title, { color: colors.text }]}>ZORA</Text>
              <Text style={[styles.status, { color: colors.mutedForeground }]} accessibilityLiveRegion="polite">{label}</Text>
              {(phase === 'thinking' || upload.isPending) && <ActivityIndicator size="small" color={colors.brass} />}
              <TouchableOpacity onPress={close} hitSlop={12} accessibilityLabel="Close assistant">
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.log} contentContainerStyle={{ gap: 8 }}>
              {!turns.length && (
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                  Try “show my blue shirts”, “suggest an outfit for dinner”, “connect the mirror” or “try on the camel coat”.
                </Text>
              )}
              {turns.slice(-6).map((t, i) => (
                <Text key={i} style={[styles.line, t.role === 'user' ? [styles.mine, { backgroundColor: colors.text, color: colors.background }] : { color: colors.text }]}>
                  {t.text}
                </Text>
              ))}
              {extra.image ? <Image source={{ uri: extra.image }} style={styles.shot} resizeMode="contain" /> : null}
            </ScrollView>
            {extra.confirm && (
              <View style={styles.row}>
                <Chip label="Yes" filled onPress={() => handle('yes')} />
                <Chip label="No" onPress={() => handle('no')} />
              </View>
            )}
            {extra.button && <Chip label={extra.button.label} filled onPress={extra.button.press} />}
            {error && <Text style={[styles.hint, { color: colors.danger }]}>{error}</Text>}
            <View style={styles.row}>
              <TextInput
                value={text}
                onChangeText={setText}
                onSubmitEditing={submit}
                placeholder="Or type here…"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.input, { color: colors.text, borderColor: colors.hairline, backgroundColor: colors.background }]}
                accessibilityLabel="Type a request"
              />
              <Pressable
                onPress={text.trim() ? submit : listen}
                disabled={!text.trim() && !speech}
                style={[styles.mic, { backgroundColor: colors.brass, opacity: text.trim() || speech ? 1 : 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={text.trim() ? 'Send' : 'Speak'}
              >
                <Feather name={text.trim() ? 'send' : 'mic'} size={18} color={colors.onBrass} />
              </Pressable>
            </View>
            {speech && (
              <View style={styles.row}>
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>Replies in</Text>
                {REPLY_LANGUAGES.map((l) => (
                  <TouchableOpacity
                    key={l.code}
                    onPress={() => chooseLanguage(l.code)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: language === l.code }}
                    style={[styles.language, { borderColor: language === l.code ? colors.brass : colors.hairline, backgroundColor: language === l.code ? colors.brass : colors.card }]}
                  >
                    <Text style={[styles.hint, { color: language === l.code ? colors.onBrass : colors.text }]}>{l.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {speech ? (
              <View style={styles.row}>
                <Text style={[styles.hint, { color: colors.mutedForeground, flex: 1 }]}>
                  Hey ZORA: listens while the app is open and sends what it hears to Sarvam to spot its name.
                </Text>
                <Switch value={hey} onValueChange={setHeyZora} accessibilityLabel="Hey ZORA" />
              </View>
            ) : (
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                {!micSupported ? 'Voice works in the web app; you can type here.' : status.data ? 'Voice needs a Sarvam key on the server; you can type here.' : 'Connecting…'}
              </Text>
            )}
          </View>
        )}
        <LinkImportSheet visible={link !== null} initialUrl={link ?? ''} onClose={() => setLink(null)} onAdded={() => { setLink(null); navigate('Main', { screen: 'wardrobe' }); }} />
      </View>
    </VoiceContext.Provider>
  );
}

function Chip({ label, onPress, filled }: { label: string; onPress: () => void; filled?: boolean }) {
  const colors = useColors();
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" style={[styles.chip, filled ? { backgroundColor: colors.brass, borderColor: colors.brass } : { borderColor: colors.hairline }]}>
      <Text style={[styles.chipText, { color: filled ? colors.onBrass : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fab: { position: 'absolute', left: 14, bottom: Platform.OS === 'web' ? 104 : 96 },
  live: { position: 'absolute', right: 0, top: 0, width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  panel: { position: 'absolute', left: 10, right: 10, bottom: Platform.OS === 'web' ? 100 : 92, maxHeight: '62%', borderWidth: 1, borderRadius: 24, padding: 14, gap: 10, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontFamily: 'SchibstedGrotesk_800ExtraBold', fontSize: 16 },
  status: { flex: 1, fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12 },
  log: { flexGrow: 0, flexShrink: 1 },
  line: { fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 14, lineHeight: 20 },
  mine: { alignSelf: 'flex-end', maxWidth: '85%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, overflow: 'hidden' },
  hint: { fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 12, lineHeight: 17 },
  shot: { width: '100%', height: 180, borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  language: { height: 28, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, justifyContent: 'center' },
  input: { flex: 1, minWidth: 0, height: 44, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 15 },
  mic: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 40, paddingHorizontal: 18, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  chipText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
});
