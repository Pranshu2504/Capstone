import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';

import { getCurrentUser } from '../lib/currentUser.js';
import { asyncHandler, HttpError, notFound } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { refreshScreensFor } from '../mirror/refresh.js';
import { serializeItems } from '../lib/serializers.js';
import { signGarmentPhotos } from '../lib/wardrobeStorage.js';

/**
 * "What do you think?" A person shares a look by link; whoever has the link
 * votes and comments on a plain web page, with no account and nothing to
 * install. There is no public feed: only link holders see a look.
 *
 *   /api/shares   the owner: create, list with replies, delete
 *   /look/:token  the friend: see and answer (server-rendered, no scripts)
 */
export const sharesRouter = Router();
export const lookPageRouter = Router();

const LIFE_DAYS = 14;
const MAX_OPEN = 20;
const MAX_REPLIES = 50;

const createSchema = z.object({ itemIds: z.array(z.string().max(100)).min(1).max(6), question: z.string().trim().max(140).optional() });

sharesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Pick one to six pieces to share.');
    const user = await getCurrentUser(req);
    const owned = await prisma.wardrobeItem.findMany({ where: { userId: user.id, id: { in: parsed.data.itemIds } }, select: { id: true } });
    const itemIds = parsed.data.itemIds.filter((id) => owned.some((o) => o.id === id));
    if (!itemIds.length) throw new HttpError(400, 'None of those pieces are in your closet.');
    await prisma.lookShare.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });
    if ((await prisma.lookShare.count({ where: { userId: user.id } })) >= MAX_OPEN) throw new HttpError(400, 'Delete an older shared look first.');
    const share = await prisma.lookShare.create({
      data: { userId: user.id, itemIds, question: parsed.data.question || 'What do you think of this look?', token: randomBytes(16).toString('base64url'), expiresAt: new Date(Date.now() + LIFE_DAYS * 86_400_000) },
    });
    res.status(201).json({ id: share.id, path: `/look/${share.token}` });
  }),
);

sharesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const shares = await prisma.lookShare.findMany({
      where: { userId: user.id, expiresAt: { gt: new Date() } },
      include: { opinions: { orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
    const items = await prisma.wardrobeItem.findMany({ where: { userId: user.id, id: { in: shares.flatMap((s) => s.itemIds) } } });
    const byId = new Map((await serializeItems(items, signGarmentPhotos)).map((i) => [i.id, i]));
    res.json(
      shares.map((s) => ({
        id: s.id,
        path: `/look/${s.token}`,
        question: s.question,
        expiresAt: s.expiresAt.toISOString(),
        items: s.itemIds.map((id) => byId.get(id)).filter(Boolean),
        opinions: s.opinions.map((o) => ({ id: o.id, name: o.name, verdict: o.verdict, comment: o.comment, at: o.createdAt.toISOString() })),
      })),
    );
  }),
);

sharesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const { count } = await prisma.lookShare.deleteMany({ where: { id: String(req.params.id), userId: user.id } });
    if (!count) throw notFound('Shared look');
    res.status(204).end();
  }),
);

// ── The friend's page ───────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
:root{color-scheme:light dark;--bg:#f4f4f6;--card:#fff;--ink:#121215;--soft:#62626e;--line:#e2e2e7;--accent:#3d35e8}
@media(prefers-color-scheme:dark){:root{--bg:#0c0c11;--card:#16161d;--ink:#f3f3f7;--soft:#a1a1ae;--line:#262631;--accent:#8d87ff}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:480px;margin:0 auto;padding:20px}
h1{font-size:24px;line-height:1.2;margin:8px 0 16px}.brand{color:var(--accent);font-weight:800;letter-spacing:6px;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}figure{margin:0;background:#ececef;color:#121215;border-radius:18px;overflow:hidden}
figure img{display:block;width:100%;aspect-ratio:3/4;object-fit:contain}figure .swatch{aspect-ratio:3/4}figcaption{padding:8px 10px;font-size:13px;background:var(--card);color:var(--ink)}
form{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:16px;margin-top:16px;display:grid;gap:12px}
input[type=text],textarea{width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit}
fieldset{border:0;padding:0;margin:0;display:flex;gap:8px;flex-wrap:wrap}fieldset label{border:1px solid var(--line);border-radius:99px;padding:8px 14px;cursor:pointer}
button{background:var(--accent);color:#fff;border:0;border-radius:99px;padding:14px;font:600 16px system-ui;cursor:pointer}p.soft{color:var(--soft);font-size:13px}
</style></head><body><main><div class="brand">ZORA</div>${body}</main></body></html>`;
}

lookPageRouter.use((_req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'no-store',
  });
  next();
});

const find = (token: string) =>
  prisma.lookShare.findFirst({ where: { token, expiresAt: { gt: new Date() } }, include: { user: { select: { name: true } }, _count: { select: { opinions: true } } } });

const gone = page('Look not found', '<h1>This look is no longer shared.</h1><p class="soft">It may have expired or been removed.</p>');

lookPageRouter.get(
  '/:token',
  asyncHandler(async (req, res) => {
    const share = await find(String(req.params.token));
    if (!share) {
      res.status(404).type('html').send(gone);
      return;
    }
    const rows = await prisma.wardrobeItem.findMany({ where: { userId: share.userId, id: { in: share.itemIds } } });
    const items = await serializeItems(rows, signGarmentPhotos);
    const figures = share.itemIds
      .map((id) => items.find((i) => i.id === id))
      .filter((i) => i !== undefined)
      .map((i) => {
        const colour = /^#[0-9a-f]{6}$/i.test(i.color) ? i.color : '#cccccc';
        const picture = i.image && /^(https:|\/uploads\/)/.test(i.image) ? `<img src="${esc(i.image)}" alt="">` : `<div class="swatch" style="background:${colour}"></div>`;
        return `<figure>${picture}<figcaption>${esc(i.name)}</figcaption></figure>`;
      })
      .join('');
    const from = share.user.name === 'Guest' ? 'A friend' : esc(share.user.name.split(/\s+/)[0]);
    const answer =
      req.query.thanks === '1'
        ? '<form><strong>Sent. Thank you!</strong><p class="soft">Your answer is in their ZORA app.</p></form>'
        : share._count.opinions >= MAX_REPLIES
          ? '<p class="soft">This look has all the answers it can take.</p>'
          : `<form method="post" action="/look/${esc(share.token)}">
<fieldset aria-label="Your verdict"><label><input type="radio" name="verdict" value="love" required> Love it</label><label><input type="radio" name="verdict" value="maybe"> Not sure</label><label><input type="radio" name="verdict" value="no"> Not this one</label></fieldset>
<input type="text" name="name" maxlength="40" placeholder="Your name" required aria-label="Your name">
<textarea name="comment" maxlength="200" rows="3" placeholder="A suggestion (optional)" aria-label="Suggestion"></textarea>
<button type="submit">Send</button></form><p class="soft">Your name and answer are shown to the person who shared this.</p>`;
    res.type('html').send(page('What do you think?', `<h1>${from} asks: ${esc(share.question)}</h1><div class="grid">${figures}</div>${answer}`));
  }),
);

const replies = new Map<string, number[]>();
const opinionSchema = z.object({ name: z.string().trim().min(1).max(40), verdict: z.enum(['love', 'maybe', 'no']), comment: z.string().trim().max(200).optional() });

lookPageRouter.post(
  '/:token',
  asyncHandler(async (req, res) => {
    const share = await find(String(req.params.token));
    if (!share) {
      res.status(404).type('html').send(gone);
      return;
    }
    const ip = req.ip ?? 'unknown';
    const now = Date.now();
    const recent = (replies.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    const parsed = opinionSchema.safeParse(req.body ?? {});
    const back = `<p><a href="/look/${esc(share.token)}">Go back</a></p>`;
    if (!parsed.success) {
      res.status(400).type('html').send(page('Not sent', `<h1>Add your name and pick an answer.</h1>${back}`));
      return;
    }
    if (recent.length >= 20 || share._count.opinions >= MAX_REPLIES) {
      res.status(429).type('html').send(page('Not sent', `<h1>That's enough answers for now.</h1>${back}`));
      return;
    }
    if (replies.size > 5000) replies.clear();
    replies.set(ip, [...recent, now]);
    await prisma.opinion.create({ data: { shareId: share.id, name: parsed.data.name, verdict: parsed.data.verdict, comment: parsed.data.comment || null } });
    refreshScreensFor(share.userId);
    res.redirect(303, `/look/${share.token}?thanks=1`);
  }),
);
