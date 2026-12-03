/**
 * Reads any web page (shop, blog, article) or image link and finds the clothing
 * photos on it: link-preview metadata (JSON-LD, Open Graph), <img> tags and
 * image URLs embedded in the page's data, so the person can pick the right one.
 * Sites that refuse automated reads are respected, not worked around. Fetching URLs a user typed is an SSRF risk, so only public
 * http(s) hosts are allowed, every redirect hop is re-checked, and sizes and
 * times are capped.
 */
import { lookup } from 'node:dns/promises';
import net from 'node:net';

import { brandFromText, sizeFromText } from '../fit/size.js';
import { HttpError } from './http.js';

const PAGE_MAX = 4 * 1024 * 1024;
const IMAGE_MAX = 10 * 1024 * 1024;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateAddress(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb');
}

async function assertPublic(url: URL): Promise<void> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new HttpError(400, 'Only http(s) links can be imported.');
  if (url.username || url.password) throw new HttpError(400, 'Links with credentials are not allowed.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new HttpError(400, `Couldn't find ${url.hostname}.`);
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new HttpError(400, 'That address is not a public website.');
}

/** GET with manual redirects (each hop checked), a timeout and a byte cap. */
async function safeGet(raw: string, maxBytes: number, accept: string, truncateHtml = false): Promise<{ url: URL; type: string; body: Buffer }> {
  let url = new URL(raw);
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en-IN,en;q=0.9' },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location')!, url);
      // Google's short share links land on /imgres; stop there and read the picture's address.
      if (truncateHtml && googleImage(url)) return { url, type: 'text/html', body: Buffer.alloc(0) };
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw new HttpError(422, `${url.hostname} doesn't let apps read its pages. Long-press the photo there, copy the image address and paste that here — or save it and add it from your gallery.`);
    }
    if (!res.ok) throw new HttpError(422, `${url.hostname} answered ${res.status} for that link.`);
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const mayCut = truncateHtml && !type.startsWith('image/');
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (!mayCut && declared > maxBytes) throw new HttpError(413, 'That file is too large to import.');
    const reader = res.body?.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          if (mayCut) break; // the photos are near the top; read what we have
          throw new HttpError(413, 'That file is too large to import.');
        }
        chunks.push(Buffer.from(value));
      }
    }
    return { url, type, body: Buffer.concat(chunks) };
  }
  throw new HttpError(422, 'That link redirects too many times.');
}

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

function meta(html: string, key: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, 'i');
  const tag = re.exec(html)?.[0];
  const content = tag && /content=["']([^"']+)["']/i.exec(tag)?.[1];
  return content ? decode(content) : null;
}

function jsonLdProduct(html: string): { images: string[]; name?: string; brand?: string } {
  const images: string[] = [];
  let name: string | undefined;
  let brand: string | undefined;
  let products = 0;
  const blocks = html.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) ?? [];
  const walk = (n: unknown, depth: number) => {
    if (!n || typeof n !== 'object' || depth > 5) return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, depth + 1));
    const o = n as Record<string, unknown>;
    if (String(o['@type'] ?? '').toLowerCase().includes('product')) {
      products++;
      if (!name && typeof o.name === 'string') name = o.name;
      const b = typeof o.brand === 'string' ? o.brand : (o.brand as { name?: unknown } | undefined)?.name;
      if (!brand && typeof b === 'string') brand = b.trim().slice(0, 40);
      for (const img of [o.image].flat()) {
        const u = typeof img === 'string' ? img : (img as { url?: string; contentUrl?: string })?.url ?? (img as { contentUrl?: string })?.contentUrl;
        if (u) images.push(u);
      }
    }
    Object.values(o).forEach((v) => walk(v, depth + 1));
  };
  for (const block of blocks) {
    try {
      walk(JSON.parse(block.replace(/^<script[^>]*>|<\/script>$/gi, '')), 0);
    } catch {
      /* not JSON we understand */
    }
  }
  // A listing names many products' brands; only a single product's brand is the link's.
  return { images, name, brand: products === 1 ? brand : undefined };
}

/** A Google Images result link carries the real picture in ?imgurl=. */
function googleImage(url: URL): { image: string; page: string | null } | null {
  if (!/(^|\.)google\.[a-z.]+$/i.test(url.hostname) || url.pathname !== '/imgres') return null;
  const image = url.searchParams.get('imgurl');
  return image ? { image, page: url.searchParams.get('imgrefurl') } : null;
}

/** Shops serve thumbnails; ask their CDNs for a size worth saving. */
function upscale(u: string): string {
  if (/media-amazon\.com|images-amazon\.com/.test(u)) return u.replace(/\._[^/]+_\.(jpe?g|png|webp)/i, '.$1');
  if (/rukmin[a-z0-9]*\.flixcart\.com/.test(u)) return u.replace(/\/image\/\d+\/\d+\//, '/image/832/832/').replace('{@width}', '832').replace('{@height}', '832').replace('{@quality}', '80');
  if (/i\.pinimg\.com/.test(u)) return u.replace(/\/(236x|474x)\//, '/736x/');
  return u;
}

const JUNK = /(logo|sprite|icon|favicon|placeholder|spacer|blank|pixel|avatar|badge|banner|rating|star[-_]|loader|spinner|payment|checkout|smartbuy|app[-_ ]?store|google[-_ ]?play|1x1|\.svg|\.gif|\/flags?\/)/i;

export interface FoundImage {
  url: string;
  title: string | null;
}

function collectImages(html: string, base: URL, ld: string[]): FoundImage[] {
  const found = new Map<string, { url: string; title: string | null; score: number; order: number }>();
  const add = (raw: string | null | undefined, score: number, title: string | null = null) => {
    if (!raw || raw.startsWith('data:')) return;
    let abs: URL;
    try {
      abs = new URL(upscale(decode(raw.trim())), base);
    } catch {
      return;
    }
    // Resizer URLs (/_next/image?url=…) name the real file in the query.
    const isFile = /\.(jpe?g|png|webp|avif)$/i.test(abs.pathname);
    const file = isFile ? abs.pathname : (abs.searchParams.get('url') ?? abs.pathname + abs.search);
    if (!/^https?:$/.test(abs.protocol) || JUNK.test(file) || (title && /^(banner|logo)$/i.test(title))) return;
    const key = isFile ? abs.origin + abs.pathname : abs.href.replace(/&(w|q|width|height|quality)=\d+/g, '');
    const prev = found.get(key);
    if (prev) {
      prev.score = Math.max(prev.score, score);
      prev.title ??= title;
      return;
    }
    found.set(key, { url: abs.href, title, score, order: found.size });
  };

  ld.forEach((u) => add(u, 100));
  for (const k of ['og:image', 'og:image:secure_url', 'twitter:image']) add(meta(html, k), 80);

  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const attr = (n: string) => new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find(Boolean) ?? null;
    const w = Number(attr('width'));
    const h = Number(attr('height'));
    if ((w && w < 90) || (h && h < 90)) continue;
    const alt = attr('alt');
    const title = alt ? decode(alt).slice(0, 80) : null;
    // The last srcset entry is conventionally the largest.
    const set = (attr('srcset') ?? attr('data-srcset'))?.split(/,\s+/).pop()?.trim().split(/\s+/)[0];
    const src = set ?? attr('data-src') ?? attr('data-old-hires') ?? attr('data-lazy-src') ?? attr('src');
    add(src, title ? 60 : 40, title);
  }

  // Script-rendered shops keep their photos in page data rather than <img> tags.
  const text = html.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  for (const m of text.match(/https?:\/\/[^"'\s<>\\()]+\.(?:jpe?g|webp|png)(?:\?[^"'\s<>\\()]*)?/gi) ?? []) {
    add(m, /assets|image|product|media|cdn/i.test(m) ? 30 : 15);
    if (found.size > 300) break;
  }

  return [...found.values()]
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, 30)
    .map(({ url, title }) => ({ url, title }));
}

const cleanTitle = (raw: string | null | undefined) => (raw ? decode(raw).split(/\s[|–-]\s/)[0].slice(0, 80) || null : null);

/** Accepts what people actually paste: a bare domain, or share text with a link in it. */
function normaliseLink(input: string): URL {
  const t = input.trim();
  const inText = /https?:\/\/[^\s<>"']+/i.exec(t)?.[0];
  try {
    return new URL(inText ?? (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? `https://${t}` : t));
  } catch {
    throw new HttpError(400, 'That is not a valid link.');
  }
}

export interface FoundPage {
  pageUrl: string;
  title: string | null;
  /** The size the link itself is about, if it says. */
  size: string | null;
  brand: string | null;
  images: FoundImage[];
}

/** Step 1: what clothing photos are behind this link? */
export async function findImages(link: string): Promise<FoundPage> {
  if (/^data:image\//i.test(link.trim())) return { pageUrl: 'pasted image', title: null, size: null, brand: null, images: [{ url: link.trim(), title: null }] };
  let start = normaliseLink(link);

  const direct = googleImage(start);
  if (direct) return { pageUrl: direct.page ?? direct.image, title: null, size: sizeFromText(link), brand: null, images: [{ url: direct.image, title: null }] };
  if (/(^|\.)google\.[a-z.]+$/i.test(start.hostname) && start.pathname === '/search') {
    throw new HttpError(422, "Google's results page can't be read. Tap the picture you like, then copy its image address (or open the website it's from) and paste that.");
  }

  const page = await safeGet(start.href, PAGE_MAX, 'text/html,application/xhtml+xml,image/*;q=0.8', true);
  const redirected = googleImage(page.url);
  if (redirected) return { pageUrl: redirected.page ?? redirected.image, title: null, size: sizeFromText(link), brand: null, images: [{ url: redirected.image, title: null }] };
  if (page.type.startsWith('image/')) return { pageUrl: page.url.href, title: null, size: sizeFromText(link), brand: null, images: [{ url: page.url.href, title: null }] };

  const html = page.body.toString('utf8');
  const ld = jsonLdProduct(html);
  const title = cleanTitle(ld.name ?? meta(html, 'og:title') ?? /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]);
  const images = collectImages(html, page.url, ld.images);
  if (!images.length) {
    throw new HttpError(422, "Couldn't find any photos on that page. Copy the photo's image address and paste that, or add it from your gallery.");
  }
  const fullTitle = ld.name ?? meta(html, 'og:title');
  return {
    pageUrl: page.url.href,
    title,
    size: sizeFromText(link, page.url.href, fullTitle),
    brand: ld.brand ?? brandFromText(fullTitle ?? title),
    images,
  };
}

/** The file's real type, from its first bytes (CDNs often mislabel images). */
function sniff(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.subarray(0, 4).toString('hex') === '89504e47') return 'image/png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

/** Step 2: download one chosen photo. */
export async function fetchImage(ref: string): Promise<{ image: Buffer; mimeType: string }> {
  let body: Buffer;
  const data = /^data:image\/[a-z+]+;base64,(.+)$/i.exec(ref.trim());
  if (data) body = Buffer.from(data[1], 'base64');
  else body = (await safeGet(ref, IMAGE_MAX, 'image/webp,image/png,image/jpeg')).body;
  const mimeType = sniff(body);
  if (!mimeType) throw new HttpError(422, "That photo isn't a JPEG, PNG or WebP, so it can't be saved.");
  if (body.length < 2000) throw new HttpError(422, 'That picture is too small to be a garment photo.');
  return { image: body, mimeType };
}
