#!/usr/bin/env node
// Load real portfolio disclosures for the seed funds into the exposure table. Only rows read from a
// published AMC disclosure are written, each with its disclosure date and source_url. A fund whose
// source cannot be read reliably is left empty and the reason is printed; nothing is estimated.
// Usage: npx tsx scripts/seed-exposure.ts [--dry-run] [--file <scheme_code>=<workbook url>] ...
//
// What is covered today (probed 2026-10-16):
//   Nippon India Small Cap  monthly portfolio workbook on mf.nipponindiaim.com (found and parsed here)
//   HDFC Mid Cap, HDFC Short Term  hdfcfund.com lists its monthly workbooks only once page script has run, so
//                          the file link is passed in with --file (copy it from the monthly portfolio page);
//                          files.hdfcfund.com serves the workbook itself to a plain request. Parsed here.
//   Franklin US Opportunities FoF  one workbook for all schemes under Reports > Monthly Portfolio Disclosure
//                          on franklintempletonindia.com (script-rendered, so the link is passed with --file).
//                          The fund holds a single overseas fund; that one line is what the disclosure shows.
//   UTI Nifty 50 Index  utimf.com's scheme-wise form resolves to a fixed file name on its CDN
//                          (monthly-schemewise/NI_<Month>_<Year>.xlsx), so the newest month is found directly.
// For those funds use the CSV import on the exposure page with the AMC's own factsheet.

import zlib from 'zlib';
import { loadEnv } from './_env';
import { createStore } from '../lib/store';
import { errorMessage } from '../lib/guards';

const NIPPON_PAGE =
  'https://mf.nipponindiaim.com/investor-service/downloads/factsheet-portfolio-and-other-disclosures';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MONTHS: readonly string[] = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

// ---------------------------------------------------------------- minimal xlsx reader (zip + xml)

/** Read every entry of a zip held in a Buffer. Supports stored (0) and deflate (8). Returns Map name -> () => Buffer. */
export function readZip(buf: Buffer): Map<string, () => Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map<string, () => Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    files.set(name, () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return zlib.inflateRawSync(data);
      throw new Error(`zip method ${method} not supported`);
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const decode = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');

export function sharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    decode([...(m[1] ?? '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1] ?? '').join('')),
  );
}

export type SheetRow = Record<string, string>;

/** Sheet XML -> array of rows, each { col letter: value }. Numbers stay as strings. */
export function sheetRows(xml: string, strings: readonly string[]): SheetRow[] {
  const rows: SheetRow[] = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: SheetRow = {};
    for (const c of (r[1] ?? '').matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, col = '', attrs = '', body] = c;
      if (!body) continue;
      let val: string | null | undefined = null;
      const v = /<v>([\s\S]*?)<\/v>/.exec(body);
      if (v) val = attrs.includes('t="s"') ? strings[Number(v[1])] : decode(v[1] ?? '');
      else {
        const is = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/.exec(body);
        if (is) val = decode(is[1] ?? '');
      }
      if (val != null && val.trim() !== '') row[col] = val.trim();
    }
    if (Object.keys(row).length > 0) rows.push(row);
  }
  return rows;
}

export interface Sheet {
  name: string;
  rows: () => SheetRow[];
}

/** Open a workbook buffer: [{ name, rows() }] in workbook order. */
export function openWorkbook(buf: Buffer): Sheet[] {
  const z = readZip(buf);
  const text = (n: string): string | null => {
    const entry = z.get(n);
    return entry ? entry().toString('utf8') : null;
  };
  const strings = sharedStrings(text('xl/sharedStrings.xml'));
  const rels = new Map(
    [...(text('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => {
      const id = /Id="([^"]*)"/.exec(m[1] ?? '');
      const t = /Target="([^"]*)"/.exec(m[1] ?? '');
      return [id?.[1], t?.[1]];
    }),
  );
  const sheets: Sheet[] = [];
  for (const m of (text('xl/workbook.xml') || '').matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = /name="([^"]*)"/.exec(m[1] ?? '');
    const rid = /r:id="([^"]*)"/.exec(m[1] ?? '');
    const target = rid ? rels.get(rid[1]) : undefined;
    if (!name || !target) continue;
    const file = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    sheets.push({ name: decode(name[1] ?? ''), rows: () => sheetRows(text(file) || '', strings) });
  }
  return sheets;
}

// ---------------------------------------------------------------- Nippon monthly portfolio

export function parseStatementDate(rows: readonly SheetRow[]): string | null {
  for (const r of rows.slice(0, 6)) {
    for (const v of Object.values(r)) {
      const m = /as on\s+([A-Za-z]+)\s+(\d{1,2})\s*,\s*(\d{4})/i.exec(v);
      if (!m) continue;
      const mi = MONTHS.indexOf((m[1] ?? '').toLowerCase());
      if (mi < 0) continue;
      return `${m[3] ?? ''}-${String(mi + 1).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`;
    }
  }
  return null;
}

export interface Holding {
  name: string;
  sector: string;
  weight: number;
}

export type NipponSheet = { as_of: string; rows: Holding[]; error?: undefined } | { error: string };

/**
 * Equity holdings of one scheme sheet: rows with an ISIN, a name, an industry and a % to NAV.
 * Returns { as_of, rows: [{ name, sector, weight }] } or { error }.
 */
export function parseNipponSheet(rows: readonly SheetRow[]): NipponSheet {
  const asOf = parseStatementDate(rows);
  if (!asOf) return { error: 'statement date not found in the sheet' };
  const head = rows.find((r) => /isin/i.test(r.B || '') && /% to nav/i.test(r.G || ''));
  if (!head) return { error: 'column header (ISIN ... % to NAV) not found' };
  const out: { name: string; sector: string; raw: number }[] = [];
  for (const r of rows.slice(rows.indexOf(head) + 1)) {
    if (!/^IN[A-Z0-9]{10}$/.test(r.B || '') || !r.C || !r.D) continue;
    const g = Number(r.G);
    if (!Number.isFinite(g)) continue;
    out.push({ name: r.C, sector: r.D, raw: g });
  }
  if (out.length === 0) return { error: 'no equity holdings recognised' };
  // The workbook stores % to NAV as a fraction (0.0188 = 1.88%).
  const sum = out.reduce((s, h) => s + h.raw, 0);
  const scale = sum <= 1.5 ? 100 : 1;
  const holdings = out.map((h) => ({
    name: h.name,
    sector: h.sector,
    weight: Math.round(h.raw * scale * 100) / 100,
  }));
  const total = holdings.reduce((s, h) => s + h.weight, 0);
  if (total > 100.5) return { error: `weights add to ${total.toFixed(2)}, refusing to load` };
  return { as_of: asOf, rows: holdings };
}

// ---------------------------------------------------------------- HDFC monthly portfolio

/** "Portfolio as on 30-Sep-2026" in the first rows -> 2026-09-30. */
export function parseHdfcDate(rows: readonly SheetRow[]): string | null {
  for (const r of rows.slice(0, 6)) {
    for (const v of Object.values(r)) {
      const m = /as on\s+(\d{1,2})-([A-Za-z]{3})[a-z]*-(\d{4})/i.exec(v);
      if (!m) continue;
      const mi = MONTHS.findIndex((x) => x.startsWith((m[2] ?? '').toLowerCase()));
      if (mi < 0) continue;
      return `${m[3] ?? ''}-${String(mi + 1).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
    }
  }
  return null;
}

/**
 * Holdings of one HDFC scheme sheet: rows with an ISIN (B), a name (D), an industry or, for debt, a credit
 * rating (E) and a % to NAV (H, already a percent). Cash lines without an ISIN (TREPS, net current assets)
 * are left out, so the weights add to less than 100. Returns { as_of, rows } or { error }.
 */
export function parseHdfcSheet(rows: readonly SheetRow[]): NipponSheet {
  const asOf = parseHdfcDate(rows);
  if (!asOf) return { error: 'statement date not found in the sheet' };
  const head = rows.find(
    (r) => /isin/i.test(r.B || '') && /% to nav/i.test(r.H || '') && /name/i.test(r.D || ''),
  );
  if (!head) return { error: 'column header (ISIN, Name Of the Instrument, % to NAV) not found' };
  const found: (Holding & { isin: string })[] = [];
  for (const r of rows.slice(rows.indexOf(head) + 1)) {
    const isin = (r.B || '').trim();
    if (!/^IN[A-Z0-9]{10}$/.test(isin) || !r.D || !r.E) continue;
    const w = Number(r.H);
    if (!Number.isFinite(w) || w < 0) continue;
    found.push({ isin, name: r.D.trim(), sector: r.E.trim(), weight: Math.round(w * 100) / 100 });
  }
  // A debt fund often holds several bonds of one issuer under the same name; the ISIN tells them apart, so
  // each keeps its own row instead of one overwriting another.
  const count = new Map<string, number>();
  for (const h of found) count.set(h.name, (count.get(h.name) ?? 0) + 1);
  const holdings: Holding[] = found.map(({ isin, ...h }) =>
    (count.get(h.name) ?? 0) > 1 ? { ...h, name: `${h.name} (${isin})` } : h,
  );
  if (holdings.length === 0) return { error: 'no holdings recognised' };
  const total = holdings.reduce((s, h) => s + h.weight, 0);
  if (total > 100.5) return { error: `weights add to ${total.toFixed(2)}, refusing to load` };
  return { as_of: asOf, rows: holdings };
}

/** One HDFC monthly workbook, from the file link on hdfcfund.com's monthly portfolio page. */
export async function hdfcWorkbook({
  url,
  fund,
  fetchImpl = globalThis.fetch,
  log = () => undefined,
}: {
  url: string;
  fund: RegExp;
  fetchImpl?: BinaryFetch;
  log?: (m: string) => void;
}): Promise<NipponResult> {
  if (!url.startsWith('https://files.hdfcfund.com/')) throw new Error('expected a files.hdfcfund.com link');
  log(`  GET ${url}`);
  const wb = openWorkbook(await fetchBuf(url, fetchImpl));
  const sheet = findSheet(wb, fund);
  if (!sheet) throw new Error('scheme sheet not found in the workbook');
  const parsed = parseHdfcSheet(sheet.rows);
  if (parsed.error !== undefined) throw new Error(parsed.error);
  return { source_url: url.split('?')[0] ?? url, sheet: sheet.name, as_of: parsed.as_of, rows: parsed.rows };
}

// ---------------------------------------------------------------- Franklin Templeton monthly portfolio

/**
 * One scheme sheet of Franklin's all-schemes workbook: "Portfolio Statement as on September 30, 2026", a
 * header (ISIN Number, Name of the Instrument, ..., % to Net Assets), category lines with no ISIN, then
 * holdings. Each holding takes the category line above it as its sector. Stops at "Net Assets".
 */
export function parseFranklinSheet(rows: readonly SheetRow[]): NipponSheet {
  const asOf = parseStatementDate(rows);
  if (!asOf) return { error: 'statement date not found in the sheet' };
  const head = rows.find((r) => /isin/i.test(r.A || '') && /% to net assets/i.test(r.E || ''));
  if (!head) return { error: 'column header (ISIN Number ... % to Net Assets) not found' };
  const holdings: Holding[] = [];
  let category = '';
  for (const r of rows.slice(rows.indexOf(head) + 1)) {
    const a = (r.A || '').trim();
    if (/^net assets$/i.test(a)) break;
    if (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(a)) {
      const w = Number(r.E);
      if (!r.B || !Number.isFinite(w) || w < 0) continue;
      holdings.push({
        name: r.B.trim(),
        sector: category || 'Unclassified',
        weight: Math.round(w * 100) / 100,
      });
    } else if (a && !r.E && !/total/i.test(a)) category = a;
  }
  if (holdings.length === 0) return { error: 'no holdings recognised' };
  const total = holdings.reduce((s, h) => s + h.weight, 0);
  if (total > 100.5) return { error: `weights add to ${total.toFixed(2)}, refusing to load` };
  return { as_of: asOf, rows: holdings };
}

/** One scheme from Franklin's all-schemes monthly workbook. */
export async function franklinWorkbook({
  url,
  fund,
  fetchImpl = globalThis.fetch,
  log = () => undefined,
}: {
  url: string;
  fund: RegExp;
  fetchImpl?: BinaryFetch;
  log?: (m: string) => void;
}): Promise<NipponResult> {
  if (!url.startsWith('https://www.franklintempletonindia.com/download/'))
    throw new Error('expected a www.franklintempletonindia.com/download/ link');
  log(`  GET ${url}`);
  const wb = openWorkbook(await fetchBuf(url, fetchImpl));
  const sheet = findSheet(wb, fund);
  if (!sheet) throw new Error('scheme sheet not found in the workbook');
  const parsed = parseFranklinSheet(sheet.rows);
  if (parsed.error !== undefined) throw new Error(parsed.error);
  return { source_url: url, sheet: sheet.name, as_of: parsed.as_of, rows: parsed.rows };
}

// ---------------------------------------------------------------- UTI scheme-wise monthly portfolio

const UTI_FILES = 'https://d3ce1o48hc5oli.cloudfront.net/utimf-job/portfolio/monthly-schemewise';

/**
 * One UTI scheme-wise sheet: "... PORTFOLIO DISCLOSURE AS OF 30/09/2026", a header (NAME OF THE INSTRUMENT,
 * RATING/INDUSTRY, ..., % TO NAV, ..., ISIN), then holdings with the ISIN in column H. The "EQ - " type
 * marker in front of names is dropped; the names are otherwise kept as UTI prints them.
 */
export function parseUtiSheet(rows: readonly SheetRow[]): NipponSheet {
  let asOf: string | null = null;
  for (const r of rows.slice(0, 6))
    for (const v of Object.values(r)) {
      const m = /as of\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(v);
      if (m) asOf = `${m[3] ?? ''}-${m[2] ?? ''}-${m[1] ?? ''}`;
    }
  if (!asOf) return { error: 'statement date not found in the sheet' };
  const head = rows.find(
    (r) =>
      /name of the instrument/i.test(r.A || '') && /% to nav/i.test(r.E || '') && /isin/i.test(r.H || ''),
  );
  if (!head) return { error: 'column header (NAME OF THE INSTRUMENT ... % TO NAV ... ISIN) not found' };
  const holdings: Holding[] = [];
  for (const r of rows.slice(rows.indexOf(head) + 1)) {
    if (!/^IN[A-Z0-9]{10}$/.test((r.H || '').trim()) || !r.A || !r.B) continue;
    const w = Number(r.E);
    if (!Number.isFinite(w) || w < 0) continue;
    holdings.push({
      name: r.A.replace(/^\s*EQ\s*-\s*/i, '').trim(),
      sector: r.B.trim(),
      weight: Math.round(w * 100) / 100,
    });
  }
  if (holdings.length === 0) return { error: 'no holdings recognised' };
  const total = holdings.reduce((s, h) => s + h.weight, 0);
  if (total > 100.5) return { error: `weights add to ${total.toFixed(2)}, refusing to load` };
  return { as_of: asOf, rows: holdings };
}

/** The newest of the last three months' scheme-wise files for one UTI scheme code (NI = Nifty 50 Index). */
export async function utiScheme({
  code,
  now = new Date(),
  fetchImpl = globalThis.fetch,
  log = () => undefined,
}: {
  code: string;
  now?: Date;
  fetchImpl?: BinaryFetch;
  log?: (m: string) => void;
}): Promise<NipponResult> {
  const tried: string[] = [];
  for (let back = 1; back <= 3; back++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const month = MONTHS[d.getUTCMonth()] ?? '';
    const url = `${UTI_FILES}/${code}_${month.charAt(0).toUpperCase()}${month.slice(1)}_${d.getUTCFullYear()}.xlsx`;
    log(`  GET ${url}`);
    let buf: Buffer;
    try {
      buf = await fetchBuf(url, fetchImpl);
    } catch (e) {
      tried.push(`${url} (${errorMessage(e)})`);
      continue;
    }
    const wb = openWorkbook(buf);
    const first = wb[0];
    if (!first) throw new Error('empty workbook');
    const parsed = parseUtiSheet(first.rows());
    if (parsed.error !== undefined) throw new Error(parsed.error);
    return { source_url: url, sheet: first.name, as_of: parsed.as_of, rows: parsed.rows };
  }
  throw new Error(`no monthly file found: ${tried.join('; ')}`);
}

function findSheet(workbook: readonly Sheet[], matcher: RegExp): { name: string; rows: SheetRow[] } | null {
  for (const s of workbook) {
    const rows = s.rows();
    const top = rows
      .slice(0, 2)
      .flatMap((r) => Object.values(r))
      .join(' ')
      .toLowerCase();
    if (matcher.test(top)) return { name: s.name, rows };
  }
  return null;
}

/** The fetch subset these downloads need (binary bodies). */
export type BinaryFetch = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBufferLike> }>;

async function fetchBuf(url: string, fetchImpl: BinaryFetch = globalThis.fetch): Promise<Buffer> {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export interface NipponResult {
  source_url: string;
  sheet: string;
  as_of: string;
  rows: Holding[];
}

export async function nipponSmallCap({
  fetchImpl = globalThis.fetch,
  log = () => undefined,
}: { fetchImpl?: BinaryFetch; log?: (m: string) => void } = {}): Promise<NipponResult> {
  log(`  GET ${NIPPON_PAGE}`);
  const html = (await fetchBuf(NIPPON_PAGE, fetchImpl)).toString('utf8');
  const links = [...html.matchAll(/href="([^"]*NIMF-MONTHLY-PORTFOLIO-[^"]*\.xlsx?)"/gi)].map(
    (m) => m[1] ?? '',
  );
  const first = links[0];
  if (first === undefined) throw new Error('no monthly portfolio link on the page');
  const url = new URL(first, NIPPON_PAGE).toString(); // the page lists newest first
  log(`  GET ${url}`);
  const wb = openWorkbook(await fetchBuf(url, fetchImpl));
  const sheet = findSheet(wb, /nippon india small cap fund/);
  if (!sheet) throw new Error('Small Cap sheet not found in the workbook');
  const parsed = parseNipponSheet(sheet.rows);
  if (parsed.error !== undefined) throw new Error(parsed.error);
  return { source_url: url, sheet: sheet.name, as_of: parsed.as_of, rows: parsed.rows };
}

// ---------------------------------------------------------------- funds

type Adapter = (o: { log: (m: string) => void; file?: string }) => Promise<NipponResult>;
const ADAPTERS: Record<string, { label: string; run: Adapter }> = {
  118778: { label: 'Nippon India Small Cap', run: nipponSmallCap },
  118989: {
    label: 'HDFC Mid Cap',
    run: ({ log, file }) => needFile(file, (url) => hdfcWorkbook({ url, fund: /hdfc mid cap fund/, log })),
  },
  119016: {
    label: 'HDFC Short Term',
    run: ({ log, file }) => needFile(file, (url) => hdfcWorkbook({ url, fund: /hdfc short term fund/, log })),
  },
  120716: { label: 'UTI Nifty 50 Index', run: ({ log }) => utiScheme({ code: 'NI', log }) },
  118551: {
    label: 'Franklin US Opportunities FoF',
    run: ({ log, file }) =>
      needFile(
        file,
        (url) => franklinWorkbook({ url, fund: /franklin u\.\s?s\.\s+opportunities/, log }),
        'https://www.franklintempletonindia.com/reports (Monthly Portfolio Disclosure)',
      ),
  },
};

function needFile(
  file: string | undefined,
  run: (url: string) => Promise<NipponResult>,
  page = 'https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio',
): Promise<NipponResult> {
  if (!file)
    return Promise.reject(new Error(`pass --file <code>=<link> with the workbook link from ${page}`));
  return run(file);
}

/** --file 118989=https://... pairs from the command line. */
function fileArgs(argv: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  argv.forEach((a, i) => {
    if (a !== '--file') return;
    const m = /^(\d{3,7})=(\S+)$/.exec(argv[i + 1] ?? '');
    if (m?.[1] && m[2]) out[m[1]] = m[2];
  });
  return out;
}
const NOT_COVERED: Record<string, readonly [string, string, string]> = {};

async function main(): Promise<void> {
  loadEnv();
  const dry = process.argv.includes('--dry-run');
  const files = fileArgs(process.argv.slice(2));
  const store = dry ? null : createStore();
  console.log(store ? `Store backend: ${store.backend()}` : 'Dry run: nothing will be written.');
  let written = 0;
  for (const [code, a] of Object.entries(ADAPTERS)) {
    console.log(`${code} ${a.label}`);
    try {
      const r = await a.run({
        log: (m) => {
          console.log(m);
        },
        file: files[code],
      });
      const rows = r.rows.map((h) => ({
        scheme_code: Number(code),
        as_of: r.as_of,
        kind: 'holding',
        name: h.name,
        sector: h.sector,
        weight: h.weight,
        source_url: r.source_url,
      }));
      console.log(`  ${rows.length} holdings as of ${r.as_of} from sheet ${r.sheet}`);
      if (store) written += await store.upsertExposure(rows);
    } catch (e) {
      console.log(`  stopped: ${errorMessage(e)}; exposure for this fund left empty`);
    }
  }
  for (const [code, [label, url, why]] of Object.entries(NOT_COVERED)) {
    let status: string;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
      status = `HTTP ${res.status}`;
    } catch (e) {
      status = errorMessage(e);
    }
    console.log(
      `${code} ${label}\n  tried ${url} (${status})\n  stopped: ${why}; exposure left empty, use the CSV import`,
    );
  }
  console.log(`Wrote ${written} exposure rows.`);
}

// Run only when executed directly (tsx scripts/seed-exposure.ts), not when a test imports the parsers.
if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
