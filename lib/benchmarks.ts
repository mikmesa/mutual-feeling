// Benchmark resolution (spec 3.3). Order: (1) per-fund override saved in the store; (2) static mapping by
// canonical category and, for index funds and overseas FoFs, by the index named in the scheme.
// We prefer an index fund NAV of the same index and the same plan type (net of costs, dividends reinvested)
// over a price index, which would understate the benchmark by roughly the dividend yield.
// Every proxy is stated in `note`; nothing is substituted silently.
//
// Scheme codes verified live against mfapi.in and AMFI NAVAll.txt on 2026-10-15 (NAV dated 14-10-2026).

import type { BenchmarkDef, BenchmarkKind, BenchmarkRef, IndexKey, Plan } from './types';

export interface IndexProxy {
  readonly code: number;
  readonly name: string;
}

export interface IndexConfig {
  readonly label: string;
  readonly match: RegExp;
  readonly proxies: Readonly<Record<Plan, readonly IndexProxy[]>>;
}

export const INDEXES: Readonly<Record<IndexKey, IndexConfig>> = {
  NIFTY50: {
    label: 'Nifty 50',
    match: /\bnifty 50 index\b/i,
    proxies: {
      direct: [
        { code: 120716, name: 'UTI Nifty 50 Index Fund - Direct Plan - Growth' },
        { code: 119063, name: 'HDFC Nifty 50 Index Fund - Direct Plan - Growth Option' },
      ],
      regular: [
        { code: 100822, name: 'UTI Nifty 50 Index Fund - Regular Plan - Growth' },
        { code: 101525, name: 'HDFC Nifty 50 Index Fund - Regular Plan - Growth Option' },
      ],
    },
  },
  MIDCAP150: {
    label: 'Nifty Midcap 150',
    match: /\bmidcap 150 index\b/i,
    proxies: {
      direct: [
        { code: 147622, name: 'Motilal Oswal Nifty Midcap 150 Index Fund - Direct Plan - Growth' },
        { code: 148726, name: 'Nippon India Nifty Midcap 150 Index Fund - Direct Plan - Growth Option' },
      ],
      regular: [
        { code: 147621, name: 'Motilal Oswal Nifty Midcap 150 Index Fund - Regular Plan - Growth' },
        { code: 148723, name: 'Nippon India Nifty Midcap 150 Index Fund - Regular Plan - Growth Option' },
      ],
    },
  },
  SMALLCAP250: {
    label: 'Nifty Smallcap 250',
    match: /\bsmallcap 250 index\b/i,
    proxies: {
      direct: [
        { code: 147623, name: 'Motilal Oswal Nifty Smallcap 250 Index Fund - Direct Plan - Growth' },
        { code: 148519, name: 'Nippon India Nifty Smallcap 250 Index Fund - Direct Plan - Growth Option' },
      ],
      regular: [
        { code: 147624, name: 'Motilal Oswal Nifty Smallcap 250 Index Fund - Regular Plan - Growth' },
        { code: 148518, name: 'Nippon India Nifty Smallcap 250 Index Fund - Regular Plan - Growth Option' },
      ],
    },
  },
  SP500: {
    label: 'S&P 500',
    match: /\bs&p 500 index\b/i,
    proxies: {
      direct: [{ code: 148381, name: 'Motilal Oswal S&P 500 Index Fund - Direct Plan - Growth' }],
      regular: [{ code: 148382, name: 'Motilal Oswal S&P 500 Index Fund - Regular Plan - Growth' }],
    },
  },
  NASDAQ100: {
    label: 'Nasdaq-100',
    match: /\bnasdaq[- ]?100\b/i,
    proxies: {
      direct: [{ code: 149219, name: 'ICICI Prudential NASDAQ 100 Index Fund - Direct Plan - Growth' }],
      regular: [{ code: 149218, name: 'ICICI Prudential NASDAQ 100 Index Fund - Regular Plan - Growth' }],
    },
  },
};

const INDEX_KEYS: readonly IndexKey[] = ['NIFTY50', 'MIDCAP150', 'SMALLCAP250', 'SP500', 'NASDAQ100'];

// Variants that are not the plain index (momentum, quality, equal weight, ELSS wrappers, Nifty 500).
const VARIANT_RE = /momentum|quality|equal weight|value|alpha|low vol|elss|tax saver|top 50|\bnifty 500\b/i;

/** Which plain index an index fund tracks, from its name. 'NIFTY50' | 'MIDCAP150' | ... | null */
export function indexKeyOf(name: string | null | undefined): IndexKey | null {
  const n = name || '';
  if (VARIANT_RE.test(n)) return null;
  for (const key of INDEX_KEYS) if (INDEXES[key].match.test(n)) return key;
  return null;
}

/** The fund fields benchmark resolution reads. */
export interface BenchmarkFund {
  readonly code: number | string;
  readonly name?: string;
  readonly canonicalCategory?: string;
  readonly plan?: Plan | null;
}

/** A benchmark Meera chose by hand on the funds page. */
export interface BenchmarkOverride {
  readonly label: string;
  readonly kind: BenchmarkKind;
  readonly ref?: BenchmarkRef;
  readonly note?: string;
}

function pickProxy(
  key: IndexKey,
  plan: Plan | null | undefined,
  selfCode: number | string,
): IndexProxy | null {
  const list = INDEXES[key].proxies[plan === 'regular' ? 'regular' : 'direct'];
  return list.find((p) => p.code !== Number(selfCode)) ?? null;
}

function indexFundBenchmark(
  key: IndexKey,
  fund: BenchmarkFund,
  { label, note }: { label?: string; note?: string } = {},
): BenchmarkDef {
  const proxy = pickProxy(key, fund.plan, fund.code);
  const idxLabel = label || INDEXES[key].label;
  if (!proxy)
    return {
      label: idxLabel,
      kind: 'category_median',
      ref: null,
      note: `No other ${INDEXES[key].label} index fund is mapped; the category median is used instead.`,
    };
  const base = `Index fund NAV used for ${INDEXES[key].label}: ${proxy.name} (${proxy.code}).`;
  return {
    label: idxLabel,
    kind: 'index_fund_nav',
    ref: { schemeCode: proxy.code, name: proxy.name },
    note: note ? `${note} ${base}` : base,
    indexKey: key,
  };
}

/**
 * fund: { code, name, canonicalCategory, plan }. override: { label, kind, ref, note } saved by Meera.
 * Returns { label, kind: 'index_fund_nav' | 'price_index' | 'category_median', ref, note }.
 */
export function resolveBenchmark(
  fund: BenchmarkFund,
  { override }: { override?: BenchmarkOverride | null } = {},
): BenchmarkDef {
  if (override?.label) {
    return {
      label: override.label,
      kind: override.kind,
      ref: override.ref ?? null,
      note: override.note || 'Benchmark set by hand on the funds page.',
      overridden: true,
    };
  }
  const cat = fund.canonicalCategory || '';
  const name = fund.name || '';
  if (cat === 'index funds') {
    const key = indexKeyOf(name);
    if (key) return indexFundBenchmark(key, fund);
    return {
      label: 'Category median',
      kind: 'category_median',
      ref: null,
      note: 'This index fund tracks an index with no mapped proxy; the median of its category peers is used.',
    };
  }
  if (cat === 'large cap fund') return indexFundBenchmark('NIFTY50', fund);
  if (cat === 'mid cap fund') return indexFundBenchmark('MIDCAP150', fund);
  if (cat === 'small cap fund')
    // Nifty Smallcap 250 TRI is the AMFI tier-1 benchmark for small-cap funds (Nippon India Small Cap's
    // stated benchmark), so it is the fund's benchmark. Smallcap 100 appears in the weekly market strip.
    return indexFundBenchmark('SMALLCAP250', fund, {
      note: 'Nifty Smallcap 250 is the stated (tier-1) benchmark for small-cap funds.',
    });
  if (cat === 'short duration fund')
    return {
      label: 'Nifty Short Duration Debt Index',
      kind: 'category_median',
      ref: null,
      note: 'No public series is available for the Nifty Short Duration Debt Index, so the category median is used as the benchmark.',
    };
  if (cat === 'fof overseas') {
    if (INDEXES.NASDAQ100.match.test(name)) return indexFundBenchmark('NASDAQ100', fund);
    return indexFundBenchmark('SP500', fund, {
      note: 'S&P 500 in rupees used as the reference for this overseas fund; its own stated index may differ.',
    });
  }
  return {
    label: 'Category median',
    kind: 'category_median',
    ref: null,
    note: `No index mapping for "${cat || 'unknown'}"; the median of category peers is used.`,
  };
}
