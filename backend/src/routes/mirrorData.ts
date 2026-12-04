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
      include: { user: { select: { id: true, name: true, faceImagePath: true } } },
    });
    // A pairing reset (new epoch) unlinks the account too.
    if (!link || link.epoch !== epoch) {
      res.json({ linked: false });
      return;
    }
    const userId = link.user.id;

    const [items, outfit, days] = await Promise.all([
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
    ]);

    const facePath = link.user.faceImagePath;
    const faceUrl = facePath ? (await signGarmentPhotos([facePath])).get(facePath) : undefined;
    // A face photo that can't be signed must not silently turn targeting off.
    if (facePath && !faceUrl) throw new HttpError(503, 'The face photo is unavailable right now.');
    const wardrobe = await serializeItems(items, signGarmentPhotos);
    const byId = new Map(wardrobe.map((i) => [i.id, i]));
    const counts = new Map<string, number>();
    for (const i of wardrobe) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);

    res.json({
      linked: true,
      user: { name: link.user.name },
      face: facePath ? { id: facePath, image: faceUrl } : null,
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
      plans: days.map((d) => ({ date: d.date.toISOString().slice(0, 10), label: d.label, colors: d.colors })),
    });
  }),
);

// ── Ambient: weather + air quality ──────────────────────────────────────────

interface Place {
  latitude: number;
  longitude: number;
  city: string | null;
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
    const j = await getJson<{ success?: boolean; latitude?: number; longitude?: number; city?: string }>(
      `https://ipwho.is/${self ? '' : encodeURIComponent(ip)}?fields=success,latitude,longitude,city`,
    );
    if (j.success && typeof j.latitude === 'number' && typeof j.longitude === 'number') {
      return { latitude: j.latitude, longitude: j.longitude, city: j.city ?? null };
    }
  } catch (err) {
    console.warn('[ambient] ipwho.is:', err instanceof Error ? err.message : err);
  }
  const g = await getJson<{ latitude?: string; longitude?: string; city?: string }>(
    self ? 'https://get.geojs.io/v1/ip/geo.json' : `https://get.geojs.io/v1/ip/geo/${encodeURIComponent(ip)}.json`,
  );
  const lat = Number(g.latitude);
  const lon = Number(g.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('IP location lookup failed');
  return { latitude: lat, longitude: lon, city: g.city ?? null };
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
          ? { latitude: q.data.lat, longitude: q.data.lon, city: q.data.city ?? null }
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
    };
    type Air = { current?: { us_aqi?: number | null } };

    let forecast: Forecast;
    try {
      forecast = await getJson<Forecast>(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
          '&current=temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m' +
          '&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto',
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
      source: 'Open-Meteo',
    };
    weatherCache.set(cacheKey, { at: Date.now(), body });
    res.set('Cache-Control', 'no-store').json(body);
  }),
);
