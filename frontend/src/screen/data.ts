/**
 * Live data for the mirror screen, all from the ZORA backend:
 *   /api/mirror/screen-data  wardrobe, categories, today's plan and look of the
 *                            account a paired phone linked to this screen
 *   /api/mirror/ambient      weather and air quality where the screen is
 *   /api/mirror/news         top headlines for the screen's country
 * Nothing here is invented on the client: no data, nothing shown.
 */
import { useEffect, useState } from 'react';

import { fetchAmbient, type Ambient as SharedAmbient } from '@/lib/ambient';

import { dateAt, now } from './clock';

import { epoch, screenKey } from './relay';

export interface WardrobeEntry {
  id: string;
  name: string;
  category: string;
  color: string;
  colorName: string;
  fabric: string;
  image: string | null;
}

export interface ScreenData {
  linked: boolean;
  /** signedIn: the paired account is signed in, not a guest (live try-on needs it). */
  user?: { name: string; signedIn?: boolean };
  categories?: { category: string; count: number }[];
  wardrobe?: WardrobeEntry[];
  todayOutfit?: {
    id: string;
    headline: string;
    subhead: string | null;
    occasion: string | null;
    items: { id: string; name: string; category: string; image: string | null; color: string }[];
  } | null;
  plans?: { date: string; label: string; colors: string[]; hasLook?: boolean }[];
  /** Pieces in the wash or not at home, by name. */
  unavailable?: { laundry: string[]; away: string[] };
  /** Friends' answers about shared looks, last two days, newest first. */
  opinions?: { name: string; verdict: 'love' | 'maybe' | 'no'; question: string; at: string }[];
}

export interface Headline {
  title: string;
  source: string | null;
  publishedAt: string | null;
}

export type Ambient = SharedAmbient;

/** The calendar date where the mirror is, YYYY-MM-DD (internet time, not the device's). */
export function localDate(d: Date = now()): string {
  return dateAt(d);
}

/** A garment photo usable in <img>: absolute URLs as is, /uploads paths on our API, else none. */
export function photoUrl(image: string | null | undefined, apiBase: string): string | undefined {
  if (!image) return undefined;
  if (/^(https?:|data:image\/)/i.test(image)) return image;
  if (image.startsWith('/uploads/')) return `${apiBase}${image}`;
  return undefined;
}

const SCREEN_DATA_EVERY = 10 * 60_000;
const AMBIENT_EVERY = 15 * 60_000;
const NEWS_EVERY = 15 * 60_000;
const RETRY = 20_000;

/** Reloads on `tick` (a phone linked or data changed), every 10 min, and at midnight via the date. */
export function useScreenData(apiBase: string, tick: number): ScreenData | null {
  const [data, setData] = useState<ScreenData | null>(null);
  const [date, setDate] = useState(localDate);

  useEffect(() => {
    const t = setInterval(() => setDate(localDate()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`${apiBase}/api/mirror/screen-data?date=${date}`, {
          headers: { 'X-Screen-Key': screenKey(), 'X-Screen-Epoch': String(epoch()) },
          cache: 'no-store',
        });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as ScreenData;
        if (!stop) setData(j);
        timer = setTimeout(load, SCREEN_DATA_EVERY);
      } catch {
        if (!stop) timer = setTimeout(load, RETRY);
      }
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [apiBase, tick, date]);

  return data;
}

/**
 * Location: ?lat=&lon=(&city=) on the page URL if given, else worked out from
 * the IP. Server first; if Render's shared IP is rate-limited by the weather
 * service, the screen asks Open-Meteo directly from its own connection.
 */
export function useAmbient(apiBase: string, location: { lat?: string | null; lon?: string | null; city?: string | null }) {
  const [ambient, setAmbient] = useState<Ambient | null>(null);
  const { lat, lon, city } = location;

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const j = await fetchAmbient(apiBase, { lat, lon, city });
        if (!stop) setAmbient(j);
        timer = setTimeout(load, AMBIENT_EVERY);
      } catch {
        if (!stop) timer = setTimeout(load, RETRY);
      }
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [apiBase, lat, lon, city]);

  return ambient;
}

/** Top headlines; `country` (two letters) from the screen URL, else the server works it out from the IP. */
export function useNews(apiBase: string, country: string | null, enabled: boolean): Headline[] {
  const [items, setItems] = useState<Headline[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`${apiBase}/api/mirror/news${country ? `?country=${encodeURIComponent(country)}` : ''}`, {
          cache: 'no-store',
        });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { items?: Headline[] };
        if (!stop && j.items?.length) setItems(j.items);
        timer = setTimeout(load, NEWS_EVERY);
      } catch {
        if (!stop) timer = setTimeout(load, RETRY * 3);
      }
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [apiBase, country, enabled]);

  return items;
}
