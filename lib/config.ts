// Thresholds, labels and index symbols. Every rule in the processing layer reads its numbers from here,
// so a reviewer can change a threshold in one place and the tests show what moves.

import type { AssessmentLabel, FundKind, MarketIndexKey } from './types';

export const THRESHOLDS = {
  // Attribution tolerance in percentage points, per fund kind (spec 3.5).
  // Index funds are judged like equity; a debt index fund would be rare in this portfolio.
  tol: { equity: 0.75, debt: 0.1, overseas: 1.0, index: 0.75 } satisfies Record<FundKind, number>,
  // A fund is "watch" when its year-to-date return trails its category median by more than this (spec 3.6).
  // Overseas and index funds use the equity figure.
  watchYtdPp: { equity: 3, debt: 0.5, overseas: 3, index: 3 } satisfies Record<FundKind, number>,
  // A fund is "watch" when selection < -tol in at least `min` of the last `window` weekly snapshots.
  persistence: { window: 4, min: 3 },
  // Portfolio YTD more than this many points below the benchmark mix triggers a review.
  portfolioGapPp: 3,
  // One segment (small cap) above this share of SIP value, and itself on watch, triggers a review.
  segmentShareMax: 0.5,
  // A series whose latest NAV is more than this many days before the fund's as-of date is flagged stale.
  staleLagDays: 3,
  // Below this many peers the category average is reported as "limited peer data" and not attributed on.
  minPeers: 5,
  maxPeers: 40,
  peerConcurrency: 6,
} as const;

export const LABELS = {
  none: 'No action needed',
  one: 'One fund worth watching',
  review: 'Consider reviewing your allocation',
} as const satisfies Record<string, AssessmentLabel>;

export interface IndexFund {
  readonly code: number;
  readonly name: string;
}

export interface MarketIndexConfig {
  readonly label: string;
  readonly yahoo: readonly string[];
  readonly proxyLabel?: string;
  readonly fund: IndexFund;
}

// Market strip indices. Yahoo is best-effort (it rate-limits and ^CNXSC returns a single point), so each
// index carries a fallback chain: an alternative Yahoo symbol, then a direct-growth index fund NAV from mfapi.
// Fund codes verified live against mfapi.in and AMFI NAVAll.txt on 2026-10-15.
export const INDEX_SYMBOLS: Readonly<Record<MarketIndexKey, MarketIndexConfig>> = {
  NIFTY50: {
    label: 'Nifty 50',
    yahoo: ['^NSEI'],
    fund: { code: 120716, name: 'UTI Nifty 50 Index Fund - Direct Plan - Growth' },
  },
  MIDCAP150: {
    label: 'Nifty Midcap 150',
    yahoo: ['NIFTYMIDCAP150.NS'],
    fund: { code: 147622, name: 'Motilal Oswal Nifty Midcap 150 Index Fund - Direct Plan - Growth' },
  },
  SMALLCAP100: {
    label: 'Nifty Smallcap 100',
    // ^CNXSC returns about one point per range and is unusable, so the Nifty Smallcap 100 ETF's daily NAV
    // (public AMFI data via mfapi) measures the index: the real index, after the ETF's small costs.
    yahoo: ['^CNXSC'],
    fund: { code: 153837, name: 'Zerodha CASE Nifty Smallcap 100 ETF - Direct Plan' },
  },
};

/** The market strip keys in display order. */
export const MARKET_KEYS: readonly MarketIndexKey[] = ['NIFTY50', 'MIDCAP150', 'SMALLCAP100'];

export const FOOTER = 'This is a plain-language summary of public data, not investment advice.';

// Versions stamped on every stored report, so an old report says which rules and maths produced it.
export const CALC_VERSION = 'calc-2026.12.2';
export const RULES_VERSION = 'rules-2026.12.2';
