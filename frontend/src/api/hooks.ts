import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from './client';
import { outfitWithPhotos, withPhoto } from './photos';
import { uploadGarmentPhotos, uploadSizeChart } from '@/services/wardrobeUpload';
import { API_BASE_URL } from '@/config/api';
import { fetchAmbient, fetchDailyWeather, type Ambient } from '@/lib/ambient';
import { deviceCoords } from '@/lib/location';
import { localISODate } from '@/lib/dates';
import { checkFit } from '@/lib/fit/api';
import { announceAdded } from '@/lib/added';
import type { PickedImage } from '@/utils/pickImage';
import type {
  ApiCalendar,
  ApiCategoryCount,
  ApiCommunityPost,
  ApiOutfit,
  ApiPlannedDay,
  ApiTrend,
  ApiUser,
  ApiWardrobeItem,
  AskAnswer,
  RecFeed,
  RecLook,
  Recommendation,
  StylistAnswers,
  StylistQuestionsResponse,
  LinkImages,
  Fit,
  SharedLook
} from './types';

/**
 * Data hooks over the ZORA backend. Everything shown in the app comes from
 * here: there are no bundled stand-ins. While loading, lists are empty and
 * single records undefined; screens show their own loading/empty states, and
 * `isError` + `refetch` let them offer a retry.
 */

export const queryKeys = {
  user: ['user'] as const,
  wardrobe: (filter?: string) => ['wardrobe', filter ?? 'all'] as const,
  categories: ['wardrobe', 'categories'] as const,
  outfitToday: ['outfits', 'today'] as const,
  outfits: ['outfits', 'all'] as const,
  calendar: ['calendar'] as const,
  trends: ['trends'] as const,
  posts: ['community', 'posts'] as const,
  vibes: ['vibes'] as const,
  stylistQuestions: ['stylist', 'questions'] as const,
  ambient: ['ambient'] as const,
};

const baseOptions = {
  retry: 2,
  staleTime: 30_000,
  refetchOnWindowFocus: false,
} as const;

const EMPTY: never[] = [];

export function useUser() {
  return useQuery({
    ...baseOptions,
    queryKey: queryKeys.user,
    queryFn: () => api.get<ApiUser>('/api/user/me'),
  });
}

/** Profile setup and edits: name, style words, palette, favourite brand. */
export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Omit<ApiUser, 'id' | 'handle' | 'email' | 'profileCompleted'>> & { profileCompleted?: boolean }) =>
      api.patch<ApiUser>('/api/user/me', patch),
    onSuccess: (user) => {
      client.setQueryData(queryKeys.user, user);
      client.invalidateQueries({ queryKey: ['fit'] });
    },
  });
}

export function useWardrobe(filters?: { category?: string; occasion?: string }) {
  const search = new URLSearchParams();
  if (filters?.category) search.set('category', filters.category);
  if (filters?.occasion) search.set('occasion', filters.occasion);
  const suffix = search.toString() ? `?${search}` : '';

  const query = useQuery({
    ...baseOptions,
    queryKey: queryKeys.wardrobe(suffix),
    queryFn: async () => (await api.get<ApiWardrobeItem[]>(`/api/wardrobe${suffix}`)).map(withPhoto),
  });
  return { ...query, data: query.data ?? (EMPTY as ApiWardrobeItem[]) };
}

/** One garment, from the wardrobe list when it is loaded (so it is instant), else fetched. */
export function useWardrobeItem(id: string | undefined) {
  const client = useQueryClient();
  return useQuery({
    ...baseOptions,
    enabled: Boolean(id),
    queryKey: ['wardrobe', 'item', id],
    queryFn: async () => withPhoto(await api.get<ApiWardrobeItem>(`/api/wardrobe/${id}`)),
    initialData: () =>
      client.getQueryData<ApiWardrobeItem[]>(queryKeys.wardrobe(''))?.find((i) => i.id === id),
  });
}

export function useWardrobeCategories() {
  const query = useQuery({
    ...baseOptions,
    queryKey: queryKeys.categories,
    queryFn: () => api.get<ApiCategoryCount[]>('/api/wardrobe/categories'),
  });
  return { ...query, data: query.data ?? (EMPTY as ApiCategoryCount[]) };
}

/** Today's look (the device's local date), or null when there isn't one yet. */
export function useOutfitToday() {
  const date = localISODate();
  return useQuery({
    ...baseOptions,
    queryKey: [...queryKeys.outfitToday, date],
    queryFn: async () => {
      const o = await api.get<ApiOutfit | null>(`/api/outfits/today?date=${date}`);
      return o ? outfitWithPhotos(o) : null;
    },
  });
}

/** Saved outfits, newest first. */
export function useOutfits() {
  const query = useQuery({
    ...baseOptions,
    queryKey: queryKeys.outfits,
    queryFn: async () => (await api.get<ApiOutfit[]>('/api/outfits')).map(outfitWithPhotos),
  });
  return { ...query, data: query.data ?? (EMPTY as ApiOutfit[]) };
}

export function useCalendar() {
  const query = useQuery({
    ...baseOptions,
    queryKey: queryKeys.calendar,
    queryFn: () => api.get<ApiCalendar>('/api/calendar'),
  });
  return { ...query, data: query.data ?? { days: [], planned: {} } };
}

export function useTrends() {
  const query = useQuery({ ...baseOptions, queryKey: queryKeys.trends, queryFn: () => api.get<ApiTrend[]>('/api/trends') });
  return { ...query, data: query.data ?? (EMPTY as ApiTrend[]) };
}

export function useCommunityPosts() {
  const query = useQuery({
    ...baseOptions,
    queryKey: queryKeys.posts,
    queryFn: () => api.get<ApiCommunityPost[]>('/api/community/posts'),
  });
  return { ...query, data: query.data ?? (EMPTY as ApiCommunityPost[]) };
}

export function useVibes() {
  const query = useQuery({ ...baseOptions, queryKey: queryKeys.vibes, queryFn: () => api.get<string[]>('/api/vibes') });
  return { ...query, data: query.data ?? (EMPTY as string[]) };
}

/** Weather and air quality where the phone is (server first, then directly). */
/** The device's position; null when it isn't shared. */
function useDeviceCoords() {
  return useQuery({ queryKey: ['location'], queryFn: deviceCoords, staleTime: 10 * 60_000, retry: false });
}

/**
 * Weather where the device is. It starts from the network address straight away
 * (the permission prompt may sit unanswered) and switches to the device's own
 * position once that is shared.
 */
export function useAmbient() {
  const { data: coords } = useDeviceCoords();
  return useQuery<Ambient>({
    queryKey: [...queryKeys.ambient, coords?.lat ?? null, coords?.lon ?? null],
    queryFn: () => fetchAmbient(API_BASE_URL, coords ?? {}),
    placeholderData: (previous) => previous,
    staleTime: 10 * 60_000,
    refetchInterval: 15 * 60_000,
    retry: 1,
  });
}

/** Weather for individual days, for the planner. */
export function useDailyWeather() {
  const { data: coords } = useDeviceCoords();
  return useQuery({
    queryKey: ['weather', 'daily', coords?.lat ?? null, coords?.lon ?? null],
    queryFn: () => fetchDailyWeather(coords ?? null),
    staleTime: 30 * 60_000,
    retry: 1,
  });
}

/* ── Mutations ─────────────────────────────────────────────────────────── */

const invalidateWardrobe = (client: ReturnType<typeof useQueryClient>) => {
  client.invalidateQueries({ queryKey: ['wardrobe'] });
  client.invalidateQueries({ queryKey: ['outfits'] });
};

type NewItem = Omit<ApiWardrobeItem, 'id' | 'timesWorn' | 'lastWorn' | 'dustOff'> &
  Partial<Pick<ApiWardrobeItem, 'timesWorn' | 'lastWorn' | 'dustOff'>>;

export function useAddWardrobeItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (item: NewItem) => api.post<ApiWardrobeItem>('/api/wardrobe', item),
    onSuccess: () => invalidateWardrobe(client),
  });
}

export function useUpdateWardrobeItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: Partial<Omit<ApiWardrobeItem, 'image'>> & { id: string }) =>
      withPhoto(await api.patch<ApiWardrobeItem>(`/api/wardrobe/${id}`, patch)),
    onSuccess: (item) => {
      client.setQueryData(['wardrobe', 'item', item.id], item);
      invalidateWardrobe(client);
      client.invalidateQueries({ queryKey: ['fit'] });
    },
  });
}

export function useLaundryDone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ returned: number }>('/api/wardrobe/laundry/done'),
    onSuccess: () => invalidateWardrobe(client),
  });
}

/** Switches a piece between its cleaned and original photo. */
export function usePhotoBackground() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, clean }: { id: string; clean: boolean }) =>
      withPhoto(await api.slowPost<ApiWardrobeItem>(`/api/wardrobe/${id}/background`, { clean })),
    onSuccess: (item) => {
      client.setQueryData(['wardrobe', 'item', item.id], item);
      invalidateWardrobe(client);
    },
  });
}

export function useDeleteWardrobeItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/wardrobe/${id}`),
    onSuccess: () => invalidateWardrobe(client),
  });
}

export function useWearItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => withPhoto(await api.post<ApiWardrobeItem>(`/api/wardrobe/${id}/wear`)),
    onSuccess: (item) => {
      client.setQueryData(['wardrobe', 'item', item.id], item);
      invalidateWardrobe(client);
    },
  });
}

export function useSavePlannedDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (day: { date: string; label: string; colors: string[]; outfitId?: string | null }) =>
      api.put<ApiPlannedDay>('/api/calendar', day),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.calendar }),
  });
}

export function useDeletePlannedDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (date: string) => api.delete<void>(`/api/calendar/${date}`),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.calendar }),
  });
}

/** Saves (or replaces) the look for a day, built from wardrobe pieces. */
export function useSaveOutfit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (o: { date: string; headline: string; subhead?: string | null; itemIds: string[] }) =>
      outfitWithPhotos(await api.post<ApiOutfit>('/api/outfits', o)),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['outfits'] });
      client.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

export function useDeleteOutfit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/outfits/${id}`),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['outfits'] });
      client.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

// ── Stylist ─────────────────────────────────────────────────────────────────

export function useStylistQuestions() {
  return useQuery({
    queryKey: queryKeys.stylistQuestions,
    queryFn: () => api.get<StylistQuestionsResponse>('/api/recommend/questions'),
    staleTime: 1000 * 60 * 30,
  });
}

/**
 * Ranked looks from the wardrobe plus shopping ideas, for a day and occasion.
 * Read-only server-side; cached per day/occasion so revisiting Today does not
 * re-run the recommender (and Claude) every time.
 */
export function useRecommendFeed(args: { occasion?: string | null; weather?: { tempC?: number; summary?: string } | null; enabled?: boolean }) {
  const date = localISODate();
  const temp = args.weather?.tempC != null ? Math.round(args.weather.tempC) : null;
  return useQuery({
    queryKey: ['recommend', 'feed', date, args.occasion ?? 'auto', temp] as const,
    enabled: args.enabled ?? true,
    staleTime: 1000 * 60 * 20,
    retry: 1,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const r = await api.post<RecFeed>('/api/recommend/feed', {
        date,
        occasion: args.occasion ?? undefined,
        weather: args.weather ?? undefined,
      });
      return {
        ...r,
        looks: r.looks.map((l) => ({ ...l, items: l.items.map(withPhoto) })),
        shopping: r.shopping.map((s) => ({ ...s, pairsWithItems: s.pairsWithItems.map(withPhoto) })),
      } as RecFeed;
    },
  });
}

export type AskTurn = { role: 'user' | 'zora'; text: string; itemIds?: string[] };

/** Sends a free-text question to the stylist; answers with looks and shopping. */
export function useAskZora() {
  return useMutation({
    mutationFn: async (args: { message: string; weather?: { tempC?: number; summary?: string } | null; history?: AskTurn[] }) => {
      const now = new Date();
      const r = await api.post<AskAnswer>('/api/recommend/ask', {
        message: args.message,
        date: localISODate(),
        time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        weather: args.weather ?? undefined,
        history: args.history?.slice(-8).map((t) => ({ ...t, text: t.text.slice(0, 600) })),
      });
      return {
        ...r,
        looks: r.looks.map((l) => ({ ...l, items: l.items.map(withPhoto) })),
        shopping: r.shopping.map((s) => ({ ...s, pairsWithItems: s.pairsWithItems.map(withPhoto) })),
      } as AskAnswer;
    },
  });
}

/** Saves a recommended look as today's outfit. */
export function useWearLook() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (look: RecLook & { occasion?: string }) =>
      api.post<ApiOutfit>('/api/recommend/wear', {
        date: localISODate(),
        itemIds: look.itemIds,
        headline: look.headline,
        subhead: look.subhead,
        occasion: look.occasion,
        reasons: [...look.reasons, look.stylingNote].filter(Boolean).slice(0, 6),
      }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['outfits'] });
      client.invalidateQueries({ queryKey: queryKeys.calendar });
      // Choosing it for today marks the pieces worn.
      client.invalidateQueries({ queryKey: ['wardrobe'] });
    },
  });
}

/**
 * A like or pass on pieces that are not the day's outfit: "Not for me" on a
 * suggestion, or keeping / dropping a look after trying it on. Shapes the
 * next suggestions, not the ones on screen.
 */
export function useReactToLook() {
  return useMutation({
    mutationFn: (body: { itemIds: string[]; liked: boolean; source: 'feed' | 'ask' | 'tryon' }) =>
      api.post<{ id: string; liked: boolean }>('/api/recommend/react', body),
  });
}

/** Runs the interview answers through the stylist; saved server-side as today's look. */
export function useRecommendOutfit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (answers: StylistAnswers) => {
      const r = await api.post<Recommendation>('/api/recommend', { ...answers, date: localISODate() });
      return { ...r, itemDetails: (r.itemDetails ?? []).map(withPhoto) } as Recommendation;
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['outfits'] });
      client.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

/** Uploads garment photos; each becomes a catalogued wardrobe item. */
export function useUploadGarments() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (images: PickedImage[]) => (await uploadGarmentPhotos(images)).map(withPhoto),
    onSuccess: (items) => {
      invalidateWardrobe(client);
      announceAdded(items);
    },
  });
}

/** Fit advice for a saved piece; asked again when its size or the profile changes. */
export function useFit(item: Pick<ApiWardrobeItem, 'id' | 'sizeLabel' | 'brand' | 'name' | 'category' | 'fitFeedback' | 'sizeChart'>) {
  return useQuery({
    ...baseOptions,
    queryKey: ['fit', item.id, item.sizeLabel ?? '', item.brand ?? '', item.name, item.category, item.fitFeedback ?? '', item.sizeChart?.rows.length ?? 0],
    queryFn: async () => (await checkFit([item.id]))[0],
  });
}

/** Adds (pasted text or a screenshot) or removes a piece's size chart. */
export function useSizeChart() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { itemId: string; text?: string; image?: PickedImage; remove?: boolean }) =>
      body.image ? uploadSizeChart(body.itemId, body.image) : api.post<{ chart: ApiWardrobeItem['sizeChart']; fit: Fit }>('/api/fit/chart', body),
    onSuccess: () => {
      invalidateWardrobe(client);
      client.invalidateQueries({ queryKey: ['fit'] });
    },
  });
}

/** "It fit" / "too tight": kept on the piece, and teaches their size in its brand. */
export function useFitFeedback() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { itemId: string; feel: 'good' | 'tight' | 'loose' | null }) =>
      api.post<{ fit: Fit; learned: string | null }>('/api/fit/feedback', body),
    onSuccess: () => {
      invalidateWardrobe(client);
      client.invalidateQueries({ queryKey: queryKeys.user });
      client.invalidateQueries({ queryKey: ['fit'] });
    },
  });
}

export function useSaveBrandSize() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { brand: string; area: 'top' | 'bottom' | 'shoes'; size: string | null }) => api.post('/api/fit/brand', body),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: queryKeys.user });
      client.invalidateQueries({ queryKey: ['fit'] });
    },
  });
}

export function useShares() {
  return useQuery({
    ...baseOptions,
    queryKey: ['shares'],
    queryFn: async () => (await api.get<SharedLook[]>('/api/shares')).map((s) => ({ ...s, items: s.items.map(withPhoto) })),
    // Answers arrive from other people: look again while the screen is open.
    refetchInterval: 30_000,
  });
}

export function useCreateShare() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { itemIds: string[]; question: string }) => api.post<{ id: string; path: string }>('/api/shares', body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['shares'] }),
  });
}

export function useDeleteShare() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/shares/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ['shares'] }),
  });
}

export function useVoiceStatus() {
  return useQuery({ ...baseOptions, queryKey: ['voice', 'status'], queryFn: () => api.get<{ speech: boolean; brain: 'claude' | 'rules' }>('/api/voice/status') });
}

/** The wardrobe, fetched only when needed (no query is mounted before sign-in). */
export const fetchWardrobe = async () => (await api.get<ApiWardrobeItem[]>('/api/wardrobe')).map(withPhoto);

/** The clothing photos found behind any link. Saves nothing. */
export function useFindLinkImages() {
  return useMutation({
    mutationFn: (url: string) => api.post<LinkImages>('/api/wardrobe/import-link/preview', { url }),
  });
}

/** Adds one picked photo from a link to the wardrobe, catalogued like an upload. */
export function useImportLink() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { url: string; imageUrl: string; title?: string | null }) =>
      withPhoto(await api.post<ApiWardrobeItem & { source: string }>('/api/wardrobe/import-link', body)),
    onSuccess: (item) => {
      invalidateWardrobe(client);
      announceAdded([item]);
    },
  });
}

/** Records a yes/no on a suggestion (affects the next one, not the card on screen). */
export function useOutfitFeedback() {
  return useMutation({
    mutationFn: ({ outfitId, liked }: { outfitId: string; liked: boolean }) =>
      api.post<{ id: string; liked: boolean }>(`/api/recommend/${outfitId}/feedback`, { liked }),
  });
}
