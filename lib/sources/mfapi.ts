// mfapi.in client. GET /mf/{code} returns meta plus the full NAV history, newest first, dates as DD-MM-YYYY.
// We return the series ascending by date with numeric NAVs, dropping zero or unparseable points.

import { z } from 'zod';
import { fetchJson } from '../http';
import { parseMfDate } from '../dates';
import { arr, text } from '../guards';
import type { FetchLike, NavPoint, Scheme, SchemeMeta } from '../types';

const BASE = 'https://api.mfapi.in/mf';

// Shape checks only where a wrong type would corrupt numbers; text fields are read leniently.
const metaSchema = z.looseObject({
  scheme_code: z.union([z.number(), z.string()]).nullish(),
  scheme_name: z.unknown().optional(),
  fund_house: z.unknown().optional(),
  scheme_category: z.unknown().optional(),
});
const pointSchema = z.looseObject({ date: z.unknown().optional(), nav: z.unknown().optional() });
const schemeResponseSchema = z.looseObject({ meta: metaSchema, data: z.array(z.unknown()) });
const searchRowSchema = z.looseObject({
  schemeCode: z.unknown().optional(),
  schemeName: z.unknown().optional(),
});

function normaliseMeta(meta: z.infer<typeof metaSchema>, code: number | string): SchemeMeta {
  return {
    code: Number(meta.scheme_code ?? code),
    name: text(meta.scheme_name) || '',
    fundHouse: text(meta.fund_house) || '',
    category: text(meta.scheme_category) || '',
  };
}

function normaliseSeries(data: readonly unknown[]): NavPoint[] {
  const byDate = new Map<string, number>();
  for (const raw of data) {
    const p = pointSchema.safeParse(raw);
    if (!p.success) continue;
    const d = parseMfDate(text(p.data.date));
    const nav = Number(p.data.nav);
    if (d && Number.isFinite(nav) && nav > 0) byDate.set(d, nav);
  }
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, nav]) => ({ d, nav }));
}

/** Validate one mfapi scheme response. Throws when meta or the data array is missing. */
export function parseSchemeResponse(json: unknown, code: number | string): Scheme {
  const parsed = schemeResponseSchema.safeParse(json);
  if (!parsed.success) throw new Error(`mfapi: no data for scheme ${code}`);
  return { meta: normaliseMeta(parsed.data.meta, code), series: normaliseSeries(parsed.data.data) };
}

function checkCode(code: number | string): string {
  const c = String(code).trim();
  if (!/^\d{3,7}$/.test(c)) throw new Error(`Invalid scheme code: ${code}`);
  return c;
}

export async function getScheme(
  code: number | string,
  { fetchImpl }: { fetchImpl?: FetchLike | undefined } = {},
): Promise<Scheme> {
  const c = checkCode(code);
  const json = await fetchJson(`${BASE}/${c}`, { fetchImpl });
  const out = parseSchemeResponse(json, c);
  if (out.series.length === 0) throw new Error(`mfapi: scheme ${c} has no NAV history`);
  return out;
}

export interface LatestNav {
  meta: SchemeMeta;
  d: string;
  nav: number;
}

export async function getLatest(
  code: number | string,
  { fetchImpl }: { fetchImpl?: FetchLike | undefined } = {},
): Promise<LatestNav> {
  const c = checkCode(code);
  const json = await fetchJson(`${BASE}/${c}/latest`, { fetchImpl });
  const out = parseSchemeResponse(json, c);
  const last = out.series[out.series.length - 1];
  if (!last) throw new Error(`mfapi: scheme ${c} has no latest NAV`);
  return { meta: out.meta, d: last.d, nav: last.nav };
}

export async function search(
  q: string | null | undefined,
  { fetchImpl }: { fetchImpl?: FetchLike | undefined } = {},
): Promise<{ code: number; name: string }[]> {
  const json = await fetchJson(`${BASE}/search?q=${encodeURIComponent(q || '')}`, { fetchImpl });
  return arr(json).flatMap((r) => {
    const p = searchRowSchema.safeParse(r);
    return p.success ? [{ code: Number(p.data.schemeCode), name: text(p.data.schemeName) }] : [];
  });
}
