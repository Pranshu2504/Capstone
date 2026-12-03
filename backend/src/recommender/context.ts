/**
 * The situation a recommendation is for: the date, the Indian season, the
 * weather, any festival around it, and what the person has planned that day.
 */

export type Season = 'summer' | 'monsoon' | 'autumn' | 'winter' | 'spring';

export interface Festival {
  name: string;
  /** What to steer towards: ethnic wear, the festival's colours, how dressy. */
  ethnic: boolean;
  colors: string[];
  formality: number;
  /** One line the stylist can lean on. */
  note: string;
}

export interface FestivalHit extends Festival {
  date: string; // YYYY-MM-DD
  daysAway: number;
}

export interface RecContext {
  date: string; // YYYY-MM-DD, the day the look is for
  weekday: string;
  season: Season;
  tempC: number | null;
  weatherSummary: string | null;
  /** Festivals today or within the next 10 days, nearest first. */
  festivals: FestivalHit[];
  /** True in the Nov–Feb Indian wedding season. */
  weddingSeason: boolean;
  /** What is on the calendar that day (PlannedDay.label), if anything. */
  plan: string | null;
  /** The occasion the person asked for, or one inferred from plan/festival/profile. */
  occasion: string;
  occasionSource: 'asked' | 'plan' | 'festival' | 'weekday' | 'profile';
  formality: number; // 1–5 target
}

/**
 * Festivals with dates we are sure of. Fixed-date ones repeat every year;
 * lunar ones are listed per year only once verified (Diwali 2026 = 8 Nov,
 * per Drik Panchang). Add each year's lunar dates here — an unverified date
 * is worse than none, because the model is told to treat this list as fact.
 */
const FIXED: (Festival & { md: string })[] = [
  { md: '01-01', name: "New Year's Day", ethnic: false, colors: ['black', 'gold', 'white'], formality: 3, note: 'Celebratory but relaxed.' },
  { md: '01-13', name: 'Lohri', ethnic: true, colors: ['red', 'orange', 'yellow', 'maroon'], formality: 3, note: 'Bonfire evening in Punjab: warm layers, bright Punjabi colours, phulkari.' },
  { md: '01-14', name: 'Makar Sankranti', ethnic: true, colors: ['yellow', 'orange', 'green'], formality: 3, note: 'Harvest festival; kite-flying outdoors, comfortable ethnic wear.' },
  { md: '01-26', name: 'Republic Day', ethnic: false, colors: ['orange', 'white', 'green'], formality: 3, note: 'Tricolour accents work well.' },
  { md: '02-14', name: "Valentine's Day", ethnic: false, colors: ['red', 'pink', 'maroon', 'black'], formality: 3, note: 'Date-night dressing.' },
  { md: '08-15', name: 'Independence Day', ethnic: false, colors: ['orange', 'white', 'green'], formality: 3, note: 'Tricolour accents, white kurta works.' },
  { md: '10-02', name: 'Gandhi Jayanti', ethnic: false, colors: ['white', 'beige'], formality: 2, note: 'Khadi and cotton fit the day.' },
  { md: '12-25', name: 'Christmas', ethnic: false, colors: ['red', 'green', 'white', 'gold'], formality: 3, note: 'Red, green and gold; winter layers.' },
  { md: '12-31', name: "New Year's Eve", ethnic: false, colors: ['black', 'gold', 'white'], formality: 4, note: 'Party dressing: a little shine.' },
];

const DATED: (Festival & { date: string })[] = [
  { date: '2026-11-06', name: 'Dhanteras', ethnic: true, colors: ['gold', 'yellow', 'red'], formality: 3, note: 'Start of Diwali; gold and yellow are auspicious.' },
  { date: '2026-11-08', name: 'Diwali', ethnic: true, colors: ['gold', 'red', 'maroon', 'yellow', 'pink', 'green'], formality: 4, note: 'Festive ethnic wear in rich, warm colours; avoid all-black.' },
];

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function festivalsAround(dateISO: string, windowDays = 10): FestivalHit[] {
  const day = new Date(`${dateISO}T00:00:00Z`);
  const hits: FestivalHit[] = [];
  for (let i = 0; i <= windowDays; i++) {
    const d = new Date(day.getTime() + i * 86_400_000);
    const iso = isoDate(d);
    const md = iso.slice(5);
    for (const f of FIXED) if (f.md === md) hits.push({ ...f, date: iso, daysAway: i });
    for (const f of DATED) if (f.date === iso) hits.push({ ...f, date: iso, daysAway: i });
  }
  return hits;
}

/** India's seasons, which matter more than the four temperate ones. */
export function seasonFor(dateISO: string): Season {
  const m = Number(dateISO.slice(5, 7));
  if (m === 12 || m <= 2) return 'winter';
  if (m === 3) return 'spring';
  if (m <= 6) return 'summer';
  if (m <= 9) return 'monsoon';
  return 'autumn';
}

/** Weather-free fallback when the client sends no temperature. */
const SEASON_TEMP: Record<Season, number> = { winter: 14, spring: 26, summer: 36, monsoon: 30, autumn: 26 };

const OCCASION_FORMALITY: Record<string, number> = {
  office: 3.5, formal: 4.5, events: 4, date: 3.5, casual: 2, travel: 2, workout: 1, indian: 4, campus: 2,
};

/** Map free-text plan labels ("dinner with priya", "interview") onto the occasion vocabulary. */
export function occasionFromText(text: string): string | null {
  const t = text.toLowerCase();
  if (/wedding|shaadi|sangeet|mehendi|haldi|reception|engagement/.test(t)) return 'indian';
  if (/puja|pooja|diwali|festival|temple|gurdwara|eid|navratri|lohri|holi/.test(t)) return 'indian';
  if (/interview|presentation|board|client|conference|formal|gala/.test(t)) return 'formal';
  if (/office|work|meeting|standup|stand-up/.test(t)) return 'office';
  if (/date|dinner|anniversary|drinks/.test(t)) return 'date';
  if (/party|birthday|celebration|event|concert/.test(t)) return 'events';
  if (/gym|run|yoga|workout|sport|match/.test(t)) return 'workout';
  if (/flight|trip|travel|airport|train/.test(t)) return 'travel';
  if (/class|college|campus|lecture|exam/.test(t)) return 'campus';
  return null;
}

export function buildContext(args: {
  date: string;
  askedOccasion?: string | null;
  askedFormality?: number | null;
  tempC?: number | null;
  weatherSummary?: string | null;
  plan?: string | null;
  profileOccasions?: string[];
  dressCode?: string | null;
}): RecContext {
  const season = seasonFor(args.date);
  const day = new Date(`${args.date}T00:00:00Z`);
  const weekday = day.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  const festivals = festivalsAround(args.date);
  const m = Number(args.date.slice(5, 7));
  const weddingSeason = m >= 11 || m <= 2;

  let occasion = args.askedOccasion ?? null;
  let occasionSource: RecContext['occasionSource'] = 'asked';
  if (!occasion && args.plan) {
    occasion = occasionFromText(args.plan);
    occasionSource = 'plan';
  }
  if (!occasion && festivals.some((f) => f.daysAway === 0 && f.ethnic)) {
    occasion = 'indian';
    occasionSource = 'festival';
  }
  if (!occasion) {
    const weekend = day.getUTCDay() === 0 || day.getUTCDay() === 6;
    const works = args.dressCode && !['none', 'uniform'].includes(args.dressCode);
    occasion = !weekend && works ? 'office' : 'casual';
    occasionSource = !weekend && works ? 'profile' : 'weekday';
  }

  const todayFest = festivals.find((f) => f.daysAway === 0);
  const formality =
    args.askedFormality ?? (todayFest && occasionSource === 'festival' ? todayFest.formality : OCCASION_FORMALITY[occasion] ?? 2.5);

  return {
    date: args.date,
    weekday,
    season,
    tempC: args.tempC ?? SEASON_TEMP[season],
    weatherSummary: args.weatherSummary ?? null,
    festivals,
    weddingSeason,
    plan: args.plan ?? null,
    occasion,
    occasionSource,
    formality,
  };
}
