// AMFI NAVAll.txt: every scheme's latest NAV, semicolon separated, grouped under category headers like
// "Open Ended Schemes(Equity Scheme - Large Cap Fund)" and fund-house lines like "Axis Mutual Fund".
// Columns: Scheme Code;ISIN Div Payout/ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;NAV;Date
// The www URL answers 302 to portal.amfiindia.com, so we call the portal URL directly (fetch follows redirects).

import { fetchText, BROWSER_UA } from '../http';
import { parseMfDate } from '../dates';
import { canonicalCategory, planOf } from '../categories';
import type { FetchLike, UniverseRow } from '../types';

export const NAVALL_URL = 'https://portal.amfiindia.com/spages/NAVAll.txt';
const HEADER_RE = /^(.*?Schemes?)\s*\((.+)\)\s*$/i;

export function parseNavAll(text: string | null | undefined): UniverseRow[] {
  const out: UniverseRow[] = [];
  let category = '';
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.includes(';')) {
      const h = HEADER_RE.exec(line);
      if (h?.[2] !== undefined) category = h[2].trim();
      continue; // fund-house names and blank separators
    }
    const cols = line.split(';').map((c) => c.trim());
    if (cols.length < 8 || !/^\d+$/.test(cols[0] ?? '')) continue; // column header row
    const [code = '', , , name = '', plan = '', option = '', nav = '', date = ''] = cols;
    const navNum = Number(nav);
    out.push({
      code: Number(code),
      name,
      plan: planOf(name, plan),
      option: option || '',
      category,
      canonicalCategory: canonicalCategory(category),
      nav: Number.isFinite(navNum) && navNum > 0 ? navNum : null,
      date: parseMfDate(date),
    });
  }
  return out;
}

/** parseNavAll reads columns by position, so a moved or inserted column must fail loudly, not shift data. */
export function checkHeader(text: string | null | undefined): void {
  const line = (text || '')
    .slice(0, 500)
    .split(/\r?\n/)
    .find((l) => /Scheme Code/i.test(l));
  const c = (line || '').split(';').map((x) => x.trim().toLowerCase());
  const ok =
    c.length === 8 &&
    c[0] === 'scheme code' &&
    c[3] === 'scheme name' &&
    /^(net asset value|nav)$/.test(c[6] ?? '') &&
    c[7] === 'date';
  if (!ok)
    throw new Error('AMFI NAVAll.txt header columns changed: expected code, name, NAV and date positions');
}

export async function loadUniverse({
  fetchImpl,
  url = NAVALL_URL,
}: { fetchImpl?: FetchLike | undefined; url?: string } = {}): Promise<UniverseRow[]> {
  const text = await fetchText(url, { fetchImpl, headers: { 'User-Agent': BROWSER_UA }, timeoutMs: 30000 });
  // Guard against an HTML error page or a truncated body being parsed as an empty universe.
  if (!/Scheme Code/i.test(text.slice(0, 500)))
    throw new Error('AMFI NAVAll.txt did not start with its header row');
  checkHeader(text);
  const rows = parseNavAll(text);
  if (rows.length === 0) throw new Error('AMFI NAVAll.txt had no scheme rows');
  return rows;
}
