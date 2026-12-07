// Blind-spot watcher (docs/FUTURE_WORK.md lists what it does not cover yet). Turns parts of the fixed blind-spot checklist
// (lib/blindspots.ts) into dated evidence, from two free sources, every day:
//   1. AMFI's scheme list (NAVAll.txt): a held scheme that changes name or category, disappears, or gets a
//      segregated portfolio next to it.
//   2. A Google News search per fund for event words (fund manager, merger, suspension, lump sum limit,
//      downgrade, benchmark change), classified by fixed keyword rules in code.
// Findings become signals with author 'system', unconfirmed, for Meera to read and confirm. The watcher only
// reports: it never edits a fund. Nothing here is a judgement about the fund, and no AI is involved.

import type { FundRow, NewsItem, UniverseRow } from './types';

export interface Topic {
  id: 'manager_change' | 'scheme_notice' | 'credit_event' | 'benchmark_change';
  /** Same text as the matching item in lib/blindspots.ts; signal notes start with it. */
  label: string;
  re: RegExp;
}

const SCHEME_NOTICE: Topic = {
  id: 'scheme_notice',
  label: 'Regulatory or scheme notice',
  re: /\bmerg(er|e|es|ed|ing)\b|\bsuspen(d|ds|ded|sion)\b|\blump ?sum\b|\bfresh (sip|subscription|investment)s?\b|\bstops? (accepting|inflows|fresh)|\b(limit|cap|caps|capped|restrict\w*) (on )?(inflows|investments|subscriptions|sips)\b|\bsegregat|\bwind(s|ing)? up\b|\brenam(e|ed|es)\b/i,
};

// Most specific first: a headline about a benchmark change that also says "merger" is filed as benchmark.
export const TOPICS: readonly Topic[] = [
  {
    id: 'benchmark_change',
    label: 'Benchmark change',
    re: /\bbenchmark\b.*\b(chang|revis|replac)|\b(chang|revis|replac)\w*\b.*\bbenchmark\b|\bnew benchmark/i,
  },
  {
    id: 'credit_event',
    label: 'Rating or credit event in holdings',
    re: /\bdowngrad|\bdefault(s|ed)?\b|\bcredit event|\brating action|\bwrite[- ]?off|\bside[- ]?pocket/i,
  },
  {
    id: 'manager_change',
    label: 'Fund manager change',
    re: /\bfund manager\b|\bco-?manager\b|\bmanager (change|exit|quits|resign)|\bsteps down\b|\btakes over\b|\bappoint/i,
  },
  SCHEME_NOTICE,
];

export function classify(title: string): Topic | null {
  return TOPICS.find((t) => t.re.test(title)) ?? null;
}

const norm = (s: string | null | undefined): string =>
  (s || '')
    .toLowerCase()
    .replace(/u\.\s*s\./g, 'us')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** The scheme name without plan and option ("HDFC Mid Cap Fund - Direct Plan - Growth Option" -> "HDFC Mid Cap Fund"). */
export function baseName(name: string | null | undefined): string {
  return (name || '')
    .replace(/\s*-\s*(direct|regular)\b.*$/i, '')
    .replace(/\s*-\s*(growth|idcw|dividend)\b.*$/i, '')
    .trim();
}

const OVERSEAS: readonly string[] = ['overseas', 'international', 'global', 'feeder'];

const GENERIC = new Set([
  'fund',
  'funds',
  'of',
  'the',
  'direct',
  'plan',
  'growth',
  'option',
  'india',
  'equity',
  'active',
]);

/** Words that identify the scheme in a headline: the fund house, plus its distinctive words. */
export function nameKeys(name: string): { house: string; words: string[]; query: string } {
  const base = (name.split(' - ')[0] ?? name).replace(/\bU\.\s*S\./g, 'U.S.').trim();
  const tokens = norm(base).split(' ').filter(Boolean);
  const house = tokens[0] ?? '';
  const words = tokens.slice(1).filter((w) => !GENERIC.has(w));
  // Fund houses announce limits on overseas schemes as a group ("caps inflows into two overseas schemes"),
  // without naming each fund, so an overseas fund of funds also matches those words.
  if (/fund of funds|\bfof\b|feeder|overseas|international|global|\bu\.\s*s\./i.test(name))
    words.push(...OVERSEAS);
  const quoted = base.split(/\s+/).slice(0, 4).join(' ');
  return { house, words, query: `"${quoted}"` };
}

/** True when a headline names the fund house and at least one distinctive word of the scheme. */
export function mentions(title: string, name: string): boolean {
  const t = ` ${norm(title)} `;
  const { house, words } = nameKeys(name);
  if (!house || !t.includes(` ${house} `)) return false;
  return words.length === 0 || words.some((w) => t.includes(` ${w} `));
}

/** The Google News query for one fund: its name plus the event words, last `days` days. */
export function newsQueryFor(name: string, days = 14): string {
  return `${nameKeys(name).query} (merger OR "fund manager" OR suspend OR "lump sum" OR SIP OR benchmark OR segregated OR downgrade) when:${days}d`;
}

export interface Finding {
  code: number;
  topic: Topic;
  note: string;
  source_url: string;
  signal_date: string;
  confidence: 'low' | 'medium' | 'high';
}

/** Compares the held funds with AMFI's current scheme list. */
export function identityFindings(
  funds: readonly FundRow[],
  universe: readonly UniverseRow[],
  { today, sourceUrl }: { today: string; sourceUrl: string },
): Finding[] {
  if (universe.length === 0) return []; // the list did not load; say nothing rather than "missing"
  const out: Finding[] = [];
  const byCode = new Map(universe.map((u) => [u.code, u]));
  for (const f of funds) {
    const label = (f.name ?? String(f.scheme_code)).split(' - ')[0] ?? String(f.scheme_code);
    const row = byCode.get(f.scheme_code);
    const base = { code: f.scheme_code, topic: SCHEME_NOTICE, source_url: sourceUrl, signal_date: today };
    if (!row) {
      out.push({
        ...base,
        confidence: 'high',
        note: `${SCHEME_NOTICE.label}: scheme code ${f.scheme_code} (${label}) is no longer in AMFI's daily scheme list. A merger, closure or code change would explain it; check the fund house's notices.`,
      });
      continue;
    }
    // AMFI's list and mfapi spell plan and option differently, so only the scheme's own name is compared.
    if (f.name && norm(baseName(row.name)) !== norm(baseName(f.name)))
      out.push({
        ...base,
        confidence: 'high',
        note: `${SCHEME_NOTICE.label}: AMFI now lists scheme ${f.scheme_code} as "${baseName(row.name)}" (it was "${baseName(f.name)}"). A new name can come with a change in what the fund does; check the fund house's notice.`,
      });
    if (f.category && norm(row.category) !== norm(f.category))
      out.push({
        ...base,
        confidence: 'high',
        note: `${SCHEME_NOTICE.label}: AMFI now files ${label} under "${row.category}" (it was "${f.category}"). Its similar funds change with the category.`,
      });
    const prefix = norm(label);
    for (const u of universe)
      if (u.code !== f.scheme_code && /segregat/i.test(u.name) && norm(u.name).startsWith(prefix))
        out.push({
          ...base,
          code: f.scheme_code,
          confidence: 'high',
          note: `${SCHEME_NOTICE.label}: AMFI lists a segregated portfolio next to ${label}: "${u.name}" (code ${u.code}). That usually follows a credit event in one holding.`,
        });
  }
  return out;
}

/** Headlines from the per-fund news search that name the fund and match an event topic. */
export function newsFindings(
  fund: Pick<FundRow, 'scheme_code' | 'name'>,
  items: readonly NewsItem[],
  { since, max = 3 }: { since: string; max?: number },
): Finding[] {
  const name = fund.name ?? '';
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (!it.url || !it.date || it.date < since || seen.has(it.url)) continue;
    if (!mentions(it.title, name)) continue;
    const topic = classify(it.title);
    if (!topic) continue;
    seen.add(it.url);
    out.push({
      code: fund.scheme_code,
      topic,
      confidence: 'low',
      source_url: it.url,
      signal_date: it.date,
      note: `${topic.label}: a news item may concern ${name.split(' - ')[0] ?? name}: "${it.title}" (${it.source}, ${it.date}). Found by a keyword search; read it before relying on it.`,
    });
    if (out.length >= max) break;
  }
  return out;
}
