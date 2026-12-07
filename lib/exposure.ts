// Portfolio exposure helpers (decision support). Exposure is lagged: every figure carries the date the
// fund disclosed it. Nothing is estimated; a fund with no rows simply has no exposure.

import { daysBetween } from './dates';
import { firstNonZero, orZero } from './guards';
import type { ExposureKind, ExposureLike, ExposureRow, Staleness } from './types';

export const FRESH_DAYS = 35;
export const AGING_DAYS = 60;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const COLUMNS = ['scheme_code', 'as_of', 'kind', 'name', 'sector', 'weight', 'source_url'] as const;
const REQUIRED = ['scheme_code', 'as_of', 'kind', 'name', 'weight'] as const;

type Column = (typeof COLUMNS)[number];

const round2 = (x: number): number => Math.round(x * 100) / 100;
const normName = (s: string | null | undefined): string =>
  (s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Age of a disclosure in days and its level: fresh <= 35, aging <= 60, stale beyond (or undated). */
export function staleness(asOf: string | null | undefined, today: string | null | undefined): Staleness {
  if (!asOf || !today || !ISO.test(asOf) || !ISO.test(today)) return { age_days: null, level: 'stale' };
  const age = daysBetween(asOf, today);
  return { age_days: age, level: age <= FRESH_DAYS ? 'fresh' : age <= AGING_DAYS ? 'aging' : 'stale' };
}

/** Latest as_of per scheme and kind; rows of older disclosures are ignored. */
function latestRows<R extends ExposureLike>(rows: readonly R[] | null | undefined): R[] {
  const best = new Map<string, string>();
  for (const r of rows ?? []) {
    const k = `${r.scheme_code}|${r.kind}`;
    const cur = best.get(k);
    if (cur === undefined || r.as_of > cur) best.set(k, r.as_of);
  }
  return (rows ?? []).filter((r) => r.as_of === best.get(`${r.scheme_code}|${r.kind}`));
}

export interface SectorExposure {
  sector: string;
  weight: number;
  byFund: { scheme_code: number; weight: number }[];
}

export interface OverlapHolding {
  name: string;
  funds: { scheme_code: number; weight: number }[];
}

export interface Disclosure extends Staleness {
  scheme_code: number;
  as_of: string;
  sector_as_of: string | null;
  holding_as_of: string | null;
}

export interface LookThrough {
  sectors: SectorExposure[];
  overlap: OverlapHolding[];
  disclosure: Disclosure[];
}

/**
 * Combine per-fund exposure into one portfolio view.
 * weightsByScheme (optional, any positive numbers such as SIP amounts) is normalised over the funds named
 * in it; funds without exposure rows contribute nothing, so sector totals can be below 100. Without it
 * every fund that has rows counts equally.
 * Sector weights come from kind 'sector' rows; when a fund has none they are summed from its holdings
 * that carry a sector. byFund weights are the fund's own disclosed percent.
 * Third argument { today } (YYYY-MM-DD, default the server date) is only used for disclosure ages.
 */
export function lookThrough(
  exposureRows: readonly ExposureLike[] | null | undefined,
  weightsByScheme?: Readonly<Record<string, number | string | null | undefined>> | null,
  { today = new Date().toISOString().slice(0, 10) }: { today?: string } = {},
): LookThrough {
  const rows = latestRows(exposureRows);
  const schemes = [...new Set(rows.map((r) => Number(r.scheme_code)))].sort((a, b) => a - b);
  const given = weightsByScheme ?? null;
  const pool = given ? Object.keys(given).map(Number) : schemes;
  const raw = (c: number): number => (given ? Math.max(0, orZero(Number(given[String(c)]))) : 1);
  const total = pool.reduce((s, c) => s + raw(c), 0);
  const share = (c: number): number => (total > 0 && pool.includes(c) ? raw(c) / total : 0);

  const sectorMap = new Map<string, SectorExposure>();
  const add = (c: number, name: string, w: number): void => {
    const k = normName(name);
    let e = sectorMap.get(k);
    if (!e) {
      e = { sector: name.trim(), weight: 0, byFund: [] };
      sectorMap.set(k, e);
    }
    e.weight += share(c) * w;
    e.byFund.push({ scheme_code: c, weight: round2(w) });
  };
  for (const c of schemes) {
    const mine = rows.filter((r) => Number(r.scheme_code) === c);
    const sectorRows = mine.filter((r) => r.kind === 'sector');
    if (sectorRows.length > 0) {
      const merged = new Map<string, number>();
      for (const r of sectorRows)
        merged.set(normName(r.name), (merged.get(normName(r.name)) ?? 0) + r.weight);
      for (const [k, w] of merged) {
        const first = sectorRows.find((r) => normName(r.name) === k);
        if (first) add(c, first.name, w);
      }
    } else {
      const bySector = new Map<string, { name: string; w: number }>();
      for (const r of mine) {
        if (r.kind !== 'holding' || !r.sector) continue;
        const k = normName(r.sector);
        const e = bySector.get(k) ?? { name: r.sector, w: 0 };
        e.w += r.weight;
        bySector.set(k, e);
      }
      for (const e of bySector.values()) add(c, e.name, e.w);
    }
  }
  const sectors = [...sectorMap.values()]
    .map((e) => ({ sector: e.sector, weight: round2(e.weight), byFund: e.byFund }))
    .sort((a, b) => firstNonZero(b.weight - a.weight, a.sector < b.sector ? -1 : 1));

  const holdingMap = new Map<string, { name: string; funds: Map<number, number> }>();
  for (const r of rows) {
    if (r.kind !== 'holding') continue;
    const k = normName(r.name);
    let h = holdingMap.get(k);
    if (!h) {
      h = { name: r.name.trim(), funds: new Map() };
      holdingMap.set(k, h);
    }
    const code = Number(r.scheme_code);
    h.funds.set(code, (h.funds.get(code) ?? 0) + r.weight);
  }
  const overlap = [...holdingMap.values()]
    .filter((h) => h.funds.size >= 2)
    .map((h) => ({
      name: h.name,
      funds: [...h.funds].map(([scheme_code, weight]) => ({ scheme_code, weight: round2(weight) })),
    }))
    .sort((a, b) =>
      firstNonZero(
        b.funds.reduce((s, f) => s + f.weight, 0) - a.funds.reduce((s, f) => s + f.weight, 0),
        a.name < b.name ? -1 : 1,
      ),
    );

  const disclosure = schemes.map((c) => {
    const mine = rows.filter((r) => Number(r.scheme_code) === c);
    const asOf = mine.reduce((m, r) => (r.as_of > m ? r.as_of : m), '');
    const sectorAsOf = mine.find((r) => r.kind === 'sector')?.as_of || null;
    const holdingAsOf = mine.find((r) => r.kind === 'holding')?.as_of || null;
    return {
      scheme_code: c,
      as_of: asOf,
      ...staleness(asOf, today),
      sector_as_of: sectorAsOf,
      holding_as_of: holdingAsOf,
    };
  });
  return { sectors, overlap, disclosure };
}

// ---------------------------------------------------------------- CSV import

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

export interface CsvError {
  line: number;
  message: string;
}

export interface ParsedExposure {
  rows: ExposureRow[];
  errors: CsvError[];
}

/**
 * Parse Meera's CSV import. Columns: scheme_code,as_of,kind,name,sector,weight,source_url (sector and
 * source_url optional). A bad row is reported and skipped; nothing is guessed, so a missing date or
 * weight rejects the row. Returns { rows, errors: [{ line, message }] }.
 */
export function parseExposureCsv(text: string | null | undefined): ParsedExposure {
  const rows: ExposureRow[] = [];
  const errors: CsvError[] = [];
  const lines = (text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  let header: string[] | null = null;
  let headerLine = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? '';
    if (!l.trim()) continue;
    header = splitCsvLine(l).map((h) => h.toLowerCase());
    headerLine = i + 1;
    break;
  }
  if (!header) return { rows, errors: [{ line: 0, message: 'The file is empty.' }] };
  const head = header;
  const missing = REQUIRED.filter((c) => !head.includes(c));
  if (missing.length > 0)
    return { rows, errors: [{ line: headerLine, message: `Missing column(s): ${missing.join(', ')}.` }] };
  const idx = new Map<Column, number>(COLUMNS.map((c) => [c, head.indexOf(c)]));
  const seen = new Set<string>();
  for (let i = headerLine; i < lines.length; i++) {
    const l = lines[i] ?? '';
    if (!l.trim()) continue;
    const line = i + 1;
    const cells = splitCsvLine(l);
    const get = (c: Column): string => {
      const at = idx.get(c) ?? -1;
      return at >= 0 ? cells[at] || '' : '';
    };
    const fail = (message: string): void => {
      errors.push({ line, message });
    };
    const code = get('scheme_code');
    if (!/^\d+$/.test(code)) {
      fail('scheme_code must be a whole number.');
      continue;
    }
    const asOf = get('as_of');
    if (!asOf) {
      fail('as_of (disclosure date) is missing.');
      continue;
    }
    if (!ISO.test(asOf) || Number.isNaN(Date.parse(`${asOf}T00:00:00Z`))) {
      fail(`as_of "${asOf}" must be a real date as YYYY-MM-DD.`);
      continue;
    }
    const kindRaw = get('kind').toLowerCase();
    if (kindRaw !== 'sector' && kindRaw !== 'holding') {
      fail('kind must be sector or holding.');
      continue;
    }
    const kind: ExposureKind = kindRaw;
    const name = get('name');
    if (!name) {
      fail('name is missing.');
      continue;
    }
    const wRaw = get('weight').replace(/%$/, '').trim();
    if (!wRaw) {
      fail('weight is missing.');
      continue;
    }
    const weight = Number(wRaw);
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
      fail(`weight "${get('weight')}" must be a percent between 0 and 100.`);
      continue;
    }
    const key = `${code}|${asOf}|${kind}|${normName(name)}`;
    if (seen.has(key)) {
      fail('Duplicate of an earlier row (same fund, date, kind and name).');
      continue;
    }
    seen.add(key);
    rows.push({
      scheme_code: Number(code),
      as_of: asOf,
      kind,
      name,
      sector: kind === 'sector' ? null : get('sector') || null,
      weight,
      source_url: get('source_url') || null,
    });
  }
  return { rows, errors };
}

/** Namespace default export for the JavaScript app, which imports this module as a default. */
const exposureModule = { staleness, lookThrough, parseExposureCsv, FRESH_DAYS, AGING_DAYS };
export default exposureModule;
