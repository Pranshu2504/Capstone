/**
 * The voice assistant: the "Ask ZORA" sheet resting at the bottom of the app,
 * which unrolls into the conversation, and a hands-free "Hey ZORA" mode. It
 * hears and speaks with the browser's free speech engine; Sarvam is optional.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';

import { useUploadGarments, useVoiceStatus } from '@/api/hooks';
import type { VoiceTurn } from '@/api/types';
import { LinkImportSheet } from '@/components/LinkImportSheet';
import { MicTab, useSheetColors } from '@/components/voice/AskZoraTab';
import { Unroll } from '@/components/voice/Unroll';
import { brandHeading } from '@/constants/brand';
import { useColors } from '@/hooks/useColors';
import { micSupported, playSpeech, stopSpeech } from '@/lib/voice/mic';
import { createServerRecognizer } from '@/lib/voice/serverRecognizer';
import { VoiceSession, type Phase } from '@/lib/voice/session';
import { chime, createRecognizer, freeSpeechSupported, hush, keepAwake, say } from '@/lib/voice/speech';
import { isNo, isYes } from '@/lib/voice/wake';
import { REPLY_LANGUAGES, sendCommand, speakText, type ReplyLanguage } from '@/services/voiceApi';
import { pickImage, pickImages } from '@/utils/pickImage';
import { useVoiceActions, type Outcome } from './useVoiceActions';

const HEY_KEY = '@zora_hey_zora';
const LANGUAGE_KEY = '@zora_voice_language';
const ENGINE_KEY = '@zora_voice_engine';

/** Routes that show the bottom bar. */
const TABS = ['mirror', 'wardrobe', 'ask', 'lens', 'profile', 'Main'];

interface Voice {
  /** Opens the assistant and starts listening for one request. */
  listen: () => void;
  /** Closes the assistant, if it is open. */
  dismiss: () => void;
  open: boolean;
  handsFree: boolean;
  /** The bottom bar reports its height so the sheet can grow out of its top edge. */
  setBarHeight: (height: number) => void;
}
const VoiceContext = createContext<Voice>({ listen: () => {}, dismiss: () => {}, open: false, handsFree: false, setBarHeight: () => {} });
export const useVoice = () => useContext(VoiceContext);

interface Props {
  children: React.ReactNode;
  navigate: (name: string, params?: object) => void;
  goBack: () => void;
  /** Current screen: some have no sheet, and the tabs carry their own. */
  route: string;
}

export function VoiceAgent({ children, navigate, goBack, route }: Props) {
  const colors = useColors();
  const sheet = useSheetColors();
  const insets = useSafeAreaInsets();
  const [barHeight, setBarHeight] = useState(0);
  const status = useVoiceStatus();
  const upload = useUploadGarments();

  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [text, setText] = useState('');
  const [heard, setHeard] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hey, setHey] = useState(false);
  const [extra, setExtra] = useState<Pick<Outcome, 'confirm' | 'button' | 'image'>>({});
  const [link, setLink] = useState<string | null>(null);
  const [language, setLanguage] = useState<ReplyLanguage>('en-IN');
  /** The paid engine is only used when chosen. */
  const [premium, setPremium] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const serverReady = Boolean(status.data?.speech) && micSupported;
  const usePremium = premium && serverReady;
  const canHear = usePremium || freeSpeechSupported;

  const live = useRef({ usePremium, language, turns });
  live.current = { usePremium, language, turns };
  const confirmRef = useRef<{ run: () => Promise<string>; until: number } | null>(null);
  const lastItems = useRef<string[]>([]);
  const lastReply = useRef('');
  const session = useRef<VoiceSession | null>(null);

  const add = (role: VoiceTurn['role'], line: string) => setTurns((t) => [...t.slice(-9), { role, text: line }]);

  const interrupt = useCallback(() => {
    hush();
    stopSpeech();
  }, []);

  const speak = useCallback(async (line: string) => {
    if (!line) return;
    lastReply.current = line;
    setSpeaking(true);
    try {
      if (live.current.usePremium) {
        const spoken = await speakText(line, live.current.language).catch(() => null);
        add('zora', spoken?.text ?? line);
        if (spoken) await playSpeech(spoken.audio, spoken.text, live.current.language);
        else await say(line);
      } else {
        add('zora', line);
        await say(line);
      }
    } finally {
      setSpeaking(false);
    }
  }, []);

  const applyHandsFree = useCallback((on: boolean) => {
    setHey(on);
    void AsyncStorage.setItem(HEY_KEY, on ? 'on' : 'off');
    session.current?.setHandsFree(on);
    keepAwake(on);
  }, []);

  const run = useVoiceActions({
    navigate,
    goBack,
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
        lastItems.current = added.map((i) => i.id);
        await speak(`Added ${added.map((i) => i.name).join(', ')}.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't add that photo.");
      }
    },
  });
  const runRef = useRef(run);
  runRef.current = run;

  /** One request, from hearing it to answering it. */
  const handle = useCallback(
    async (request: string): Promise<{ followUp?: boolean }> => {
      setOpen(true);
      setError(null);
      setHeard('');
      add('user', request);
      const pending = confirmRef.current;
      confirmRef.current = null;
      setExtra({});
      if (pending && Date.now() < pending.until && (isYes(request) || isNo(request))) {
        await speak(isYes(request) ? await pending.run() : 'Okay, I left it as it is.');
        return {};
      }
      try {
        const command = await sendCommand(request, live.current.turns.slice(-6), lastItems.current);
        const lines: string[] = [];
        let shown: typeof extra = {};
        let followUp = false;
        let close = false;
        let handsFree: boolean | undefined;
        for (const action of command.actions) {
          const outcome = await runRef.current(action);
          if (outcome.say) lines.push(outcome.say);
          if (outcome.repeat) lines.push(lastReply.current || "I haven't said anything yet.");
          if (outcome.confirm) {
            confirmRef.current = { run: outcome.confirm.run, until: Date.now() + 30_000 };
            lines.push(outcome.confirm.question);
          }
          if (outcome.button || outcome.image || outcome.confirm) shown = { button: outcome.button, image: outcome.image, confirm: outcome.confirm };
          if (outcome.items?.length) lastItems.current = outcome.items;
          if (outcome.expectReply || outcome.confirm) followUp = true;
          if (outcome.handsFree !== undefined) handsFree = outcome.handsFree;
          if (outcome.stop) close = true;
          // A yes is needed before anything else happens.
          if (outcome.confirm) break;
        }
        const reply = lines.join(' ') || command.reply || 'Done.';
        setExtra(shown);
        if (handsFree !== undefined) applyHandsFree(handsFree);
        await speak(reply);
        if (close) {
          setOpen(false);
          return {};
        }
        // A question back deserves an answer without repeating the name.
        return { followUp: followUp || reply.trim().endsWith('?') };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Something went wrong.';
        setError(message);
        await say("Sorry, that didn't work.");
        return {};
      }
    },
    [applyHandsFree, speak],
  );
  const handleRef = useRef(handle);
  handleRef.current = handle;

  // One listening session, rebuilt only if the engine changes.
  if (!session.current) {
    session.current = new VoiceSession({
      create: () => (live.current.usePremium ? createServerRecognizer() : createRecognizer()),
      handle: (request) => handleRef.current(request),
      interrupt,
      onPhase: setPhase,
      onHeard: setHeard,
      onWake: () => {
        chime();
        setOpen(true);
        setError(null);
      },
      onProblem: (message, fatal) => {
        setError(message);
        setOpen(true);
        if (fatal) {
          setHey(false);
          keepAwake(false);
        }
      },
    });
  }

  useEffect(() => {
    void Promise.all([AsyncStorage.getItem(HEY_KEY), AsyncStorage.getItem(LANGUAGE_KEY), AsyncStorage.getItem(ENGINE_KEY)]).then(([h, l, e]) => {
      if (REPLY_LANGUAGES.some((x) => x.code === l)) setLanguage(l as ReplyLanguage);
      setPremium(e === 'sarvam');
      setHey(h === 'on');
      setLoaded(true);
    });
  }, []);

  // Resume hands-free once we know which engine to use.
  const resumed = useRef(false);
  useEffect(() => {
    if (!loaded || resumed.current || !canHear) return;
    resumed.current = true;
    if (hey) applyHandsFree(true);
  }, [loaded, canHear, hey, applyHandsFree]);

  // Let go of the microphone while the app is in the background.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const doc = (globalThis as unknown as { document: { hidden: boolean; addEventListener: (n: string, f: () => void) => void; removeEventListener: (n: string, f: () => void) => void } }).document;
    const change = () => {
      if (doc.hidden) session.current?.suspend();
      else {
        session.current?.resume();
        keepAwake(Boolean(session.current?.handsFree));
      }
    };
    doc.addEventListener('visibilitychange', change);
    return () => {
      doc.removeEventListener('visibilitychange', change);
      session.current?.dispose();
      keepAwake(false);
    };
  }, []);

  const listen = useCallback(() => {
    setOpen(true);
    setError(null);
    if (!live.current.usePremium && !freeSpeechSupported) return;
    chime();
    session.current?.listen();
  }, []);

  const chooseLanguage = (code: ReplyLanguage) => {
    setLanguage(code);
    void AsyncStorage.setItem(LANGUAGE_KEY, code);
  };

  const choosePremium = (on: boolean) => {
    // Restart listening with the other engine.
    session.current?.cancel();
    session.current?.setHandsFree(false);
    setPremium(on);
    live.current.usePremium = on && serverReady;
    void AsyncStorage.setItem(ENGINE_KEY, on ? 'sarvam' : 'free');
    if (hey) session.current?.setHandsFree(true);
  };

  const close = () => {
    setOpen(false);
    confirmRef.current = null;
    setExtra({});
    setHeard('');
    session.current?.cancel();
  };

  const send = (request: string) => void session.current?.submit(request);

  const submit = () => {
    const request = text.trim();
    if (!request) return;
    setText('');
    send(request);
  };

  const hidden = ['Door', 'Interview', 'ProfileSetup', ''].includes(route);
  const onTabs = TABS.includes(route);
  // Screens without a bottom bar get the mic tab along the bottom of the screen.
  const ownEdge = !hidden && !onTabs;
  const safeBottom = Math.max(insets.bottom, Platform.OS === 'web' ? 0 : 6);
  const label = speaking ? 'Speaking… tap the mic to cut in' : { idle: 'Tap the mic and speak', waiting: 'Say “Hey ZORA”', listening: 'Listening…', thinking: 'Working on it…' }[phase];

  return (
    <VoiceContext.Provider value={{ listen, dismiss: () => open && close(), open, handsFree: hey, setBarHeight }}>
      <View style={styles.fill}>
        <View style={styles.fill}>{children}</View>
        {ownEdge && (
          <View style={{ backgroundColor: colors.background }}>
            <MicTab onPress={listen} live={hey} />
            <View style={{ height: safeBottom + 1, backgroundColor: sheet.sheet }} />
          </View>
        )}
        {/* Clips the sheet while it travels, so it appears from behind the bar. */}
        <View style={[styles.slot, { bottom: onTabs ? barHeight : 0 }]} pointerEvents="box-none">
          <Unroll open={open && !hidden} style={styles.roll}>
            {() => (
          <View style={[styles.panel, { backgroundColor: sheet.sheet, borderColor: sheet.line, shadowColor: sheet.glow, paddingBottom: onTabs ? 14 : 14 + safeBottom }]}>
            <View style={styles.head}>
              <TouchableOpacity onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close assistant" style={[styles.cross, { borderColor: sheet.line }]}>
                <Feather name="x" size={18} color={sheet.ink} />
              </TouchableOpacity>
              <Text style={[styles.status, { color: colors.mutedForeground }]} accessibilityLiveRegion="polite">{label}</Text>
              {((phase === 'thinking' && !speaking) || upload.isPending) && <ActivityIndicator size="small" color={sheet.glow} />}
              <Text style={[brandHeading, styles.title, { color: sheet.ink }]}>Ask ZORA</Text>
            </View>
            <ScrollView style={styles.log} contentContainerStyle={{ gap: 8 }}>
              {!turns.length && (
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                  Try “suggest an outfit for dinner”, then “try it on”. Or “what’s the weather”, “put my jeans in the laundry”, “open my closet and switch to dark mode”. Ask “what can you do” for more.
                </Text>
              )}
              {turns.slice(-6).map((t, i) => (
                <Text key={i} style={[styles.line, t.role === 'user' ? [styles.mine, { backgroundColor: colors.text, color: colors.background }] : { color: colors.text }]}>
                  {t.text}
                </Text>
              ))}
              {heard ? <Text style={[styles.line, styles.caption, { color: colors.mutedForeground }]}>{heard}…</Text> : null}
              {extra.image ? <Image source={{ uri: extra.image }} style={styles.shot} resizeMode="contain" /> : null}
            </ScrollView>
            {extra.confirm && (
              <View style={styles.row}>
                <Chip label="Yes" filled onPress={() => send('yes')} />
                <Chip label="No" onPress={() => send('no')} />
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
                disabled={!text.trim() && !canHear}
                style={[styles.mic, { backgroundColor: phase === 'listening' && !text.trim() ? colors.success : colors.brass, opacity: text.trim() || canHear ? 1 : 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={text.trim() ? 'Send' : 'Speak'}
              >
                <Feather name={text.trim() ? 'send' : 'mic'} size={18} color={colors.onBrass} />
              </Pressable>
            </View>
            {canHear ? (
              <View style={styles.row}>
                <Text style={[styles.hint, { color: colors.mutedForeground, flex: 1 }]}>
                  Hands-free “Hey ZORA” while the app is open. {usePremium ? 'What it hears is sent to Sarvam.' : 'Uses your browser’s free speech service.'}
                </Text>
                <Switch value={hey} onValueChange={applyHandsFree} accessibilityLabel="Hey ZORA hands-free" />
              </View>
            ) : (
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                {Platform.OS !== 'web' ? 'Voice works in the web app; you can type here.' : 'This browser has no free speech recognition. Use Chrome, Edge or Safari, or type here.'}
              </Text>
            )}
            {serverReady && (
              <View style={styles.row}>
                <Text style={[styles.hint, { color: colors.mutedForeground, flex: 1 }]}>Sarvam voice (uses paid credits): Hindi and Punjabi replies</Text>
                <Switch value={premium} onValueChange={choosePremium} accessibilityLabel="Use Sarvam voice" />
              </View>
            )}
            {usePremium && (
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
          </View>
            )}
          </Unroll>
        </View>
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
  slot: { position: 'absolute', left: 0, right: 0, top: 0, justifyContent: 'flex-end', overflow: 'hidden' },
  roll: { maxHeight: '88%' },
  panel: { flexShrink: 1, minHeight: 300, borderWidth: 1, borderBottomWidth: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 14, paddingTop: 12, gap: 10, shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: -4 }, elevation: 10 },
  cross: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 17, letterSpacing: 0.3 },
  status: { flex: 1, fontFamily: 'SchibstedGrotesk_500Medium', fontSize: 12 },
  log: { flexGrow: 1, flexShrink: 1 },
  caption: { alignSelf: 'flex-end', fontStyle: 'italic' },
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
