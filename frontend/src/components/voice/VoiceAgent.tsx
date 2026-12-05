/**
 * The voice assistant: the "Ask ZORA" sheet resting at the bottom of the app,
 * which unrolls into the conversation. It hears with the browser's free speech
 * engine and answers in Sarvam's natural voice (English or Hindi) when the
 * server has it, else the browser's. The mic button starts it, and stops it;
 * with "Hey ZORA" on, saying the name does too.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';

import { useUploadGarments, useVoiceStatus } from '@/api/hooks';
import type { VoiceTurn } from '@/api/types';
import { LinkImportSheet } from '@/components/LinkImportSheet';
import { MicTab, useSheetColors } from '@/components/voice/AskZoraTab';
import { Unroll } from '@/components/voice/Unroll';
import { brandHeading } from '@/constants/brand';
import { useColors } from '@/hooks/useColors';
import { VoiceSession, type Phase } from '@/lib/voice/session';
import { chime, createRecognizer, freeSpeechSupported, hush, say } from '@/lib/voice/speech';
import { hushNatural, replyLanguageFor, speakNatural } from '@/lib/voice/natural';
import { isNo, isYes } from '@/lib/voice/wake';
import { sendCommand, type ReplyLanguage } from '@/services/voiceApi';
import { pickImage, pickImages } from '@/utils/pickImage';
import { useVoiceActions, type Outcome } from './useVoiceActions';

/** Whether "Hey ZORA" listening is on, remembered per browser. On unless turned off. */
const HEY_ZORA_KEY = 'zora.voice.heyZora';
const storage = (): { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void } | null => {
  try {
    return Platform.OS === 'web' ? (globalThis as unknown as { localStorage?: ReturnType<typeof storage> }).localStorage ?? null : null;
  } catch {
    return null;
  }
};
const heyZoraSaved = () => storage()?.getItem(HEY_ZORA_KEY) !== 'off';

/** True when the browser already lets ZORA use the microphone, so listening needs no prompt. */
async function micAllowed(): Promise<boolean> {
  try {
    const nav = (globalThis as unknown as { navigator?: { permissions?: { query: (p: { name: string }) => Promise<{ state: string }> } } }).navigator;
    const status = await nav?.permissions?.query({ name: 'microphone' });
    return status?.state === 'granted';
  } catch {
    return false;
  }
}

/** Stops both voices. */
const quiet = () => {
  hush();
  hushNatural();
};

/** Routes that show the bottom bar. */
const TABS = ['mirror', 'wardrobe', 'ask', 'lens', 'profile', 'Main'];

interface Voice {
  /** The mic button: opens the assistant and listens, or stops it if it is busy. */
  listen: () => void;
  /** Closes the assistant, if it is open. */
  dismiss: () => void;
  open: boolean;
  /** The bottom bar reports its height so the sheet can grow out of its top edge. */
  setBarHeight: (height: number) => void;
}
const VoiceContext = createContext<Voice>({ listen: () => {}, dismiss: () => {}, open: false, setBarHeight: () => {} });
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
  const upload = useUploadGarments();

  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [text, setText] = useState('');
  const [heard, setHeard] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<Pick<Outcome, 'confirm' | 'button' | 'image'>>({});
  const [link, setLink] = useState<string | null>(null);

  const canHear = freeSpeechSupported;
  const natural = useVoiceStatus().data?.speech === true;
  const naturalRef = useRef(natural);
  naturalRef.current = natural;
  /** The language of the request being answered: replies follow it. */
  const language = useRef<ReplyLanguage>('en-IN');
  const [heyZora, setHeyZora] = useState(heyZoraSaved);
  const heyZoraRef = useRef(heyZora);
  heyZoraRef.current = heyZora;

  const live = useRef({ turns });
  live.current = { turns };
  const confirmRef = useRef<{ run: () => Promise<string>; until: number } | null>(null);
  const lastItems = useRef<string[]>([]);
  const lastReply = useRef('');
  const session = useRef<VoiceSession | null>(null);

  const add = (role: VoiceTurn['role'], line: string) => setTurns((t) => [...t.slice(-9), { role, text: line }]);

  const speak = useCallback(async (line: string) => {
    if (!line) return;
    lastReply.current = line;
    setSpeaking(true);
    try {
      if (naturalRef.current) {
        try {
          // The words appear as they are spoken (in Hindi, if that is the language).
          await speakNatural(line, language.current, (spoken) => add('zora', spoken));
          return;
        } catch {
          /* the server's voice is unavailable: use the browser's */
        }
      }
      add('zora', line);
      await say(line);
    } finally {
      setSpeaking(false);
    }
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
    async (request: string, stopped: () => boolean): Promise<{ followUp?: boolean }> => {
      setOpen(true);
      setError(null);
      setHeard('');
      language.current = replyLanguageFor(request);
      add('user', request);
      const pending = confirmRef.current;
      confirmRef.current = null;
      setExtra({});
      if (pending && Date.now() < pending.until && (isYes(request) || isNo(request))) {
        const answer = isYes(request) ? await pending.run() : 'Okay, I left it as it is.';
        if (!stopped()) await speak(answer);
        return {};
      }
      try {
        const command = await sendCommand(request, live.current.turns.slice(-6), lastItems.current);
        if (stopped()) return {};
        const lines: string[] = [];
        let shown: typeof extra = {};
        let followUp = false;
        let close = false;
        for (const action of command.actions) {
          const outcome = await runRef.current(action);
          if (stopped()) return {};
          if (outcome.say) lines.push(outcome.say);
          if (outcome.repeat) lines.push(lastReply.current || "I haven't said anything yet.");
          if (outcome.confirm) {
            confirmRef.current = { run: outcome.confirm.run, until: Date.now() + 30_000 };
            lines.push(outcome.confirm.question);
          }
          if (outcome.button || outcome.image || outcome.confirm) shown = { button: outcome.button, image: outcome.image, confirm: outcome.confirm };
          if (outcome.items?.length) lastItems.current = outcome.items;
          if (outcome.expectReply || outcome.confirm) followUp = true;
          if (outcome.stop) close = true;
          // A yes is needed before anything else happens.
          if (outcome.confirm) break;
        }
        const reply = lines.join(' ') || command.reply || 'Done.';
        setExtra(shown);
        await speak(reply);
        if (stopped()) return {};
        if (close) {
          setOpen(false);
          return {};
        }
        // A question back deserves an answer without repeating the name.
        return { followUp: followUp || reply.trim().endsWith('?') };
      } catch (err) {
        if (stopped()) return {};
        const message = err instanceof Error ? err.message : 'Something went wrong.';
        setError(message);
        await say("Sorry, that didn't work.");
        return {};
      }
    },
    [speak],
  );
  const handleRef = useRef(handle);
  handleRef.current = handle;

  // One listening session for the life of the app.
  if (!session.current) {
    session.current = new VoiceSession({
      create: createRecognizer,
      handle: (request, stopped) => handleRef.current(request, stopped),
      interrupt: quiet,
      onPhase: setPhase,
      onHeard: setHeard,
      onWake: () => {
        chime();
        setOpen(true);
        setError(null);
      },
      onProblem: (message) => {
        setError(message);
        setOpen(true);
      },
    });
  }

  // "Hey ZORA": listen for the name whenever it is on and the microphone is
  // already allowed. A first-time visitor is never prompted on opening the
  // app; their first mic tap grants it, and hands-free starts from then on.
  useEffect(() => {
    if (!freeSpeechSupported) return;
    storage()?.setItem(HEY_ZORA_KEY, heyZora ? 'on' : 'off');
    if (!heyZora) {
      session.current?.setHandsFree(false);
      return;
    }
    let cancelled = false;
    void micAllowed().then((ok) => {
      if (ok && !cancelled) session.current?.setHandsFree(true);
    });
    return () => {
      cancelled = true;
    };
  }, [heyZora]);

  // Let go of the microphone while the app is in the background.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const doc = (globalThis as unknown as { document: { hidden: boolean; addEventListener: (n: string, f: () => void) => void; removeEventListener: (n: string, f: () => void) => void } }).document;
    const change = () => {
      if (doc.hidden) session.current?.suspend();
      else session.current?.resume();
    };
    doc.addEventListener('visibilitychange', change);
    return () => {
      doc.removeEventListener('visibilitychange', change);
      session.current?.dispose();
    };
  }, []);

  /** Talking, listening or working: the mic button then means stop. */
  const active = speaking || phase === 'listening' || phase === 'thinking';
  const activeRef = useRef(active);
  activeRef.current = active;

  const stop = () => {
    session.current?.cancel();
    setSpeaking(false);
    confirmRef.current = null;
    setExtra({});
    setHeard('');
  };

  const listen = useCallback(() => {
    setOpen(true);
    setError(null);
    if (activeRef.current) {
      activeRef.current = false;
      stop();
      return;
    }
    if (!freeSpeechSupported) return;
    chime();
    session.current?.listen();
    // Using the mic allows it: from now on the name alone is enough.
    if (heyZoraRef.current) session.current?.setHandsFree(true);
  }, []);

  const close = () => {
    setOpen(false);
    stop();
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
  const label = speaking ? 'Speaking…' : { idle: '', waiting: '', listening: 'Listening…', thinking: 'Working on it…' }[phase];
  const showStop = active && !text.trim();

  return (
    <VoiceContext.Provider value={{ listen, dismiss: () => open && close(), open, setBarHeight }}>
      <View style={styles.fill}>
        <View style={styles.fill}>{children}</View>
        {ownEdge && (
          <View style={{ backgroundColor: colors.background }}>
            <MicTab onPress={listen} />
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
                disabled={!text.trim() && !canHear && !active}
                style={[styles.mic, { backgroundColor: phase === 'listening' && !text.trim() ? colors.success : colors.brass, opacity: text.trim() || canHear || active ? 1 : 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={text.trim() ? 'Send' : showStop ? 'Stop' : 'Speak'}
              >
                <Feather name={text.trim() ? 'send' : showStop ? 'square' : 'mic'} size={18} color={colors.onBrass} />
              </Pressable>
            </View>
            {canHear && (
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                {heyZora ? 'Say "Hey ZORA" any time, in English or Hindi. ' : '"Hey ZORA" is off. '}
                <Text style={{ color: colors.brassText }} onPress={() => setHeyZora((on) => !on)} accessibilityRole="button">
                  {heyZora ? 'Turn off' : 'Turn on'}
                </Text>
              </Text>
            )}
            {!canHear && (
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                {Platform.OS !== 'web' ? 'Voice works in the web app; you can type here.' : 'This browser has no free speech recognition. Use Chrome, Edge or Safari, or type here.'}
              </Text>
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
  input: { flex: 1, minWidth: 0, height: 44, borderRadius: 22, borderWidth: 1, paddingHorizontal: 16, fontFamily: 'SchibstedGrotesk_400Regular', fontSize: 15 },
  mic: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 40, paddingHorizontal: 18, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  chipText: { fontFamily: 'SchibstedGrotesk_600SemiBold', fontSize: 13 },
});
