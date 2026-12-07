// Market headlines for the Saturday report. Providers run in parallel and are de-duplicated across sources:
// finlight (FINLIGHT_API_KEY), GNews or NewsAPI (NEWS_API_KEY), Google News RSS and publisher RSS (no key). Only headline, source and date reach Gemini; headlines can contradict each other, so the
// prompt tells the model to hedge and never to invent a cause.

import { fetchJson, fetchText, BROWSER_UA } from '../http';
import { arr, field, firstNonZero, text, textOr } from '../guards';
import type { FetchLike, Headline, HeadlineCoverage, NewsItem } from '../types';

export const QUERIES: readonly string[] = [
  'Nifty Sensex weekly wrap',
  'Nifty week stock market India',
  'RBI policy repo rate',
  'US Fed interest rates',
  'crude oil prices India',
  'rupee dollar',
];
const MAX_AGE_DAYS = 8;

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .trim();
}

function tag(block: string, name: string): string {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m?.[1] !== undefined ? decodeEntities(m[1]) : '';
}

const isoDay = (t: number): string | null =>
  Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;

export function parseRss(
  xml: string,
  defaultSource = 'Google News',
  { withSummary = false }: { withSummary?: boolean } = {},
): NewsItem[] {
  const items: NewsItem[] = [];
  const re = /<item[\s>][\s\S]*?<\/item>/gi;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const b = m[0];
    const source = tag(b, 'source');
    let title = tag(b, 'title');
    // Google News titles end with " - Source"; drop it since source is its own field.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3)).trim();
    const pub = tag(b, 'pubDate');
    const t = Date.parse(pub);
    items.push({
      title,
      source: source || defaultSource,
      date: isoDay(t),
      ts: Number.isFinite(t) ? t : null,
      url: tag(b, 'link') || tag(b, 'guid'),
      ...(withSummary
        ? {
            summary:
              tag(b, 'description')
                .replace(/<[^>]+>/g, '')
                .trim() || undefined,
          }
        : {}),
    });
  }
  return items;
}

function tokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(' ')
      .filter((w) => w.length > 2),
  );
}

/** Near-identical: word overlap (Jaccard) >= 0.6, or a short headline contained >= 0.8 in a longer one. */
export function similar(a: string, b: string): boolean {
  const A = tokens(a);
  const B = tokens(b);
  if (A.size === 0 || B.size === 0) return false;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  if (inter / (A.size + B.size - inter) >= 0.6) return true;
  const small = Math.min(A.size, B.size);
  return small >= 3 && inter / small >= 0.8;
}

/** Plain first-wins de-duplication by near-duplicate title (kept for compatibility). */
export function dedupe<T extends { title?: string | null }>(items: readonly T[]): T[] {
  const kept: T[] = [];
  for (const it of items) {
    const title = it.title;
    if (!title) continue;
    if (kept.some((k) => similar(k.title ?? '', title))) continue;
    kept.push(it);
  }
  return kept;
}

// ---- cross-source de-duplication -----------------------------------------------------------------

/** Canonical URL key, or null for empty or opaque (Google News redirect) links. */
export function canonicalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'news.google.com' || host.endsWith('.news.google.com')) return null;
  const path = u.pathname.replace(/\/+$/, '');
  return `${host}${path}`;
}

/** Normalised title key: lowercase, " - Source" suffix and punctuation removed, spaces collapsed. */
export function titleKey(title: string | null | undefined, source?: string | null): string {
  let t = (title || '').trim();
  const m = /\s[-|–—]\s([^-|–—]+)$/.exec(t);
  if (m?.[1] !== undefined) {
    const suffix = m[1].trim();
    const words = suffix.split(/\s+/).length;
    if (source?.toLowerCase() === suffix.toLowerCase() || words <= 4) t = t.slice(0, m.index);
  }
  return t
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function richness(it: NewsItem): number {
  let s = 0;
  if (it.summary) s += 2;
  if (it.sentiment) s += 2;
  if (it.ts != null) s += 1;
  if (it._provider === 'finlight') s += 3;
  else if (it._provider && it._provider !== 'google-rss') s += 1;
  if (canonicalUrl(it.url)) s += 1;
  return s;
}

/** The item without internal fields and without keys whose value is undefined. */
function publicItem(it: NewsItem, { withTs = true }: { withTs?: boolean } = {}): Headline {
  const out: Headline = { title: it.title, source: it.source, date: it.date, url: it.url };
  if (withTs && it.ts !== undefined) out.ts = it.ts;
  if (it.summary !== undefined) out.summary = it.summary;
  if (it.sentiment !== undefined) out.sentiment = it.sentiment;
  if (it.confidence !== undefined) out.confidence = it.confidence;
  if (it.categories !== undefined) out.categories = it.categories;
  if (it.tickers !== undefined) out.tickers = it.tickers;
  if (it.also_in !== undefined) out.also_in = it.also_in;
  if (it.count !== undefined) out.count = it.count;
  return out;
}

interface Cluster {
  members: NewsItem[];
  urls: Set<string>;
  titles: Set<string>;
}

/** Merge duplicates (same canonical URL, same normalised title, or near-duplicate title). */
function mergeDuplicates(items: readonly (NewsItem | null | undefined)[] | null | undefined): NewsItem[] {
  const clusters: Cluster[] = [];
  for (const it of items ?? []) {
    if (!it?.title) continue;
    const uk = canonicalUrl(it.url);
    const tk = titleKey(it.title, it.source);
    if (!tk) continue;
    let hit: Cluster | null = null;
    for (const c of clusters) {
      if (
        (uk && c.urls.has(uk)) ||
        c.titles.has(tk) ||
        c.members.some((m) => similar(titleKey(m.title, m.source), tk))
      ) {
        hit = c;
        break;
      }
    }
    if (!hit) {
      hit = { members: [], urls: new Set(), titles: new Set() };
      clusters.push(hit);
    }
    hit.members.push(it);
    if (uk) hit.urls.add(uk);
    hit.titles.add(tk);
  }
  return clusters.flatMap((c) => {
    const [first, ...rest] = c.members;
    if (!first) return [];
    const best = rest.reduce((a, b) => {
      const d = richness(b) - richness(a);
      if (d !== 0) return d > 0 ? b : a;
      return (b.ts ?? 0) > (a.ts ?? 0) ? b : a;
    }, first);
    const merged: NewsItem = { ...best };
    // borrow rich fields the winner lacks from the other members
    for (const m of c.members) {
      if (merged.summary == null && m.summary != null) merged.summary = m.summary;
      if (merged.sentiment == null && m.sentiment != null) merged.sentiment = m.sentiment;
      if (merged.confidence == null && m.confidence != null) merged.confidence = m.confidence;
      if (merged.categories == null && m.categories != null) merged.categories = m.categories;
      if (merged.tickers == null && m.tickers != null) merged.tickers = m.tickers;
    }
    merged._providers = [
      ...new Set(c.members.map((m) => m._provider).filter((p): p is string => Boolean(p))),
    ];
    const others = [...new Set(c.members.map((m) => m.source).filter((s) => s !== '' && s !== best.source))];
    if (others.length > 0) {
      merged.also_in = others;
      merged.count = others.length + 1; // distinct sources, so repeats across queries do not inflate it
    }
    return [merged];
  });
}

/** Cap per source, order by recency (day), then coverage, then source diversity. */
function rankItems(merged: readonly NewsItem[], perSourceCap = 2): NewsItem[] {
  const day = (it: NewsItem): number => (it.ts != null ? Math.floor(it.ts / 86400000) : -1);
  const sorted = [...merged].sort((a, b) =>
    firstNonZero(day(b) - day(a), (b.count ?? 1) - (a.count ?? 1), (b.ts ?? 0) - (a.ts ?? 0)),
  );
  const capped: NewsItem[] = [];
  const perSource = new Map<string, number>();
  for (const it of sorted) {
    const k = (it.source || '').toLowerCase();
    if ((perSource.get(k) ?? 0) >= perSourceCap) continue;
    perSource.set(k, (perSource.get(k) ?? 0) + 1);
    capped.push(it);
  }
  // within one day bucket, prefer sources not yet shown (stable otherwise)
  const out: NewsItem[] = [];
  const shown = new Map<string, number>();
  for (let i = 0; i < capped.length;) {
    const head = capped[i];
    if (!head) break;
    let j = i;
    for (let x = capped[j]; x && day(x) === day(head); x = capped[j]) j++;
    const bucket = capped.slice(i, j);
    while (bucket.length > 0) {
      let bi = 0;
      let bn = Infinity;
      let bc = -1;
      bucket.forEach((it, idx) => {
        const n = shown.get((it.source || '').toLowerCase()) ?? 0;
        const c = it.count ?? 1;
        if (c > bc || (c === bc && n < bn)) {
          bi = idx;
          bn = n;
          bc = c;
        }
      });
      const [pick] = bucket.splice(bi, 1);
      if (!pick) break;
      const k = (pick.source || '').toLowerCase();
      shown.set(k, (shown.get(k) ?? 0) + 1);
      out.push(pick);
    }
    i = j;
  }
  return out;
}

/**
 * Pure: merge duplicates across providers, cap at 2 per source and rank. Items need { title, source,
 * url, ts?, date?, summary?, sentiment? }. Merged items carry also_in and count when several matched.
 */
export function dedupeAcross(
  items: readonly NewsItem[] | null | undefined,
  { perSourceCap = 2 }: { perSourceCap?: number } = {},
): Headline[] {
  return rankItems(mergeDuplicates(items), perSourceCap).map((it) => publicItem(it));
}

async function fromGoogleRss(q: string, fetchImpl: FetchLike | undefined): Promise<NewsItem[]> {
  return googleNewsSearch(`${q} when:7d`, { fetchImpl });
}

/** One Google News RSS search (India edition). The query may carry its own `when:Nd`. */
export async function googleNewsSearch(
  query: string,
  { fetchImpl }: { fetchImpl?: FetchLike | undefined } = {},
): Promise<NewsItem[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;
  const xml = await fetchText(url, { fetchImpl, headers: { 'User-Agent': BROWSER_UA }, retries: 1 });
  return parseRss(xml);
}

/** GNews and NewsAPI share the article shape: { title, source: { name }, publishedAt, url }. */
function mapArticles(json: unknown, fallbackSource: string): NewsItem[] {
  if (json == null) throw new Error(`${fallbackSource}: empty response`);
  return arr(field(json, 'articles')).map((a) => {
    const t = Date.parse(text(field(a, 'publishedAt')));
    return {
      title: text(field(a, 'title')),
      source: text(field(field(a, 'source'), 'name')) || fallbackSource,
      date: isoDay(t),
      ts: Number.isFinite(t) ? t : null,
      url: text(field(a, 'url')),
    };
  });
}

async function fromGNews(q: string, apiKey: string, fetchImpl: FetchLike | undefined): Promise<NewsItem[]> {
  const url = `https://gnews.io/api/v4/search?q=${encodeURIComponent(q)}&lang=en&country=in&max=10&apikey=${encodeURIComponent(apiKey)}`;
  const json = await fetchJson(url, { fetchImpl, retries: 1 });
  return mapArticles(json, 'GNews');
}

async function fromNewsApi(q: string, apiKey: string, fetchImpl: FetchLike | undefined): Promise<NewsItem[]> {
  const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(q)}&language=en&sortBy=publishedAt&pageSize=10`;
  const json = await fetchJson(url, { fetchImpl, retries: 1, headers: { 'X-Api-Key': apiKey } });
  return mapArticles(json, 'NewsAPI');
}

const FINLIGHT_URL = 'https://api.finlight.me/v2/articles';
export const FINLIGHT_QUERIES: readonly string[] = [
  'India markets Nifty Sensex',
  'RBI repo rate inflation India',
  'US Fed rates crude oil rupee',
];

export interface PublisherFeed {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

export const PUBLISHER_FEEDS: readonly PublisherFeed[] = [
  {
    id: 'rss:economictimes',
    name: 'Economic Times',
    url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
  },
  { id: 'rss:livemint', name: 'Mint', url: 'https://www.livemint.com/rss/markets' },
  {
    id: 'rss:business-standard',
    name: 'Business Standard',
    url: 'https://www.business-standard.com/rss/markets-106.rss',
  },
  {
    id: 'rss:businessline',
    name: 'The Hindu BusinessLine',
    url: 'https://www.thehindubusinessline.com/markets/feeder/default.rss',
  },
];
const MARKET_KEYWORDS =
  /\b(nifty|sensex|rbi|repo|rupee|inflation|fed|crude|mutual fund|sebi|gdp|bank\w*|market\w*)\b/i;
const DOMAIN_NAMES: Readonly<Record<string, string>> = {
  'economictimes.indiatimes.com': 'Economic Times',
  'livemint.com': 'Mint',
  'business-standard.com': 'Business Standard',
  'thehindubusinessline.com': 'The Hindu BusinessLine',
  'moneycontrol.com': 'Moneycontrol',
  'reuters.com': 'Reuters',
};

async function fromFinlight(
  q: string,
  apiKey: string,
  fetchImpl: FetchLike | undefined,
  now: Date,
): Promise<NewsItem[]> {
  const body = {
    query: q,
    from: isoDay(now.getTime() - MAX_AGE_DAYS * 86400000),
    to: isoDay(now.getTime() + 86400000),
    orderBy: 'publishDate',
    order: 'DESC',
    pageSize: 25,
    page: 1,
  };
  const json = await fetchJson(FINLIGHT_URL, {
    fetchImpl,
    retries: 1,
    method: 'POST',
    headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return mapFinlight(json);
}

/** finlight /v2/articles JSON -> news items. Missing optional fields are left out, never guessed. */
export function mapFinlight(json: unknown): NewsItem[] {
  return arr(field(json, 'articles'))
    .filter((a) => textOr(field(a, 'title')) !== '')
    .map((a) => {
      const t = Date.parse(text(field(a, 'publishDate')));
      const domain = textOr(field(a, 'source'))
        .toLowerCase()
        .replace(/^www\./, '');
      const rawConf = field(a, 'confidence');
      const conf = rawConf == null || rawConf === '' ? NaN : Number(rawConf);
      const tickers = arr(field(a, 'companies'))
        .map((c) => textOr(field(c, 'ticker')))
        .filter(Boolean);
      const categories = arr(field(a, 'categories')).map((c) => String(c));
      return {
        title: textOr(field(a, 'title')),
        source: DOMAIN_NAMES[domain] || domain || 'finlight',
        date: isoDay(t),
        ts: Number.isFinite(t) ? t : null,
        url: text(field(a, 'link')),
        summary: textOr(field(a, 'summary')) || undefined,
        sentiment: textOr(field(a, 'sentiment')) || undefined,
        confidence: Number.isFinite(conf) ? conf : undefined,
        categories: categories.length > 0 ? categories : undefined,
        tickers: tickers.length > 0 ? tickers : undefined,
      };
    });
}

async function fromPublisher(feed: PublisherFeed, fetchImpl: FetchLike | undefined): Promise<NewsItem[]> {
  const xml = await fetchText(feed.url, { fetchImpl, headers: { 'User-Agent': BROWSER_UA }, retries: 1 });
  return parseRss(xml, feed.name, { withSummary: true }).filter((it) =>
    MARKET_KEYWORDS.test(`${it.title} ${it.summary || ''}`),
  );
}

export interface HeadlineOptions {
  apiKey?: string | undefined;
  provider?: string | undefined;
  finlightKey?: string | undefined;
  fetchImpl?: FetchLike | undefined;
  max?: number;
  now?: Date;
  queries?: readonly string[] | undefined;
  publishers?: boolean;
}

export interface HeadlinesResult {
  headlines: Headline[];
  coverage: HeadlineCoverage;
}

interface Job {
  name: string;
  fns: (() => Promise<NewsItem[]>)[];
}

/**
 * Run all providers in parallel and merge. Resolves { headlines, coverage }. A failing provider never
 * empties the result. `provider` is 'gnews' | 'newsapi' (default gnews). `queries` overrides the topic
 * queries for finlight, GNews/NewsAPI and Google News RSS (use it for fund-specific news).
 */
export async function getHeadlinesDetailed({
  apiKey,
  provider,
  finlightKey,
  fetchImpl,
  max = 8,
  now = new Date(),
  queries,
  publishers = true,
}: HeadlineOptions = {}): Promise<HeadlinesResult> {
  const prov = (provider || 'gnews').toLowerCase();
  const rssQueries = queries ?? QUERIES;
  const finQueries = queries ?? FINLIGHT_QUERIES;
  const jobs: Job[] = [];
  const job = (name: string, fns: (() => Promise<NewsItem[]>)[]): void => {
    jobs.push({ name, fns });
  };
  if (finlightKey)
    job(
      'finlight',
      finQueries.map((q) => () => fromFinlight(q, finlightKey, fetchImpl, now)),
    );
  if (apiKey)
    job(
      prov === 'newsapi' ? 'newsapi' : 'gnews',
      rssQueries.map(
        (q) => () =>
          prov === 'newsapi' ? fromNewsApi(q, apiKey, fetchImpl) : fromGNews(q, apiKey, fetchImpl),
      ),
    );
  job(
    'google-rss',
    rssQueries.map((q) => () => fromGoogleRss(q, fetchImpl)),
  );
  if (publishers) for (const f of PUBLISHER_FEEDS) job(f.id, [() => fromPublisher(f, fetchImpl)]);

  const results = await Promise.all(
    jobs.map(async (j) => {
      const settled = await Promise.allSettled(j.fns.map((fn) => fn()));
      const ok = settled.some((r) => r.status === 'fulfilled');
      const items = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      return { name: j.name, ok, items: items.map((it) => ({ ...it, _provider: j.name })) };
    }),
  );
  const cutoff = now.getTime() - MAX_AGE_DAYS * 86400000;
  const raw = results
    .flatMap((r) => r.items)
    .filter((it) => it.title !== '' && it.ts != null && it.ts >= cutoff && it.ts <= now.getTime() + 86400000);
  const merged = mergeDuplicates(raw);
  const ranked = rankItems(merged);
  const final = ranked.slice(0, max);
  const contributed = [...new Set(final.flatMap((it) => it._providers ?? []))];
  return {
    headlines: final.map((it) => publicItem(it, { withTs: false })),
    coverage: {
      providers_tried: results.map((r) => r.name),
      providers_ok: results.filter((r) => r.ok).map((r) => r.name),
      providers_contributed: contributed,
      raw_count: raw.length,
      unique_count: merged.length,
      dropped_duplicates: raw.length - merged.length,
    },
  };
}

/** Up to `max` recent, de-duplicated headlines: [{ title, source, date, url, ...optional extras }]. */
export async function getHeadlines(opts: HeadlineOptions = {}): Promise<Headline[]> {
  return (await getHeadlinesDetailed(opts)).headlines;
}
