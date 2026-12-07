// Tags market news items to Meera's funds or to a sector so she can confirm or dismiss them.
// Never invents an item: every output row copies url and date from an input item, and items without
// both are dropped. Model output is only a tag and a one line summary; with no model (or a failing one)
// a keyword match on the headline is used and the summary is the headline itself.

import { callGemini } from './gemini';
import type { GeminiSchema } from './gemini';
import { arr, field, text, textOr } from './guards';
import type { Env, FetchLike } from './types';

export const SECTORS: readonly string[] = [
  'Banking',
  'IT',
  'Pharma',
  'Auto',
  'FMCG',
  'Energy',
  'Metals',
  'Real estate',
  'Telecom',
  'Infrastructure',
  'Interest rates',
];

const KEYWORDS: readonly (readonly [string, RegExp])[] = [
  ['Banking', /\b(bank|banks|banking|nbfc|lender|lending|npa)\b/i],
  ['IT', /\b(it services|software|infosys|tcs|wipro|hcl tech|tech mahindra|nasscom)\b/i],
  ['Pharma', /\b(pharma|pharmaceutical|drug|usfda|biotech)\b/i],
  ['Auto', /\b(auto|automobile|car sales|two-wheeler|ev|electric vehicle)\b/i],
  ['FMCG', /\b(fmcg|consumer goods|hul|nestle|itc)\b/i],
  ['Energy', /\b(crude|oil|gas|ongc|reliance|power|energy|opec)\b/i],
  ['Metals', /\b(metal|metals|steel|aluminium|copper|zinc|mining)\b/i],
  ['Real estate', /\b(real estate|realty|housing|property prices)\b/i],
  ['Telecom', /\b(telecom|airtel|jio|spectrum|5g)\b/i],
  ['Infrastructure', /\b(infrastructure|infra|capex|highway|railway|cement)\b/i],
  ['Interest rates', /\b(repo rate|rbi policy|rate cut|rate hike|bond yield|g-sec|inflation|mpc)\b/i],
];

const TAG_SCHEMA: GeminiSchema = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          index: { type: 'INTEGER' },
          scheme_code: { type: 'STRING' },
          sector: { type: 'STRING' },
          summary: { type: 'STRING' },
        },
        required: ['index'],
      },
    },
  },
  required: ['items'],
};

const TAG_PROMPT = `You tag news headlines for one investor's mutual funds. You receive ITEMS (index, title, source, date) and FUNDS (scheme_code, name, category).
For each item that is clearly about one of the funds or about one sector, return its index and:
- scheme_code: copy from FUNDS, or empty when the item is not about a specific fund,
- sector: one of ${SECTORS.join(', ')}, or empty,
- summary: one plain sentence restating the headline. Add nothing that is not in the headline.
Skip items that are about neither. Never invent an item, a number or a cause. Return JSON only.`;

const shortName = (n: string | null | undefined): string =>
  (n || '')
    .replace(/\s*-\s*(direct|regular)\s+plan.*$/i, '')
    .replace(/\s*-\s*growth.*$/i, '')
    .trim();

/** A news item as given to the tagger; only items with a url and a date are used. */
export interface TagItemInput {
  title?: string | null;
  headline?: string | null;
  url?: string | null;
  date?: string | null;
  source?: string | null;
}

export interface TagFund {
  scheme_code: number | string;
  name: string;
  category?: string | null;
}

export interface CleanItem {
  title: string;
  url: string;
  date: string;
  source: string | null;
}

/** What a model tagger returns per item; values are checked before use. */
export interface RawTag {
  index?: unknown;
  scheme_code?: unknown;
  sector?: unknown;
  summary?: unknown;
}

export type Tagger = (input: {
  items: CleanItem[];
  funds: readonly TagFund[];
}) => Promise<readonly unknown[]>;

export interface TaggedSignal {
  scheme_code: number | null;
  sector: string | null;
  summary: string;
  source_url: string;
  signal_date: string;
  author: 'ai';
  confirmed: false;
  note: string;
  direction: 'watch';
  confidence: 'low';
  ai: true;
}

interface Tag {
  index: number;
  scheme_code: number | null;
  sector: string | null;
  summary: string;
}

function isoDate(d: string | null | undefined): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(d || '');
  return m?.[1] !== undefined && !Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`)) ? m[1] : null;
}

function cleanItems(items: readonly (TagItemInput | null | undefined)[] | null | undefined): CleanItem[] {
  const seen = new Set<string>();
  const out: CleanItem[] = [];
  for (const it of items ?? []) {
    const url = (it?.url || '').trim();
    const date = isoDate(it?.date);
    const title = (it?.title || it?.headline || '').trim();
    if (!url || !date || !title || seen.has(url)) continue;
    seen.add(url);
    out.push({ title, url, date, source: it?.source || null });
  }
  return out;
}

function keywordTag(item: CleanItem, funds: readonly TagFund[]): Omit<Tag, 'index'> | null {
  const title = item.title.toLowerCase();
  const fund = funds.find((f) => {
    const n = shortName(f.name).toLowerCase();
    return n.length >= 6 && title.includes(n);
  });
  const sector = KEYWORDS.find(([, re]) => re.test(item.title))?.[0] ?? null;
  if (!fund && !sector) return null;
  return { scheme_code: fund ? Number(fund.scheme_code) : null, sector, summary: item.title };
}

/**
 * Build a `gemini` tagger function backed by lib/gemini.ts. Resolves to [{ index, scheme_code, sector, summary }].
 */
export function geminiTagger({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs,
}: { env?: Env; fetchImpl?: FetchLike; timeoutMs?: number } = {}): Tagger {
  return async ({ items, funds }) => {
    const payload = {
      ITEMS: items.map((it, index) => ({ index, title: it.title, source: it.source, date: it.date })),
      FUNDS: funds.map((f) => ({ scheme_code: f.scheme_code, name: f.name, category: f.category || null })),
    };
    const { json } = await callGemini(JSON.stringify(payload), {
      env,
      fetchImpl,
      timeoutMs,
      systemPrompt: TAG_PROMPT,
      responseSchema: TAG_SCHEMA,
    });
    return arr(field(json, 'items'));
  };
}

/**
 * tagNews(items, funds, { gemini }) -> [{ scheme_code|null, sector, summary, source_url, signal_date,
 * author: 'ai', confirmed: false }]. gemini: async ({ items, funds }) => [{ index, scheme_code, sector,
 * summary }]. Also carried on each row so it can go straight into addSignal: note, direction 'watch',
 * confidence 'low', ai true.
 */
export async function tagNews(
  items: readonly (TagItemInput | null | undefined)[] | null | undefined,
  funds: readonly TagFund[] | null | undefined,
  { gemini }: { gemini?: Tagger | null } = {},
): Promise<TaggedSignal[]> {
  const clean = cleanItems(items);
  const fundList = funds ?? [];
  if (clean.length === 0) return [];
  const codes = new Set(fundList.map((f) => Number(f.scheme_code)));
  let tags: Tag[] | null = null;
  if (typeof gemini === 'function') {
    try {
      const raw = await gemini({ items: clean, funds: fundList });
      tags = [];
      for (const t of raw) {
        const idx = Number(field(t, 'index'));
        const item = clean[idx];
        if (!Number.isInteger(idx) || idx < 0 || !item) continue; // not one of our items
        const rawCode = field(t, 'scheme_code');
        const code = rawCode === '' || rawCode == null ? null : Number(rawCode);
        const wanted = textOr(field(t, 'sector')).trim().toLowerCase();
        const sector = SECTORS.find((s) => s.toLowerCase() === wanted) ?? null;
        const summary = textOr(field(t, 'summary')).trim() || item.title;
        tags.push({
          index: idx,
          scheme_code: code != null && codes.has(code) ? code : null,
          sector,
          summary,
        });
      }
    } catch {
      tags = null; // fall back to keywords
    }
  }
  tags ??= clean
    .map((it, index) => {
      const k = keywordTag(it, fundList);
      return k ? { index, ...k } : null;
    })
    .filter((t): t is Tag => t !== null);
  const out: TaggedSignal[] = [];
  const used = new Set<string>();
  for (const t of tags) {
    if (t.scheme_code == null && !t.sector) continue; // a signal needs a fund or a sector
    const key = `${t.index}|${text(t.scheme_code) || 'null'}|${t.sector ?? 'null'}`;
    if (used.has(key)) continue;
    used.add(key);
    const it = clean[t.index];
    if (!it) continue;
    out.push({
      scheme_code: t.scheme_code,
      sector: t.sector,
      summary: t.summary,
      source_url: it.url,
      signal_date: it.date,
      author: 'ai',
      confirmed: false,
      note: t.summary,
      direction: 'watch',
      confidence: 'low',
      ai: true,
    });
  }
  return out;
}
