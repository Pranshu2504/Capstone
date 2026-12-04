/**
 * The mirror's time, from the internet instead of the device.
 *
 * The Jetson's own clock and timezone can't be trusted, so the screen keeps an
 * offset to the server's clock (which is kept right by NTP) and shows the time
 * in the timezone of where the mirror is, as found from its internet address
 * by the weather lookup. Until both arrive it falls back to the device.
 */
let offset = 0;
let zone: string | undefined;

/** Now, corrected. */
export function now(): Date {
  return new Date(Date.now() + offset);
}

/** The mirror's timezone (IANA name), from the weather lookup. Ignored if unknown to this browser. */
export function setZone(tz: string | null | undefined): void {
  if (!tz || tz === zone) return;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    zone = tz;
  } catch {
    /* keep the device's */
  }
}

/** Exported for tests. The offset from one round trip: the server's reading is taken halfway. */
export function offsetFrom(server: number, sentAt: number, receivedAt: number): number {
  return server - (sentAt + receivedAt) / 2;
}

const SYNC_MS = 30 * 60_000;

/** Reads the server's clock now and every 30 minutes; returns a function that stops it. */
export function startClockSync(apiBase: string): () => void {
  let stopped = false;
  const sync = async () => {
    try {
      const sentAt = Date.now();
      const r = await fetch(`${apiBase}/api/mirror/time`, { cache: 'no-store' });
      const receivedAt = Date.now();
      const { now: server } = (await r.json()) as { now?: number };
      if (!stopped && r.ok && typeof server === 'number' && Number.isFinite(server)) {
        offset = offsetFrom(server, sentAt, receivedAt);
      }
    } catch {
      /* keep the last offset (or the device's clock) and try again later */
    }
  };
  void sync();
  const timer = setInterval(sync, SYNC_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

/** Date and time formatting in the mirror's timezone. */
export function inZone<T extends Intl.DateTimeFormatOptions>(options: T): T {
  return zone ? { ...options, timeZone: zone } : options;
}

/** The calendar date where the mirror is, YYYY-MM-DD. */
export function dateAt(d: Date = now()): string {
  const p = new Intl.DateTimeFormat('en-CA', inZone({ year: 'numeric', month: '2-digit', day: '2-digit' })).formatToParts(d);
  const get = (type: string) => p.find((x) => x.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** The hour (0–23) where the mirror is. */
export function hourAt(d: Date = now()): number {
  const h = new Intl.DateTimeFormat('en-US', inZone({ hour: 'numeric', hourCycle: 'h23' })).formatToParts(d).find((x) => x.type === 'hour');
  return Number(h?.value ?? d.getHours()) % 24;
}
