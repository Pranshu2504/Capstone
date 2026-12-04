/**
 * Weather and air quality where the device is, with no API key anywhere.
 *
 * First asks the ZORA backend (/api/mirror/ambient). Free weather services
 * often rate-limit shared cloud hosts like Render, so if that fails the device
 * asks them directly from its own connection: GeoJS for the location, then
 * Open-Meteo for the forecast and the air quality.
 */
export interface Ambient {
  city: string | null;
  temperature: number;
  feelsLike: number;
  humidity: number;
  code: number;
  label: string;
  isDay: boolean;
  high: number;
  low: number;
  aqi: number | null;
  aqiLabel: string | null;
  /** Rest of today: highest hourly rain chance and the first hour it reaches 40%. Server only. */
  rain?: { chance: number; from: string } | null;
  /** IANA timezone of where the weather is for, e.g. "Asia/Kolkata". Server only. */
  timezone?: string;
}

/** WMO weather interpretation codes (Open-Meteo). */
export function weatherLabel(code: number): string {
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

export function aqiLabel(aqi: number): string {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for some';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very unhealthy';
  return 'Hazardous';
}

export interface Where {
  lat?: string | number | null;
  lon?: string | number | null;
  city?: string | null;
}

async function getJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

async function direct(where: Where): Promise<Ambient> {
  let lat = where.lat != null && where.lat !== '' ? Number(where.lat) : NaN;
  let lon = where.lon != null && where.lon !== '' ? Number(where.lon) : NaN;
  let city = where.city ?? null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    const g = await getJson<{ latitude: string; longitude: string; city?: string }>('https://get.geojs.io/v1/ip/geo.json');
    lat = Number(g.latitude);
    lon = Number(g.longitude);
    city = city ?? g.city ?? null;
  } else if (!city) {
    // The device's own position: name the place, as the server does.
    city = await getJson<{ city?: string; locality?: string }>(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
    )
      .then((p) => p.city || p.locality || null)
      .catch(() => null);
  }
  const f = await getJson<{
    current: { temperature_2m: number; apparent_temperature: number; weather_code: number; is_day: number; relative_humidity_2m: number };
    daily: { temperature_2m_max: number[]; temperature_2m_min: number[] };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      '&current=temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m' +
      '&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto',
  );
  const air = await getJson<{ current?: { us_aqi?: number | null } }>(
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi`,
  ).catch(() => null);
  const aqi = typeof air?.current?.us_aqi === 'number' ? Math.round(air.current.us_aqi) : null;
  const c = f.current;
  return {
    city,
    temperature: Math.round(c.temperature_2m),
    feelsLike: Math.round(c.apparent_temperature),
    humidity: Math.round(c.relative_humidity_2m),
    code: c.weather_code,
    label: weatherLabel(c.weather_code),
    isDay: c.is_day === 1,
    high: Math.round(f.daily.temperature_2m_max[0]),
    low: Math.round(f.daily.temperature_2m_min[0]),
    aqi,
    aqiLabel: aqi === null ? null : aqiLabel(aqi),
  };
}

export async function fetchAmbient(apiBase: string, where: Where = {}): Promise<Ambient> {
  const qs = new URLSearchParams();
  if (where.lat != null && where.lon != null && where.lat !== '' && where.lon !== '') {
    qs.set('lat', String(where.lat));
    qs.set('lon', String(where.lon));
    if (where.city) qs.set('city', where.city);
  }
  try {
    return await getJson<Ambient>(`${apiBase}/api/mirror/ambient?${qs}`, 12000);
  } catch {
    return direct(where);
  }
}

export interface DayWeather {
  high: number;
  low: number;
  code: number;
  label: string;
}

/**
 * Daily weather by date (YYYY-MM-DD) where the device is: the past six weeks
 * and as far ahead as the free forecast goes (16 days).
 */
export async function fetchDailyWeather(at: { lat: number; lon: number } | null = null): Promise<Record<string, DayWeather>> {
  const g = at
    ? { latitude: at.lat, longitude: at.lon }
    : await getJson<{ latitude: string; longitude: string }>('https://get.geojs.io/v1/ip/geo.json');
  const f = await getJson<{ daily: { time: string[]; weather_code: (number | null)[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[] } }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${Number(g.latitude)}&longitude=${Number(g.longitude)}` +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min&past_days=42&forecast_days=16&timezone=auto',
  );
  const days: Record<string, DayWeather> = {};
  f.daily.time.forEach((date, i) => {
    const code = f.daily.weather_code[i];
    const high = f.daily.temperature_2m_max[i];
    const low = f.daily.temperature_2m_min[i];
    if (code == null || high == null || low == null) return;
    days[date] = { code, high: Math.round(high), low: Math.round(low), label: weatherLabel(code) };
  });
  return days;
}

/** The Feather icon that suits a WMO weather code. */
export function weatherIcon(code: number, isDay = true): string {
  if (code <= 1) return isDay ? 'sun' : 'moon';
  if (code <= 48) return 'cloud';
  if (code <= 57) return 'cloud-drizzle';
  if (code <= 67 || (code >= 80 && code <= 82)) return 'cloud-rain';
  if (code <= 86) return 'cloud-snow';
  return 'cloud-lightning';
}
