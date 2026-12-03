/**
 * Morning outfit notifications (Web Push). Once a minute, anyone whose chosen
 * time has just passed gets today's look. The signing keys are created on
 * first use and kept in the database, so there is nothing to configure.
 */
import type { Reminder, User } from '@prisma/client';
import webpush from 'web-push';

import { buildContext, recommend } from '../recommender/index.js';
import { dayFrom } from './dates.js';
import { prisma } from './prisma.js';

/** Push services browsers actually use. Anything else is refused: the server posts to this address. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)$/;

export function isPushEndpoint(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

export function localNow(timezone: string, now: Date): { date: string; minutes: number } | null {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    );
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
  } catch {
    return null;
  }
}

/** Sent within an hour of the chosen time; a server that was down doesn't send breakfast at night. */
const LATE_BY = 60;

export function isDue(r: Pick<Reminder, 'time' | 'timezone' | 'lastSent'>, now: Date): string | null {
  const local = localNow(r.timezone, now);
  if (!local || r.lastSent === local.date) return null;
  const [h, m] = r.time.split(':').map(Number);
  const late = local.minutes - (h * 60 + m);
  return late >= 0 && late < LATE_BY ? local.date : null;
}

let keys: Promise<{ publicKey: string; privateKey: string }> | null = null;

export function pushKeys() {
  keys ??= (async () => {
    const read = () => prisma.serverSecret.findUnique({ where: { name: 'vapid' } });
    const saved = await read();
    if (saved) return JSON.parse(saved.value);
    const fresh = webpush.generateVAPIDKeys();
    await prisma.serverSecret.createMany({ data: [{ name: 'vapid', value: JSON.stringify(fresh) }], skipDuplicates: true });
    return JSON.parse((await read())!.value);
  })().catch((err) => {
    keys = null;
    throw err;
  });
  return keys;
}

/** What today's notification says: the saved look, or the engine's top pick. No AI cost. */
export async function todaysLook(user: User, date: string): Promise<{ title: string; body: string }> {
  const day = dayFrom(date);
  const saved = await prisma.outfit.findFirst({ where: { userId: user.id, forDate: day }, include: { outfitItems: { include: { item: true } } } });
  if (saved) return { title: `Today: ${saved.headline}`, body: saved.outfitItems.map((o) => o.item.name).join(' + ') };
  const [items, plan] = await Promise.all([
    prisma.wardrobeItem.findMany({ where: { userId: user.id, status: 'available' } }),
    prisma.plannedDay.findFirst({ where: { userId: user.id, date: day }, select: { label: true } }),
  ]);
  const context = buildContext({ date, askedOccasion: null, askedFormality: null, tempC: null, weatherSummary: null, plan: plan?.label ?? null, profileOccasions: user.occasions, dressCode: user.dressCode });
  const top = items.length ? (await recommend({ user, items, history: [], context, count: 1, allowAi: false })).looks[0] : undefined;
  if (!top) return { title: 'Good morning', body: 'Open ZORA to plan what to wear.' };
  const names = top.itemIds.map((id) => items.find((i) => i.id === id)?.name).filter(Boolean).join(' + ');
  return { title: plan?.label ? `For ${plan.label}` : "Today's look", body: names };
}

export type Send = (r: Reminder, payload: string) => Promise<void>;

const send: Send = async (r, payload) => {
  const k = await pushKeys();
  await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload, {
    vapidDetails: { subject: 'mailto:notifications@zora.invalid', publicKey: k.publicKey, privateKey: k.privateKey },
    TTL: 3600,
    timeout: 10_000,
  });
};

export async function deliver(r: Reminder & { user: User }, date: string, via: Send = send): Promise<boolean> {
  try {
    await via(r, JSON.stringify({ ...(await todaysLook(r.user, date)), url: '/?from=reminder' }));
    return true;
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    // The browser dropped this subscription: stop trying.
    if (status === 404 || status === 410) await prisma.reminder.deleteMany({ where: { id: r.id } });
    else console.warn('[reminders] not sent:', status ?? '', err instanceof Error ? err.message.slice(0, 160) : err);
    return false;
  }
}

export async function runReminders(now = new Date(), via: Send = send): Promise<number> {
  const all = await prisma.reminder.findMany({ include: { user: true } });
  let sent = 0;
  for (const r of all) {
    const date = isDue(r, now);
    if (!date) continue;
    // Claim it first, so two runs never send twice.
    const claimed = await prisma.reminder.updateMany({ where: { id: r.id, OR: [{ lastSent: null }, { lastSent: { not: date } }] }, data: { lastSent: date } });
    if (claimed.count && (await deliver(r, date, via))) sent++;
  }
  return sent;
}

export function startReminders(): void {
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    runReminders()
      .catch((err) => console.warn('[reminders]', err instanceof Error ? err.message : err))
      .finally(() => (running = false));
  }, 60_000).unref();
}
