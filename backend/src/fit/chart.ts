/**
 * A brand's own size chart, read from pasted text (or, via Claude, from a
 * screenshot). With the real numbers there is no guessing across brands.
 * Everything is kept in inches.
 */
import { parseSize } from './size.js';

export interface ChartRow {
  size: string;
  chest?: number;
  waist?: number;
}

export interface SizeChart {
  /** Whether the numbers are the body the size is for, or the garment itself. */
  basis: 'body' | 'garment';
  rows: ChartRow[];
}

export const basisOf = (text: string): SizeChart['basis'] =>
  /\b(garment|product|clothing|apparel) (measurement|dimension)s?\b/i.test(text) && !/\bbody measurement|\bto fit\b/i.test(text) ? 'garment' : 'body';

const isSize = (s: string) => Boolean(parseSize(s, 'top') ?? parseSize(s, 'bottom'));

/** "38", "38-40", "96.5" → one number. */
function number(cell: string): number | null {
  const m = /^(\d{1,3}(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d{1,3}(?:\.\d+)?))?$/.exec(cell.trim());
  if (!m) return null;
  return m[2] ? (Number(m[1]) + Number(m[2])) / 2 : Number(m[1]);
}

/** Keeps only believable rows, converting centimetres. */
export function tidyChart(rows: ChartRow[], unit: 'in' | 'cm', basis: SizeChart['basis']): SizeChart | null {
  const inch = (v: number | undefined, min: number, max: number) => {
    if (!v) return undefined;
    const x = Math.round((unit === 'cm' ? v / 2.54 : v) * 10) / 10;
    return x >= min && x <= max ? x : undefined;
  };
  const seen = new Set<string>();
  const out: ChartRow[] = [];
  for (const r of rows.slice(0, 20)) {
    const size = String(r.size ?? '').trim().slice(0, 12);
    const chest = inch(r.chest, 24, 70);
    const waist = inch(r.waist, 20, 62);
    if (!size || !isSize(size) || seen.has(size.toUpperCase()) || (!chest && !waist)) continue;
    seen.add(size.toUpperCase());
    out.push({ size, ...(chest ? { chest } : {}), ...(waist ? { waist } : {}) });
  }
  return out.length >= 2 ? { basis, rows: out } : null;
}

const COLUMN = /\b(size|chest|bust|waist|shoulder|length|hips?|sleeve|inseam|neck|thigh)\b/gi;
const kind = (word: string) => (/chest|bust/i.test(word) ? 'chest' : /waist/i.test(word) ? 'waist' : /size/i.test(word) ? 'size' : 'other');
const cells = (line: string) => line.replace(/(\d)\s*(-|–|to)\s*(\d)/g, '$1-$3').split(/\t|\||,|;|:|\s+/).map((c) => c.replace(/["”]|cms?$|in(ches)?$/gi, '').trim()).filter(Boolean);

export function parseChart(text: string): SizeChart | null {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 60);
  if (!lines.length) return null;
  const numbers = (text.match(/\d{2,3}(\.\d+)?/g) ?? []).map(Number);
  const unit: 'in' | 'cm' = /\bcms?\b|centimet/i.test(text) && !/\binch(es)?\b/i.test(text) ? 'cm' : !/\binch/i.test(text) && numbers.filter((n) => n > 70).length > numbers.length / 2 ? 'cm' : 'in';
  const basis = basisOf(text);

  // 1. One line per size, under a header: "Size  Chest  Waist".
  for (let h = 0; h < lines.length; h++) {
    const columns = [...lines[h].replace(/\(.*?\)/g, ' ').matchAll(COLUMN)].map((m) => kind(m[1]));
    const measures = columns.filter((c) => c !== 'size');
    if (!measures.some((c) => c === 'chest' || c === 'waist') || /\d{2}/.test(lines[h])) continue;
    const rows: ChartRow[] = [];
    for (const line of lines.slice(h + 1)) {
      const [size, ...rest] = cells(line);
      if (!size) continue;
      const values = rest.map(number).filter((v): v is number => v !== null).slice(-measures.length);
      const row: ChartRow = { size };
      measures.forEach((c, i) => {
        if ((c === 'chest' || c === 'waist') && values[i] !== undefined) row[c] = values[i];
      });
      rows.push(row);
    }
    const chart = tidyChart(rows, unit, basis);
    if (chart) return chart;
  }

  // 2. Sizes across the top: "Size S M L" then "Chest 38 40 42".
  const header = lines.find((l) => /^size\b/i.test(l) && cells(l).slice(1).filter(isSize).length >= 2);
  if (header) {
    const sizes = cells(header).slice(1).filter(isSize);
    const rows: ChartRow[] = sizes.map((size) => ({ size }));
    for (const line of lines) {
      const m = /\b(chest|bust|waist)\b/i.exec(line);
      if (!m) continue;
      const values = cells(line.replace(/\(.*?\)/g, ' ')).map(number).filter((v): v is number => v !== null).slice(-sizes.length);
      if (values.length === sizes.length) rows.forEach((r, i) => (r[kind(m[1]) as 'chest' | 'waist'] = values[i]));
    }
    const chart = tidyChart(rows, unit, basis);
    if (chart) return chart;
  }

  // 3. Spelled out: "M - chest 40, waist 34".
  const rows: ChartRow[] = [];
  for (const line of lines) {
    const size = /^(?:size\s*)?([A-Za-z0-9]{1,4})\b/i.exec(line)?.[1];
    const chest = /\b(?:chest|bust)\D{0,8}(\d{2,3}(?:\.\d+)?)/i.exec(line)?.[1];
    const waist = /\bwaist\D{0,8}(\d{2,3}(?:\.\d+)?)/i.exec(line)?.[1];
    if (size && (chest || waist)) rows.push({ size, chest: chest ? Number(chest) : undefined, waist: waist ? Number(waist) : undefined });
  }
  return tidyChart(rows, unit, basis);
}

/** The row for a size however it is written ("Large" finds "L"). */
export function rowFor(chart: SizeChart, label: string): ChartRow | undefined {
  const key = (s: string) => {
    const p = parseSize(s, 'top') ?? parseSize(s, 'bottom');
    if (!p) return s.trim().toLowerCase();
    return p.kind === 'letter' ? `l${p.rank}` : 'value' in p ? `${p.kind}${p.value}` : p.label.toLowerCase();
  };
  const wanted = key(label);
  return chart.rows.find((r) => key(r.size) === wanted);
}
