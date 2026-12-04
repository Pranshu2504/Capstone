import type { Request } from 'express';
import { Router } from 'express';
import { z } from 'zod';

import { getCurrentUser } from '../lib/currentUser.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { serializeItems } from '../lib/serializers.js';
import { signGarmentPhotos } from '../lib/wardrobeStorage.js';
import { notifyScreen } from '../mirror/hub.js';
import { screenIdFromKey, verifyControlToken } from '../mirror/identity.js';
import { parseDate } from './outfits.js';

/**
 * What the mirror screen shows besides the camera, all of it live:
 *
 *   POST /api/mirror/link         a paired phone ties the screen to its account
 *   POST /api/mirror/unlink       and unties it on sign-out
 *   GET  /api/mirror/screen-data  that account's wardrobe, today's plan and look
 *   GET  /api/mirror/ambient      weather + air quality where the screen is
 *   GET  /api/mirror/news         top headlines for the screen's country
 *
 * The screen authenticates with its secret key (header X-Screen-Key); the
 * phone with its normal session plus the pairing token the relay gave it.
 */
export const mirrorDataRouter = Router();

// ── Link ────────────────────────────────────────────────────────────────────

const linkSchema = z.object({
  screenId: z.string().regex(/^[0-9a-f]{16}$/),
  token: z.string().min(3).max(200),
});

mirrorDataRouter.post(
  '/link',
  asyncHandler(async (req, res) => {
    const parsed = linkSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid link request', parsed.error.flatten());
    const { screenId, token } = parsed.data;

    const epoch = verifyControlToken(screenId, token);
    if (epoch === null) throw new HttpError(401, 'This pairing is not valid. Pair again with the code on the screen.');

    const user = await getCurrentUser(req);
    await prisma.mirrorScreen.upsert({
      where: { screenId },
      create: { screenId, userId: user.id, epoch },
      update: { userId: user.id, epoch },
    });
    // The screen reloads its data at once instead of on its next poll.
    notifyScreen(screenId, { type: 'refresh' });
    res.json({ ok: true, user: { name: user.name } });
  }),
);

/** Signing out takes the account's wardrobe off the screen. The pairing token is the proof. */
mirrorDataRouter.post(
  '/unlink',
  asyncHandler(async (req, res) => {
    const parsed = linkSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid unlink request', parsed.error.flatten());
    const { screenId, token } = parsed.data;
    const epoch = verifyControlToken(screenId, token);
    if (epoch === null) throw new HttpError(401, 'This pairing is not valid.');
    await prisma.mirrorScreen.deleteMany({ where: { screenId, epoch } });
    notifyScreen(screenId, { type: 'refresh' });
    res.json({ ok: true });
  }),
);

// ── Screen data ─────────────────────────────────────────────────────────────

const screenHeaders = z.object({
  key: z.string().min(32).max(128),
  epoch: z.coerce.number().int().min(0),
});

/** Screen's local date (it knows its own time zone; the server does not). */
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function screenFrom(req: Request) {
  const parsed = screenHeaders.safeParse({ key: req.get('x-screen-key'), epoch: req.get('x-screen-epoch') ?? 0 });
  if (!parsed.success) throw new HttpError(400, 'X-Screen-Key header is required');
  return { screenId: screenIdFromKey(parsed.data.key), epoch: parsed.data.epoch };
}

const addDays = (iso: string, n: number) => {
  const d = parseDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
};

mirrorDataRouter.get(
  '/screen-data',
  asyncHandler(async (req, res) => {
    const { screenId, epoch } = screenFrom(req);
    const date = dateSchema.safeParse(req.query.date);
    const today = date.success ? date.data : new Date().toISOString().slice(0, 10);
    res.set('Cache-Control', 'no-store');

    const link = await prisma.mirrorScreen.findUnique({
      where: { screenId },
      include: { user: { select: { id: true, name: true, supabaseId: true } } },
    });
    // A pairing reset (new epoch) unlinks the account too.
    if (!link || link.epoch !== epoch) {
      res.json({ linked: false });
      return;
    }
    const userId = link.user.id;

    const since = new Date(Date.now() - 48 * 3_600_000);
    const [items, outfit, days, opinions] = await Promise.all([
      prisma.wardrobeItem.findMany({
        where: { userId },
        orderBy: [{ category: 'asc' }, { createdAt: 'asc' }],
        take: 300,
      }),
      prisma.outfit.findFirst({
        where: { userId, forDate: parseDate(today) },
        orderBy: { createdAt: 'desc' },
        include: { outfitItems: { include: { item: true }, orderBy: { position: 'asc' } } },
      }),
      prisma.plannedDay.findMany({
        where: { userId, date: { gte: parseDate(today), lte: addDays(today, 6) } },
        orderBy: { date: 'asc' },
      }),
      // Friends' answers about looks shared from the app, from the last two days.
      prisma.opinion.findMany({
        where: { share: { userId }, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 4,
        select: { name: true, verdict: true, createdAt: true, share: { select: { question: true } } },
      }),
    ]);

    const wardrobe = await serializeItems(items, signGarmentPhotos);
    const byId = new Map(wardrobe.map((i) => [i.id, i]));
    const counts = new Map<string, number>();
    for (const i of wardrobe) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);

    res.json({
      linked: true,
      user: { name: link.user.name, signedIn: Boolean(link.user.supabaseId) },
      categories: [...counts].map(([category, count]) => ({ category, count })),
      wardrobe: wardrobe.map((i) => ({
        id: i.id,
        name: i.name,
        category: i.category,
        color: i.color,
        colorName: i.colorName,
        fabric: i.fabric,
        image: i.image,
      })),
      todayOutfit: outfit
        ? {
            id: outfit.id,
            headline: outfit.headline,
            subhead: outfit.subhead,
            occasion: outfit.occasion,
            items: outfit.outfitItems.map((oi) => {
              const it = byId.get(oi.itemId);
              return { id: oi.itemId, name: oi.item.name, category: oi.item.category, image: it?.image ?? null, color: oi.item.color };
            }),
          }
        : null,
      plans: days.map((d) => ({
        date: d.date.toISOString().slice(0, 10),
        label: d.label,
        colors: d.colors,
        hasLook: d.outfitId !== null,
      })),
      // Pieces the stylist won't suggest right now, by why.
      unavailable: {
        laundry: items.filter((i) => i.status === 'laundry').map((i) => i.name),
        away: items.filter((i) => i.status === 'away').map((i) => i.name),
      },
      opinions: opinions.map((o) => ({
        name: o.name,
        verdict: o.verdict,
        question: o.share.question,
        at: o.createdAt.toISOString(),
      })),
    });
  }),
);

// ── Ambient: weather + air quality ──────────────────────────────────────────

interface Place {
  latitude: number;
  longitude: number;
  city: string | null;
  /** ISO 3166 alpha-2, for local headlines. */
  country: string | null;
}

const placeCache = new Map<string, { at: number; place: Place }>();
const weatherCache = new Map<string, { at: number; body: unknown }>();
const PLACE_TTL = 6 * 60 * 60_000;
const WEATHER_TTL = 10 * 60_000;

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return (await r.json()) as T;
}

const isPrivateIp = (ip: string) =>
  !ip || /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:(127|10|192\.168)\.|fc|fd|fe80)/i.test(ip);

/** The caller's public IP. Render sits behind proxies: the first X-Forwarded-For hop is the client. */
function clientIp(req: Request): string {
  const forwarded = req.get('x-forwarded-for')?.split(',')[0]?.trim();
  return req.get('cf-connecting-ip') ?? forwarded ?? req.ip ?? '';
}

/** Two free, keyless IP-location services; the second covers the first rate-limiting a shared host. */
async function lookupIp(ip: string): Promise<Place> {
  const self = isPrivateIp(ip);
  try {
    const j = await getJson<{ success?: boolean; latitude?: number; longitude?: number; city?: string; country_code?: string }>(
      `https://ipwho.is/${self ? '' : encodeURIComponent(ip)}?fields=success,latitude,longitude,city,country_code`,
    );
    if (j.success && typeof j.latitude === 'number' && typeof j.longitude === 'number') {
      return { latitude: j.latitude, longitude: j.longitude, city: j.city ?? null, country: j.country_code ?? null };
    }
  } catch (err) {
    console.warn('[ambient] ipwho.is:', err instanceof Error ? err.message : err);
  }
  const g = await getJson<{ latitude?: string; longitude?: string; city?: string; country_code?: string }>(
    self ? 'https://get.geojs.io/v1/ip/geo.json' : `https://get.geojs.io/v1/ip/geo/${encodeURIComponent(ip)}.json`,
  );
  const lat = Number(g.latitude);
  const lon = Number(g.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('IP location lookup failed');
  return { latitude: lat, longitude: lon, city: g.city ?? null, country: g.country_code ?? null };
}

/** Where the screen is, from its public IP (a local IP means "same place as this server"). */
async function placeFromIp(ip: string): Promise<Place> {
  const key = isPrivateIp(ip) ? 'self' : ip;
  const hit = placeCache.get(key);
  if (hit && Date.now() - hit.at < PLACE_TTL) return hit.place;
  const place = await lookupIp(ip);
  placeCache.set(key, { at: Date.now(), place });
  return place;
}

async function cityAt(lat: number, lon: number): Promise<string | null> {
  try {
    const j = await getJson<{ city?: string; locality?: string }>(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
    );
    return j.city || j.locality || null;
  } catch {
    return null;
  }
}

/** WMO weather interpretation codes (Open-Meteo). */
function weatherLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mostly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Cloudy';
}

/** US AQI bands. */
function aqiLabel(aqi: number): string {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for some';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very unhealthy';
  return 'Hazardous';
}

/**
 * The rest of today's rain risk: the highest hourly chance from now on, and
 * the first hour it reaches 40%. Null when it never does.
 */
export function rainAhead(
  now: string,
  hourly: { time: string[]; precipitation_probability: (number | null)[] } | undefined,
): { chance: number; from: string } | null {
  if (!hourly?.time?.length) return null;
  const hour = now.slice(0, 13); // "2026-12-05T14"
  let chance = 0;
  let from: string | null = null;
  hourly.time.forEach((t, i) => {
    const p = hourly.precipitation_probability[i];
    if (t.slice(0, 13) < hour || typeof p !== 'number') return;
    chance = Math.max(chance, p);
    if (!from && p >= 40) from = t.slice(11, 16);
  });
  return from && chance >= 40 ? { chance: Math.round(chance), from } : null;
}

const ambientQuery = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  city: z.string().max(80).optional(),
});

mirrorDataRouter.get(
  '/ambient',
  asyncHandler(async (req, res) => {
    const q = ambientQuery.safeParse(req.query);
    if (!q.success) throw new HttpError(400, 'Invalid location', q.error.flatten());

    let place: Place;
    try {
      place =
        q.data.lat !== undefined && q.data.lon !== undefined
          ? { latitude: q.data.lat, longitude: q.data.lon, city: q.data.city ?? null, country: null }
          : await placeFromIp(clientIp(req));
    } catch (err) {
      console.warn('[ambient] location:', err instanceof Error ? err.message : err);
      throw new HttpError(503, 'Could not work out where this screen is. Add ?lat=…&lon=… to the screen URL.');
    }

    const cacheKey = `${place.latitude.toFixed(2)},${place.longitude.toFixed(2)}`;
    const hit = weatherCache.get(cacheKey);
    if (hit && Date.now() - hit.at < WEATHER_TTL) {
      res.set('Cache-Control', 'no-store').json(hit.body);
      return;
    }

    const { latitude: lat, longitude: lon } = place;
    type Forecast = {
      timezone: string;
      current: { time: string; temperature_2m: number; apparent_temperature: number; weather_code: number; is_day: number; relative_humidity_2m: number };
      daily: { temperature_2m_max: number[]; temperature_2m_min: number[] };
      hourly?: { time: string[]; precipitation_probability: (number | null)[] };
    };
    type Air = { current?: { us_aqi?: number | null } };

    let forecast: Forecast;
    try {
      forecast = await getJson<Forecast>(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
          '&current=temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m' +
          '&daily=temperature_2m_max,temperature_2m_min&hourly=precipitation_probability&forecast_days=1&timezone=auto',
      );
    } catch (err) {
      console.warn('[ambient] forecast:', err instanceof Error ? err.message : err);
      // The app then asks Open-Meteo itself, from its own connection.
      throw new HttpError(502, 'Weather service unavailable from the server.');
    }
    const [air, city] = await Promise.all([
      getJson<Air>(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi`).catch(() => null),
      place.city ? Promise.resolve(place.city) : cityAt(lat, lon),
    ]);

    const c = forecast.current;
    const aqi = typeof air?.current?.us_aqi === 'number' ? Math.round(air.current.us_aqi) : null;
    const body = {
      city,
      latitude: lat,
      longitude: lon,
      timezone: forecast.timezone,
      observedAt: c.time,
      temperature: Math.round(c.temperature_2m),
      feelsLike: Math.round(c.apparent_temperature),
      humidity: Math.round(c.relative_humidity_2m),
      code: c.weather_code,
      label: weatherLabel(c.weather_code),
      isDay: c.is_day === 1,
      high: Math.round(forecast.daily.temperature_2m_max[0]),
      low: Math.round(forecast.daily.temperature_2m_min[0]),
      aqi,
      aqiLabel: aqi === null ? null : aqiLabel(aqi),
      rain: rainAhead(c.time, forecast.hourly),
      source: 'Open-Meteo',
    };
    weatherCache.set(cacheKey, { at: Date.now(), body });
    res.set('Cache-Control', 'no-store').json(body);
  }),
);

/**
 * The server's clock, kept right by NTP. Mirror hardware (the Jetson) can be
 * minutes or hours off, so the screen sets its clock from this instead.
 */
mirrorDataRouter.get('/time', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ now: Date.now() });
});

// ── News: top headlines ─────────────────────────────────────────────────────

export interface Headline {
  title: string;
  source: string | null;
  publishedAt: string | null;
}

const NEWS_TTL = 15 * 60_000;
const newsCache = new Map<string, { at: number; body: { country: string; feed: string; items: Headline[] } }>();

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();
}

/** RSS 2.0 items → headlines. Google appends " - Source" to titles; that moves to `source`. */
export function parseRss(xml: string, limit = 12): Headline[] {
  const out: Headline[] = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const tag = (name: string) => {
      const t = m[1].match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`));
      return t ? decodeEntities(t[1]) : null;
    };
    let title = tag('title');
    if (!title) continue;
    const source = tag('source');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)).trim();
    const date = tag('pubDate');
    const at = date ? new Date(date) : null;
    out.push({ title, source, publishedAt: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null });
    if (out.length >= limit) break;
  }
  return out;
}

async function getText(url: string): Promise<string> {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/rss+xml, application/xml, text/xml', 'User-Agent': 'zora-mirror/1.0' },
  });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.text();
}

const newsQuery = z.object({ country: z.string().regex(/^[A-Za-z]{2}$/).optional() });

mirrorDataRouter.get(
  '/news',
  asyncHandler(async (req, res) => {
    const q = newsQuery.safeParse(req.query);
    if (!q.success) throw new HttpError(400, 'country must be a two-letter code');
    let country = q.data.country?.toUpperCase();
    if (!country) {
      country = (await placeFromIp(clientIp(req)).catch(() => null))?.country?.toUpperCase() ?? 'US';
    }

    const hit = newsCache.get(country);
    if (hit && Date.now() - hit.at < NEWS_TTL) {
      res.set('Cache-Control', 'no-store').json(hit.body);
      return;
    }

    const feeds = [
      { feed: 'Google News', url: `https://news.google.com/rss?hl=en-${country}&gl=${country}&ceid=${country}:en` },
      { feed: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
    ];
    for (const { feed, url } of feeds) {
      try {
        const items = parseRss(await getText(url));
        if (!items.length) continue;
        const body = { country, feed, items };
        if (newsCache.size > 50) newsCache.clear();
        newsCache.set(country, { at: Date.now(), body });
        res.set('Cache-Control', 'no-store').json(body);
        return;
      } catch (err) {
        console.warn(`[news] ${feed}:`, err instanceof Error ? err.message : err);
      }
    }
    // Both down: an hour-old list beats an empty panel.
    if (hit) {
      res.set('Cache-Control', 'no-store').json(hit.body);
      return;
    }
    throw new HttpError(502, 'Headlines are unavailable right now.');
  }),
);
