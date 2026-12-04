/** Carries out the actions the assistant decided on, using the app's own features. */
import { useRef } from 'react';

import { fetchWardrobe, useAskZora, useCreateShare, useDeletePlannedDay, useDeleteWardrobeItem, useOutfitFeedback, usePhotoBackground, useUpdateProfile, useWearItem, useFitFeedback, useLaundryDone, useSavePlannedDay, useUpdateWardrobeItem, useWearLook } from '@/api/hooks';
import { api } from '@/api/client';
import type { ApiCalendar, ApiOutfit, ApiUser, ApiWardrobeItem, RecLook, SharedLook, VoiceAction } from '@/api/types';
import { API_BASE_URL } from '@/config/api';
import { fetchAmbient } from '@/lib/ambient';
import { fromISODate, localISODate } from '@/lib/dates';
import { currentEndpoint, remindersSupported, subscribe, timezone, unsubscribe } from '@/lib/reminders';
import { shareLink } from '@/lib/shareLink';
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
  /** Pieces just talked about: what "it" means next. */
  items?: string[];
  repeat?: boolean;
}

export interface Host {
  navigate: (name: string, params?: object) => void;
  openLink: (url: string) => void;
  pickPhoto: (source: 'camera' | 'gallery') => void;
  goBack: () => void;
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
  const profile = useUpdateProfile();
  const dropPlan = useDeletePlannedDay();
  const woreIt = useWearItem();
  const share = useCreateShare();
  const background = usePhotoBackground();
  const like = useOutfitFeedback();
  /** The looks last suggested, and which one we're on. */
  const suggested = useRef<{ looks: RecLook[]; at: number; question: string }>({ looks: [], at: 0, question: '' });
  const day = (iso: string) => fromISODate(iso).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  const todayOutfit = () => api.get<ApiOutfit | null>(`/api/outfits/today?date=${localISODate()}`);
  const currentLook = () => suggested.current.looks[suggested.current.at];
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
    const outcome = await perform(action);
    return { items: action.itemIds?.length ? action.itemIds : undefined, ...outcome };
  };

  const perform = async (action: VoiceAction): Promise<Outcome> => {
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
        suggested.current = { looks: answer.looks, at: 0, question };
        return { say: first ? `${answer.reply} My first pick is ${first.headline}. You can say try it on, wear it, or another one.` : answer.reply, items: first?.itemIds };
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
        return { items: itemIds, ...(await putOn(itemIds)) };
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
      case 'next_look': {
        const state = suggested.current;
        if (!state.looks.length) return run({ type: 'suggest', text: state.question || 'What should I wear today?' });
        if (state.at + 1 >= state.looks.length) {
          state.at = 0;
          return { say: `That was the last one. Back to ${state.looks[0].headline}.`, items: state.looks[0].itemIds };
        }
        state.at += 1;
        const look = state.looks[state.at];
        return { say: `How about ${look.headline}: ${look.items.map((i) => i.name).join(' with ')}.`, items: look.itemIds };
      }
      case 'wear_suggested': {
        const look = currentLook();
        if (!look) return run({ type: 'wear_today' });
        await wear.mutateAsync(look);
        return { say: `Saved ${look.headline} as today's look.`, items: look.itemIds };
      }
      case 'try_suggested': {
        const look = currentLook();
        if (!look) return { say: 'Ask me for an outfit first, then I can put it on.' };
        return { items: look.itemIds, ...(await putOn(look.itemIds)) };
      }
      case 'try_today': {
        const outfit = await todayOutfit();
        if (!outfit) return { say: "You haven't saved a look for today. Ask me to pick one." };
        const ids = outfit.itemDetails.map((i) => i.id);
        return { items: ids, ...(await putOn(ids)) };
      }
      case 'like_today': {
        const outfit = await todayOutfit();
        if (target === 'dislike' && currentLook()) return run({ type: 'next_look' });
        if (!outfit) {
          if (target === 'like' && currentLook()) return run({ type: 'wear_suggested' });
          return { say: "There's no saved look for today yet." };
        }
        await like.mutateAsync({ outfitId: outfit.id, liked: target === 'like' });
        return { say: target === 'like' ? "Glad you like it. I'll remember." : "Noted. I'll steer away from looks like that." };
      }
      case 'tell': {
        if (target === 'time') return { say: `It's ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` };
        if (target === 'date') return { say: `Today is ${day(localISODate())}.` };
        if (target === 'weather') {
          const a = await fetchAmbient(API_BASE_URL);
          return { say: `${a.temperature} degrees and ${a.label.toLowerCase()}${a.city ? ` in ${a.city}` : ''}. High of ${a.high}, low of ${a.low}.` };
        }
        if (target === 'today') {
          const o = await todayOutfit();
          return o ? { say: `Today's look is ${o.headline}: ${o.itemDetails.map((i) => i.name).join(', ')}.`, items: o.itemDetails.map((i) => i.id) } : { say: 'Nothing saved for today. Say, pick an outfit for today.' };
        }
        if (target === 'plans') {
          const today = localISODate();
          const next = (await api.get<ApiCalendar>('/api/calendar')).days.filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
          return { say: next.length ? next.map((d) => `${day(d.date)}: ${d.label}`).join('. ') + '.' : 'Nothing planned.' };
        }
        if (target === 'replies') {
          const shares = await api.get<SharedLook[]>('/api/shares');
          const opinions = shares.flatMap((s) => s.opinions);
          host.navigate('Friends');
          const words = { love: 'loves it', maybe: 'is not sure', no: "says not this one" };
          return { say: opinions.length ? opinions.slice(0, 4).map((o) => `${o.name} ${words[o.verdict]}${o.comment ? `: ${o.comment}` : ''}`).join('. ') + '.' : 'No answers from friends yet.' };
        }
        const wardrobe = await fetchWardrobe();
        if (!wardrobe.length) return { say: 'Your closet is empty so far.' };
        if (target === 'laundry') {
          const washing = wardrobe.filter((i) => i.status === 'laundry');
          return { say: washing.length ? `In the laundry: ${list(washing)}.` : 'Nothing is in the laundry.', items: washing.map((i) => i.id) };
        }
        if (target === 'most_worn') {
          const top = [...wardrobe].sort((a, b) => b.timesWorn - a.timesWorn)[0];
          return { say: top.timesWorn ? `${top.name}, worn ${top.timesWorn} times.` : "You haven't logged any wears yet.", items: [top.id] };
        }
        if (target === 'never_worn') {
          const never = wardrobe.filter((i) => !i.timesWorn);
          return { say: never.length ? `${never.length} never worn, including ${never.slice(0, 3).map((i) => i.name).join(', ')}.` : "You've worn everything at least once.", items: never.slice(0, 1).map((i) => i.id) };
        }
        return { say: `You have ${wardrobe.length} pieces in your closet.` };
      }
      case 'edit_item': {
        const [item] = await named(itemIds);
        if (!item) return { say: "I couldn't find that piece in your closet." };
        const value = text.trim();
        const title = value.replace(/\b\w/g, (c) => c.toUpperCase());
        if (target === 'category') {
          const category = ['Tops', 'Bottoms', 'Dresses', 'Outerwear', 'Shoes', 'Accessories'].find((c) => c.toLowerCase().startsWith(value.toLowerCase().replace(/s$/, '')));
          if (!category) return { say: 'Categories are tops, bottoms, dresses, outerwear, shoes and accessories.' };
          await update.mutateAsync({ id: item.id, category });
        } else await update.mutateAsync({ id: item.id, ...(target === 'name' ? { name: title } : target === 'brand' ? { brand: title } : { colorName: title }) });
        return { say: `Updated the ${target} of ${item.name} to ${value}.`, items: [item.id] };
      }
      case 'set_profile': {
        const numeric = ['heightCm', 'weightKg', 'chestCm', 'waistCm'].includes(target);
        const number = Math.round(parseFloat(text));
        if (numeric && !Number.isFinite(number)) return { say: 'Tell me that as a number.', expectReply: true };
        if (target === 'fitPreference' && !['slim', 'regular', 'relaxed', 'oversized'].includes(text)) return { say: 'Say slim, regular, relaxed or oversized.' };
        await profile.mutateAsync({ [target]: numeric ? number : text } as Partial<ApiUser>);
        const label = target.replace(/Cm$|Kg$/, '').replace(/([A-Z])/g, ' $1').toLowerCase();
        return { say: `Saved your ${label}: ${numeric ? number : text}.` };
      }
      case 'delete_plan':
        return {
          confirm: {
            question: `Remove the plan for ${day(date)}? Say yes to confirm.`,
            run: async () => {
              await dropPlan.mutateAsync(date);
              return 'Plan removed.';
            },
          },
        };
      case 'mark_worn': {
        const items = await named(itemIds);
        if (!items.length) return { say: "I couldn't find that piece in your closet." };
        for (const item of items) await woreIt.mutateAsync(item.id);
        return { say: `Logged ${list(items)} as worn today.`, items: itemIds };
      }
      case 'reminder': {
        if (!remindersSupported) return { say: "This device can't receive reminders." };
        if (target === 'off') {
          const endpoint = await currentEndpoint();
          if (endpoint) await api.delete('/api/reminders', { endpoint });
          await unsubscribe();
          return { say: 'Morning reminders are off.' };
        }
        const turnOn = async () => {
          const { publicKey } = await api.get<{ publicKey: string }>('/api/reminders/key');
          await api.put('/api/reminders', { subscription: await subscribe(publicKey), time: text || '07:30', timezone: timezone() });
          return `I'll remind you at ${text || '07:30'} every day.`;
        };
        try {
          return { say: await turnOn() };
        } catch (err) {
          // Asking for notification permission needs a tap in some browsers.
          return { say: err instanceof Error ? err.message : 'Tap to allow notifications.', button: { label: 'Allow notifications', press: () => void turnOn().catch(() => host.navigate('Main', { screen: 'profile' })) } };
        }
      }
      case 'share_look': {
        const items = await named(itemIds);
        if (!items.length) return { say: "I couldn't find that piece in your closet." };
        const made = await share.mutateAsync({ itemIds, question: 'What do you think of this look?' });
        host.navigate('Friends');
        return { say: 'Your link is ready. Tap to send it.', items: itemIds, button: { label: 'Send to friends', press: () => void shareLink(`${API_BASE_URL}${made.path}`, 'What do you think of this look?') } };
      }
      case 'photo_background': {
        const [item] = await named(itemIds);
        if (!item) return { say: "I couldn't find that piece in your closet." };
        const clean = target === 'clean';
        if (clean === Boolean(item.cleaned)) return { say: clean ? 'That background is already removed.' : "That's already the original photo.", items: [item.id] };
        await background.mutateAsync({ id: item.id, clean });
        host.navigate('ClothingCategory', { itemId: item.id });
        return { say: clean ? 'Background removed.' : 'Back to the original photo.', items: [item.id] };
      }
      case 'mirror_prompt':
        if (!mirrorReady()) return notConnected;
        await mirrorRef.current.send({ action: 'tryon.prompt', prompt: text });
        host.navigate('ScreenRemote');
        return { say: `Trying ${text} on the mirror.` };
      case 'go_back':
        host.goBack();
        return {};
      case 'hands_free':
        return target === 'on' ? { say: 'Hands-free is not available. Tap the mic to talk.' } : {};
      case 'repeat':
        return { repeat: true };
      case 'stop_listening':
        return { stop: true };
      default:
        return { say: "I can't do that yet." };
    }
  };

  return run;
}
