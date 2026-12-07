// Index levels for the market strip (Nifty 50, Nifty Midcap 150, Nifty Smallcap 100).
// Fallback chain per index, tried in order, and the note always says what was used:
//   1. Yahoo chart API for the index itself (price index, best-effort, often answers 429).
//   2. Yahoo for the documented proxy (Smallcap 100 -> NIFTYSMLCAP250.NS, because ^CNXSC returns one point).
//   3. A direct-growth index fund NAV from mfapi for the same index (or the proxy index).
// Never fabricated: if all three fail the function throws and the caller marks the strip stale.

import { z } from 'zod';
import { fetchJson, BROWSER_UA } from '../http';
import { getScheme } from './mfapi';
import { INDEX_SYMBOLS } from '../config';
import { errorMessage, textOr } from '../guards';
import type { FetchLike, IndexSeries, MarketIndexKey, NavPoint } from '../types';

const MIN_POINTS = 15; // a usable 6-month daily series has about 120 points; ^CNXSC returns 1

function yahooUrl(symbol: string, range: string): string {
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
}

// Yahoo chart JSON: only the fields we read. A close that is not a number (or null) is dropped, never coerced.
const chartSchema = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: z.object({ gmtoffset: z.unknown().optional() }).partial().optional(),
          timestamp: z.array(z.number()),
          indicators: z
            .object({
              quote: z.array(z.object({ close: z.array(z.unknown()).optional() })).optional(),
            })
            .optional(),
        }),
      )
      .nullish(),
  }),
});

/** Yahoo chart JSON -> ascending { d, nav } in IST trading dates. Anything unexpected gives []. */
export function parseYahoo(json: unknown): NavPoint[] {
  const parsed = chartSchema.safeParse(json);
  const r = parsed.success ? parsed.data.chart.result?.[0] : undefined;
  if (!r) return [];
  const closes = r.indicators?.quote?.[0]?.close ?? [];
  const offset = Number(textOr(r.meta?.gmtoffset) || '19800'); // IST trading dates
  const byDate = new Map<string, number>();
  r.timestamp.forEach((t, i) => {
    const c = closes[i];
    if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) return; // QA-05: a 0 close is not a price
    byDate.set(new Date((t + offset) * 1000).toISOString().slice(0, 10), c);
  });
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, nav]) => ({ d, nav }));
}

async function yahooSeries(
  symbol: string,
  { fetchImpl, range }: { fetchImpl: FetchLike | undefined; range: string },
): Promise<NavPoint[]> {
  const json = await fetchJson(yahooUrl(symbol, range), {
    fetchImpl,
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    retries: 1,
    timeoutMs: 12000,
  });
  const series = parseYahoo(json);
  if (series.length < MIN_POINTS) throw new Error(`Yahoo ${symbol} returned ${series.length} points`);
  return series;
}

/** Thrown when every source for an index failed; `tried` lists what was attempted. */
export class IndexUnavailableError extends Error {
  readonly tried: string[];
  constructor(message: string, tried: string[]) {
    super(message);
    this.tried = tried;
  }
}

function isMarketKey(key: string): key is MarketIndexKey {
  return Object.prototype.hasOwnProperty.call(INDEX_SYMBOLS, key);
}

export async function getIndexSeries(
  key: string,
  { fetchImpl, range = '1y' }: { fetchImpl?: FetchLike | undefined; range?: string } = {},
): Promise<IndexSeries> {
  if (!isMarketKey(key)) throw new Error(`Unknown index key: ${key}`);
  const cfg = INDEX_SYMBOLS[key];
  const tried: string[] = [];
  for (const [i, symbol] of cfg.yahoo.entries()) {
    try {
      const series = await yahooSeries(symbol, { fetchImpl, range });
      const isProxy = i > 0;
      return {
        key,
        series,
        label: cfg.label,
        kind: 'price_index',
        ref: { symbol },
        note: isProxy
          ? `${cfg.proxyLabel ?? 'undefined'} used as the proxy for ${cfg.label.replace(/^Nifty /, '')} (Yahoo ${symbol}).`
          : `Price index from Yahoo (${symbol}).`,
      };
    } catch (e) {
      tried.push(`${symbol}: ${errorMessage(e)}`);
    }
  }
  try {
    const { series, meta } = await getScheme(cfg.fund.code, { fetchImpl });
    const proxied = cfg.proxyLabel ? `${cfg.proxyLabel} used as the proxy for ${cfg.label}; ` : '';
    return {
      key,
      series,
      label: cfg.label,
      kind: 'index_fund_nav',
      ref: { schemeCode: cfg.fund.code },
      note: `${proxied}measured with the NAV of ${meta.name || cfg.fund.name}, a fund that tracks it (Yahoo had no usable series).`,
      tried,
    };
  } catch (e) {
    tried.push(`mfapi ${cfg.fund.code}: ${errorMessage(e)}`);
  }
  throw new IndexUnavailableError(`No series for ${cfg.label}: ${tried.join('; ')}`, tried);
}
