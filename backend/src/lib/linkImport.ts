/**
 * Reads a shop's product page and pulls out the product photo and title, from
 * the metadata shops publish for link previews (Open Graph, Twitter cards,
 * JSON-LD Product). Fetching URLs a user typed is an SSRF risk, so only public
 * http(s) hosts are allowed, every redirect hop is re-checked, and sizes and
 * times are capped.
 */
import { lookup } from 'node:dns/promises';
import net from 'node:net';

import { HttpError } from './http.js';

const PAGE_MAX = 3 * 1024 * 1024;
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
async function safeGet(raw: string, maxBytes: number, accept: string): Promise<{ url: URL; type: string; body: Buffer }> {
  let url = new URL(raw);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en-IN,en;q=0.9' },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location')!, url);
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw new HttpError(422, `${url.hostname} doesn't let apps read its pages. Save the product photo and add it with "from gallery" instead.`);
    }
    if (!res.ok) throw new HttpError(422, `${url.hostname} answered ${res.status} for that link.`);
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > maxBytes) throw new HttpError(413, 'That file is too large to import.');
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
          throw new HttpError(413, 'That file is too large to import.');
        }
        chunks.push(Buffer.from(value));
      }
    }
    return { url, type: (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase(), body: Buffer.concat(chunks) };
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

function jsonLdProduct(html: string): { image?: string; name?: string } {
  const blocks = html.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) ?? [];
  for (const block of blocks) {
    try {
      const json = JSON.parse(block.replace(/^<script[^>]*>|<\/script>$/gi, ''));
      const nodes: unknown[] = Array.isArray(json) ? json : json['@graph'] ?? [json];
      for (const n of nodes as Record<string, unknown>[]) {
        if (!n || !String(n['@type'] ?? '').toLowerCase().includes('product')) continue;
        const img = n.image;
        const image = typeof img === 'string' ? img : Array.isArray(img) ? (typeof img[0] === 'string' ? img[0] : (img[0] as { url?: string })?.url) : (img as { url?: string })?.url;
        return { image: image ?? undefined, name: typeof n.name === 'string' ? n.name : undefined };
      }
    } catch {
      /* not JSON we understand */
    }
  }
  return {};
}

export interface ImportedProduct {
  pageUrl: string;
  title: string | null;
  image: Buffer;
  mimeType: string;
}

export async function importProduct(link: string): Promise<ImportedProduct> {
  let start: URL;
  try {
    start = new URL(link.trim());
  } catch {
    throw new HttpError(400, 'That is not a valid link.');
  }

  const page = await safeGet(start.href, PAGE_MAX, 'text/html,application/xhtml+xml,image/*;q=0.8');
  // A direct link to a picture is fine too.
  if (page.type.startsWith('image/')) {
    return { pageUrl: page.url.href, title: null, image: page.body, mimeType: page.type };
  }
  const html = page.body.toString('utf8');
  const ld = jsonLdProduct(html);
  const imageRef = ld.image ?? meta(html, 'og:image') ?? meta(html, 'og:image:secure_url') ?? meta(html, 'twitter:image');
  if (!imageRef) {
    throw new HttpError(422, "Couldn't find a product photo on that page. Save the photo and add it with \"from gallery\" instead.");
  }
  const rawTitle = ld.name ?? meta(html, 'og:title') ?? /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1] ?? null;
  const title = rawTitle ? decode(rawTitle).split(/\s[|–-]\s/)[0].slice(0, 80) : null;

  const img = await safeGet(new URL(imageRef, page.url).href, IMAGE_MAX, 'image/avif,image/webp,image/png,image/jpeg,image/*');
  const mimeType = img.type === 'image/jpg' ? 'image/jpeg' : img.type;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    throw new HttpError(422, `The product photo is ${img.type || 'an unknown format'}; only JPEG, PNG and WebP can be saved.`);
  }
  return { pageUrl: page.url.href, title, image: img.body, mimeType };
}
