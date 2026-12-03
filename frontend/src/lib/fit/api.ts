import { api } from '@/api/client';
import type { Fit } from '@/api/types';
import type { Garment } from '@/mirror/protocol';

export const checkFit = async (itemIds: string[]) =>
  (await api.post<{ results: Fit[] }>('/api/fit/check', { itemIds: itemIds.slice(0, 8) })).results;

export const checkDescribedFit = async (g: { name: string; category: string; sizeLabel?: string; brand?: string }) =>
  (await api.post<{ results: Fit[] }>('/api/fit/check', g)).results[0];

/** Marks garments that might not fit. A failed check never stops a try-on. */
export async function withFitWarnings(garments: Garment[]): Promise<{ garments: Garment[]; warnings: string[]; unsized: string[] }> {
  const ids = garments.map((g) => g.id).filter(Boolean) as string[];
  const results = ids.length ? await checkFit(ids).catch(() => []) : [];
  const warnings: string[] = [];
  const unsized: string[] = [];
  const marked = garments.map((g) => {
    const fit = results.find((r) => r.itemId === g.id);
    if (fit?.status === 'need_size') unsized.push(g.name);
    if (fit?.status !== 'warning') return g;
    const warning = `${g.name}: ${fit.title}`.slice(0, 300);
    warnings.push(`${g.name}: ${fit.title}. ${fit.message}`);
    return { ...g, warning };
  });
  return { garments: marked, warnings, unsized };
}
