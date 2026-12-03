import { tidyChart, type ChartRow, type SizeChart } from '../fit/chart.js';
import { generateJson } from '../lib/claude.js';
import { HttpError } from '../lib/http.js';

const SCHEMA = {
  type: 'object',
  properties: {
    unit: { type: 'string', enum: ['in', 'cm'] },
    basis: { type: 'string', enum: ['body', 'garment'], description: 'garment if the chart gives the garment’s own measurements' },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: { size: { type: 'string' }, chest: { type: 'number', description: '0 if not shown' }, waist: { type: 'number', description: '0 if not shown' } },
        required: ['size', 'chest', 'waist'],
      },
    },
  },
  required: ['unit', 'basis', 'rows'],
};

/** Reads a screenshot of a size chart. Only numbers printed in it. */
export async function readChartPhoto(base64: string, mimeType: string): Promise<SizeChart | null> {
  try {
    const r = await generateJson<{ unit: 'in' | 'cm'; basis: 'body' | 'garment'; rows: ChartRow[] }>({
      system: 'You transcribe clothing size charts. Copy only numbers printed in the picture; never estimate or fill gaps. If it is not a size chart, return no rows. For a range such as 38-40 give the middle.',
      schema: SCHEMA,
      image: { base64, mimeType },
      prompt: 'Transcribe the size chart: each size with its chest (or bust) and waist.',
    });
    return tidyChart(r.rows ?? [], r.unit, r.basis);
  } catch (err) {
    console.error('[chart] read failed:', err instanceof Error ? err.message : err);
    throw new HttpError(502, "Couldn't read that screenshot just now. Paste the chart as text instead.");
  }
}
