/** Carries out the actions the assistant decided on, using the app's own features. */
import { useRef } from 'react';

import { fetchWardrobe, useAskZora, useDeleteWardrobeItem, useFitFeedback, useLaundryDone, useSavePlannedDay, useUpdateWardrobeItem, useWearLook } from '@/api/hooks';
import type { ApiWardrobeItem, VoiceAction } from '@/api/types';
import { useAuth } from '@/context/AuthContext';
import { useMirror } from '@/context/MirrorContext';
import { useTheme } from '@/context/ThemeContext';
import { checkFit, withFitWarnings } from '@/lib/fit/api';
import { garmentFromItem } from '@/mirror/garment';
import type { SnapshotReply } from '@/mirror/protocol';

export interface Outcome {
  /** Replaces the assistant's planned reply (what actually happened). */
  say?: string;
  /** Needs a yes before it happens. */
  confirm?: { question: string; run: () => Promise<string> };
  /** Needs a tap (browsers only open the camera or gallery from one). */
  button?: { label: string; press: () => void };
  image?: string;
  /** The assistant should expect a follow-up without the wake word. */
  expectReply?: boolean;
  stop?: boolean;
}

export interface Host {
  navigate: (name: string, params?: object) => void;
  openLink: (url: string) => void;
  pickPhoto: (source: 'camera' | 'gallery') => void;
}

const SCREEN_ROUTES: Record<string, [string, object?]> = {
  home: ['Main', { screen: 'mirror' }],
  closet: ['Main', { screen: 'wardrobe' }],
  ask: ['Main', { screen: 'ask' }],
  mirror: ['Main', { screen: 'lens' }],
  me: ['Main', { screen: 'profile' }],
  plan: ['Plan'],
  picks: ['Recommend'],
  friends: ['Friends'],
  foryou: ['ForYou'],
  connect: ['ScreenRemote'],
  details: ['ProfileSetup'],
  interview: ['Interview'],
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useVoiceActions(host: Host) {
  const mirror = useMirror();
  const mirrorRef = useRef(mirror);
  mirrorRef.current = mirror;
  const ask = useAskZora();
  const wear = useWearLook();
  const plan = useSavePlannedDay();
  const remove = useDeleteWardrobeItem();
  const update = useUpdateWardrobeItem();
  const laundry = useLaundryDone();
  const feedback = useFitFeedback();
  const { setTheme } = useTheme();
  const auth = useAuth();
  /** Clothes asked for before the mirror was connected. */
  const waiting = useRef<string[]>([]);

  const mirrorReady = () => mirrorRef.current.status === 'connected' && mirrorRef.current.screenOnline;
  const named = async (ids: string[]) => {
    const wardrobe = await fetchWardrobe();
    return ids.map((id) => wardrobe.find((i) => i.id === id)).filter(Boolean) as ApiWardrobeItem[];
  };
  const list = (items: ApiWardrobeItem[]) => items.map((i) => i.name).join(' and ');
  const notConnected: Outcome = { say: "Your mirror isn't connected. Say connect the mirror, followed by the code on it.", expectReply: true };

  const putOn = async (ids: string[]): Promise<Outcome> => {
    const items = await named(ids);
    if (!items.length) return { say: "I couldn't find that piece in your closet." };
    if (!mirrorReady()) {
      waiting.current = ids;
      host.navigate('ScreenRemote');
      const first = items[0];
      return {
        say: `Your mirror isn't connected. Tell me the six digit code on it and I'll put on ${list(items)}.`,
        expectReply: true,
        button: first.image
          ? { label: 'Try on a photo instead', press: () => host.navigate('Main', { screen: 'lens', params: { garment: { uri: first.image, name: 'garment.jpg', type: 'image/jpeg' } } }) }
          : undefined,
      };
    }
    waiting.current = [];
    const { garments, warnings, unsized } = await withFitWarnings(items.map(garmentFromItem));
    await mirrorRef.current.send(garments.length === 1 ? { action: 'tryon.garment', garment: garments[0] } : { action: 'tryon.outfit', garments });
    host.navigate('ScreenRemote');
    const advice = warnings.length
      ? ` Heads up. ${warnings.join(' ')}`
      : unsized.length
        ? ` I don't know the size of ${unsized.join(' and ')}, so I couldn't check the fit.`
        : '';
    return { say: `${list(items)} ${items.length > 1 ? 'are' : 'is'} going on the mirror.${advice}` };
  };

  const run = async (action: VoiceAction): Promise<Outcome> => {
    const { type, target = '', text = '', itemIds = [], date = '' } = action;
    switch (type) {
      case 'navigate': {
        const route = SCREEN_ROUTES[target];
        if (route) host.navigate(route[0], route[1]);
        return {};
      }
      case 'closet_show':
        host.navigate('Main', { screen: 'wardrobe', params: { filter: target || 'all', search: text, at: Date.now() } });
        return {};
      case 'suggest': {
        const question = text || 'What should I wear today?';
        const answer = await ask.mutateAsync({ message: question });
        host.navigate('Main', { screen: 'ask', params: { voice: { question, answer }, at: Date.now() } });
        const first = answer.looks[0];
        return { say: first ? `${answer.reply} My first pick is ${first.headline}.` : answer.reply };
      }
      case 'wear_today': {
        const answer = await ask.mutateAsync({ message: text || 'an outfit for today' });
        const look = answer.looks[0];
        if (!look) return { say: 'Add a few more pieces to your closet and I can put a look together.' };
        await wear.mutateAsync(look);
        host.navigate('Main', { screen: 'mirror' });
        return { say: `Saved ${look.headline} as today's look.` };
      }
      case 'try_on':
        return putOn(itemIds);
      case 'check_fit': {
        const results = await checkFit(itemIds);
        const first = results[0];
        if (first && (first.status === 'need_size' || first.status === 'unreadable')) {
          host.navigate('ClothingCategory', { itemId: first.itemId });
          return { say: `I need the size of ${first.name}. Say, ${first.name} is size, and then the size.`, expectReply: true };
        }
        return { say: results.map((r) => `${r.name}: ${r.title}. ${r.message}`).join(' ') || "I couldn't check that." };
      }
      case 'set_status': {
        const items = await named(itemIds);
        if (!items.length) return { say: "I couldn't find that piece in your closet." };
        for (const item of items) await update.mutateAsync({ id: item.id, status: target as 'laundry' | 'available' | 'away' });
        return {};
      }
      case 'laundry_done': {
        const { returned } = await laundry.mutateAsync();
        return { say: returned ? `${returned} ${returned === 1 ? 'piece is' : 'pieces are'} back from the laundry.` : 'Nothing was in the laundry.' };
      }
      case 'fit_feedback': {
        const [item] = await named(itemIds);
        if (!item) return { say: "I couldn't find that piece in your closet." };
        const { learned } = await feedback.mutateAsync({ itemId: item.id, feel: target as 'good' | 'tight' | 'loose' });
        return { say: `Noted, ${item.name} ${target === 'good' ? 'fits you' : `is ${target}`}.${learned ? ` ${learned}` : ''}` };
      }
      case 'set_size': {
        const [item] = await named(itemIds);
        if (!item) return { say: "I couldn't find that piece in your closet." };
        await update.mutateAsync({ id: item.id, sizeLabel: text.slice(0, 24) });
        const [fit] = await checkFit([item.id]);
        return { say: `Saved size ${text} for ${item.name}. ${fit ? `${fit.title}. ${fit.message}` : ''}` };
      }
      case 'mirror_connect': {
        if (!text) {
          host.navigate('ScreenRemote');
          return { say: mirrorReady() ? 'Your mirror is already connected.' : 'Tell me the six digit code on the mirror.', expectReply: !mirrorReady() };
        }
        host.navigate('ScreenRemote');
        await mirrorRef.current.pair(text);
        for (let i = 0; i < 30 && !mirrorReady(); i++) await sleep(200);
        if (!mirrorReady()) return { say: "Paired, but the mirror isn't online yet." };
        if (waiting.current.length) {
          const next = await putOn(waiting.current);
          return { say: `Connected. ${next.say ?? ''}` };
        }
        return { say: 'Your mirror is connected.' };
      }
      case 'mirror_view':
        if (!mirrorReady()) return notConnected;
        await mirrorRef.current.send({ action: 'view', view: target === 'off' ? 'idle' : 'mirror' });
        return {};
      case 'mirror_clear':
        if (!mirrorReady()) return notConnected;
        await mirrorRef.current.send({ action: 'tryon.clear' });
        return {};
      case 'compare': {
        if (!mirrorReady()) return notConnected;
        await mirrorRef.current.send(target === 'keep' ? { action: 'compare.keep' } : target === 'hide' ? { action: 'compare.hide' } : { action: 'compare.show' });
        return {};
      }
      case 'mirror_snapshot': {
        if (!mirrorReady()) return notConnected;
        const shot = await mirrorRef.current.send<SnapshotReply>({ action: 'snapshot' });
        return { say: "Here's your snapshot.", image: shot.image };
      }
      case 'mirror_disconnect':
        if (mirrorRef.current.status === 'unpaired') return { say: "No mirror is paired." };
        return { confirm: { question: 'Unpair the mirror? Say yes to confirm.', run: async () => (mirrorRef.current.unpair(), 'Mirror unpaired.') } };
      case 'add_clothes':
        if (target === 'link') {
          host.openLink(text);
          return {};
        }
        host.navigate('Main', { screen: 'wardrobe' });
        return {
          say: 'Tap the button to add your photo.',
          button: { label: target === 'gallery' ? 'Choose photos' : 'Open camera', press: () => host.pickPhoto(target === 'gallery' ? 'gallery' : 'camera') },
        };
      case 'plan_day':
        await plan.mutateAsync({ date, label: text.slice(0, 60), colors: [] });
        host.navigate('Plan');
        return {};
      case 'delete_item': {
        const items = await named(itemIds);
        if (!items.length) return { say: "I couldn't find that piece in your closet." };
        return {
          confirm: {
            question: `Remove ${list(items)} from your closet? This can't be undone. Say yes to confirm.`,
            run: async () => {
              for (const item of items) await remove.mutateAsync(item.id);
              return `Removed ${list(items)}.`;
            },
          },
        };
      }
      case 'theme':
        setTheme(target === 'dark' ? 'dark' : 'light');
        return {};
      case 'sign_out':
        if (!auth.session) return { say: "You're not signed in." };
        return {
          confirm: {
            question: 'Sign out of ZORA? Say yes to confirm.',
            run: async () => {
              await auth.signOut();
              host.navigate('Door');
              return 'Signed out.';
            },
          },
        };
      case 'stop_listening':
        return { stop: true };
      default:
        return { say: "I can't do that yet." };
    }
  };

  return run;
}
