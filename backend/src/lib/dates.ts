import { HttpError } from './http.js';

/** Parses YYYY-MM-DD as a UTC midnight Date, matching Prisma's @db.Date. */
export function parseDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new HttpError(400, `Invalid date "${value}", expected YYYY-MM-DD`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, `Invalid date "${value}"`);
  }
  return date;
}

export const todayUTC = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

/**
 * "Today" as the caller means it. The app sends its own local date, because
 * the server runs in UTC: in India, 00:00–05:30 would otherwise still be
 * yesterday. Without one, falls back to the UTC date.
 */
export function dayFrom(value: unknown): Date {
  return typeof value === 'string' && value ? parseDate(value) : todayUTC();
}
