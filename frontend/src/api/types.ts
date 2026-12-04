/** Wire types returned by the ZORA backend (backend/src/lib/serializers.ts). */

export interface ApiUser {
  id: string;
  name: string;
  handle: string;
  email?: string | null;
  moodKeywords: string[];
  palette: string[];
  favoritesBrand: string | null;
  lifestyle?: string[];
  shopsFor?: string | null;
  birthDate?: string | null;
  heightCm?: number | null;
  weightKg?: number | null;
  chestCm?: number | null;
  waistCm?: number | null;
  brandSizes?: Record<string, Partial<Record<'top' | 'bottom' | 'shoes', string>>> | null;
  fitPreference?: string | null;
  topSize?: string | null;
  bottomSize?: string | null;
  shoeSize?: string | null;
  occupation?: string | null;
  dressCode?: string | null;
  occasions?: string[];
  relationshipStatus?: string | null;
  city?: string | null;
  temperatureFeel?: string | null;
  skinUndertone?: string | null;
  avoid?: string[];
  /** Profile setup finished (else the app sends them there after sign-in). */
  profileCompleted?: boolean;
}

export interface ApiWardrobeItem {
  id: string;
  name: string;
  category: string;
  color: string;
  colorName: string;
  fabric: string;
  timesWorn: number;
  lastWorn: string | null;
  occasions: string[];
  dustOff: boolean;
  image: string | null;
  /** Filled in by the vision pass on upload; editable on the garment screen. */
  description?: string | null;
  styleTags?: string[];
  pattern?: string | null;
  seasons?: string[];
  formality?: number | null;
  /** The brand's own chart for this piece, in inches. */
  sizeChart?: { basis: 'body' | 'garment'; rows: { size: string; chest?: number; waist?: number }[] } | null;
  /** What they said after wearing it. */
  fitFeedback?: 'good' | 'tight' | 'loose' | null;
  /** Only available pieces are suggested. */
  status?: 'available' | 'laundry' | 'away';
  /** The photo shown has had its background removed; the original is kept. */
  cleaned?: boolean;
  /** The size as written; null when not known. */
  sizeLabel?: string | null;
  brand?: string | null;
}

export interface ApiOutfit {
  id: string;
  headline: string;
  subhead: string | null;
  occasion: string | null;
  reasoning: string[];
  date: string;
  items: string[];
  itemDetails: ApiWardrobeItem[];
}

export interface ApiPlannedDay {
  id: string;
  date: string;
  label: string;
  colors: string[];
  outfitId: string | null;
}

export interface ApiCalendar {
  days: ApiPlannedDay[];
  planned: Record<string, { colors: string[]; label: string }>;
}

export interface ApiTrend {
  id: string;
  name: string;
  tag: string;
  description: string;
}

export interface ApiCommunityPost {
  id: string;
  handle: string;
  lookName: string;
  aesthetic: string;
  hasSimilar: boolean;
  color: string;
}

export interface ApiCategoryCount {
  category: string;
  count: number;
}

// ── Stylist ("what should I wear today?") ────────────────────────────────────

export interface StylistChoice {
  value: string;
  label: string;
  color?: string;
  hint?: string;
}

export interface StylistQuestion {
  id: string;
  prompt: string;
  helper?: string;
  type: 'single' | 'multi' | 'text';
  optional?: boolean;
  choices?: StylistChoice[];
}

export interface StylistQuestionsResponse {
  questions: StylistQuestion[];
  /** False when the server has no Claude key and is scoring deterministically. */
  aiEnabled: boolean;
}

/** Answers keyed by question id, plus the device's weather reading. */
export interface StylistAnswers {
  occasion?: string;
  formality?: string;
  mood?: string[];
  colorTheme?: string;
  repeatPolicy?: string;
  notes?: string;
  weather?: { tempC?: number; summary?: string };
}

export interface Recommendation extends ApiOutfit {
  /** One concrete tip for wearing the look well. */
  stylingNote: string;
  /** False when the server scored this deterministically instead of via Claude. */
  aiGenerated: boolean;
}

// ── Recommender feed (/api/recommend/feed) ──────────────────────────────────

export interface RecFestival {
  name: string;
  date: string;
  daysAway: number;
  ethnic: boolean;
  colors: string[];
  note: string;
}

export interface RecContext {
  date: string;
  weekday: string;
  season: string;
  tempC: number | null;
  weatherSummary: string | null;
  festivals: RecFestival[];
  weddingSeason: boolean;
  plan: string | null;
  occasion: string;
  occasionSource: 'asked' | 'plan' | 'festival' | 'weekday' | 'profile';
  formality: number;
}

export interface RecLook {
  id: string;
  rank: number;
  headline: string;
  subhead: string;
  itemIds: string[];
  items: ApiWardrobeItem[];
  reasons: string[];
  stylingNote: string;
  score: number;
  match: number;
}

export interface RecStoreLink {
  store: 'Myntra' | 'Flipkart' | 'AJIO' | 'Amazon';
  url: string;
}

export interface RecShoppingItem {
  title: string;
  category: string;
  color: string;
  reason: string;
  priceHint: string;
  query: string;
  pairsWith: string[];
  pairsWithItems: ApiWardrobeItem[];
  links: RecStoreLink[];
}

export interface RecFeed {
  context: RecContext;
  looks: RecLook[];
  shopping: RecShoppingItem[];
  taste: { likedLooks: number; passedLooks: number; favouriteColors: string[]; avoidedColors: string[] };
  aiGenerated: boolean;
  wardrobeSize: number;
}

/** POST /api/recommend/ask — a chat answer from the stylist. */
export interface AskAnswer extends RecFeed {
  reply: string;
}

export interface LinkImage {
  url: string;
  title: string | null;
}

/** What POST /api/wardrobe/import-link/preview found behind a link. */
export interface LinkImages {
  pageUrl: string;
  title: string | null;
  /** The size the link itself is about, if it says. */
  size?: string | null;
  brand?: string | null;
  images: LinkImage[];
}

/** One thing the voice assistant wants the app to do. */
export interface VoiceAction {
  type:
    | 'navigate' | 'closet_show' | 'suggest' | 'wear_today' | 'try_on' | 'mirror_connect' | 'mirror_view' | 'mirror_clear'
    | 'check_fit' | 'set_size' | 'set_status' | 'fit_feedback' | 'laundry_done' | 'compare' | 'mirror_snapshot' | 'edit_item' | 'set_profile' | 'tell' | 'delete_plan' | 'next_look' | 'wear_suggested'
    | 'try_suggested' | 'try_today' | 'mark_worn' | 'reminder' | 'share_look' | 'photo_background' | 'mirror_prompt'
    | 'like_today' | 'go_back' | 'hands_free' | 'repeat' | 'mirror_disconnect' | 'add_clothes' | 'plan_day' | 'delete_item' | 'theme' | 'sign_out' | 'stop_listening';
  target?: string;
  text?: string;
  itemIds?: string[];
  date?: string;
}

export interface VoiceCommand {
  reply: string;
  actions: VoiceAction[];
}

export interface VoiceTurn {
  role: 'user' | 'zora';
  text: string;
}

/** Whether a garment should fit; advice only. */
export interface Fit {
  itemId?: string;
  name?: string;
  status: 'fits' | 'warning' | 'not_needed' | 'need_size' | 'need_profile' | 'unreadable';
  verdict?: 'too_small' | 'slightly_small' | 'good' | 'slightly_big' | 'too_big' | 'different_range';
  title: string;
  message: string;
  confidence?: 'high' | 'medium' | 'low';
  area?: 'top' | 'bottom' | 'shoes';
  garmentSize?: string;
  yourSize?: string;
  brand?: string;
}

/** A look shared by link, with friends' answers. */
export interface SharedLook {
  id: string;
  path: string;
  question: string;
  expiresAt: string;
  items: ApiWardrobeItem[];
  opinions: { id: string; name: string; verdict: 'love' | 'maybe' | 'no'; comment: string | null; at: string }[];
}
