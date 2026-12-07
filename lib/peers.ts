// Category average (spec 3.4). Peers = AMFI schemes in the same canonical category, same plan type, growth
// option, excluding the fund itself, at most `maxPeers` in a stable alphabetical order. Index funds are
// narrowed to schemes tracking the same index. The median is the "category average" used for attribution.

import { returnsFor, round2, WINDOWS } from './returns';
import { isGrowth } from './categories';
import { indexKeyOf } from './benchmarks';
import { mapLimit } from './http';
import { THRESHOLDS } from './config';
import { shiftDays } from './dates';
import { firstNonZero } from './guards';
import type {
  CategoryAverage,
  IndexKey,
  NavSeries,
  PeerCache,
  PeerCandidate,
  PeerReturns,
  Plan,
  ReturnWindow,
  WindowValues,
} from './types';

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  const hi = s[m] ?? null;
  const lo = s[m - 1] ?? null;
  if (s.length % 2 === 1 || hi == null || lo == null) return hi;
  return (lo + hi) / 2;
}

export function mean(xs: readonly number[]): number | null {
  return xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** The fund fields peer selection reads. */
export interface PeerFund {
  readonly code: number | string;
  readonly name: string;
  readonly canonicalCategory: string;
  readonly plan: Plan | null;
}

export interface PeerSelection<P extends PeerCandidate> {
  candidates: P[];
  total: number;
  indexKey: IndexKey | null;
}

/** Peer candidates from the AMFI universe, before any NAV history is fetched. */
export function selectPeers<P extends PeerCandidate>(
  fund: PeerFund,
  universe: readonly P[] | null | undefined,
  { maxPeers = THRESHOLDS.maxPeers, asOf }: { maxPeers?: number; asOf?: string } = {},
): PeerSelection<P> {
  const code = Number(fund.code);
  const indexKey = fund.canonicalCategory === 'index funds' ? indexKeyOf(fund.name) : null;
  const minDate = asOf ? shiftDays(asOf, -10) : null; // drop schemes that stopped publishing
  const seen = new Set<number>();
  const peers = (universe ?? [])
    .filter(
      (u) =>
        u.canonicalCategory === fund.canonicalCategory &&
        u.plan === fund.plan &&
        u.code !== code &&
        isGrowth(u.name, u.option) &&
        (!minDate || !u.date || u.date >= minDate) &&
        (fund.canonicalCategory !== 'index funds' || (indexKey && indexKeyOf(u.name) === indexKey)),
    )
    .filter((u) => (seen.has(u.code) ? false : Boolean(seen.add(u.code))))
    .sort((a, b) => firstNonZero(a.name.localeCompare(b.name), a.code - b.code));
  return { candidates: peers.slice(0, maxPeers), total: peers.length, indexKey };
}

type PeerResult = PeerReturns & { code: number };

/**
 * fund: { code, name, canonicalCategory, plan }. getSeries(code) -> ascending series.
 * cache: optional { get(key), set(key, value) } (async), keyed `${code}:${asOf}`.
 * Returns { median: {wow,mom,ytd}, mean: {...}, peerCount, peers: [codes], note, counts }.
 */
export async function categoryAverage({
  fund,
  universe,
  getSeries,
  asOf,
  maxPeers = THRESHOLDS.maxPeers,
  concurrency = THRESHOLDS.peerConcurrency,
  cache,
}: {
  fund: PeerFund;
  universe: readonly PeerCandidate[] | null | undefined;
  getSeries: (code: number) => Promise<NavSeries>;
  asOf: string;
  maxPeers?: number;
  concurrency?: number;
  cache?: PeerCache | null;
}): Promise<CategoryAverage> {
  const { candidates, total, indexKey } = selectPeers(fund, universe, { maxPeers, asOf });
  const results = await mapLimit(candidates, concurrency, async (p): Promise<PeerResult | null> => {
    const key = `${p.code}:${asOf}`;
    try {
      if (cache) {
        const hit = await cache.get(key);
        // Only a complete value is trusted. Entries cached before this rule (lag > 0) are refetched.
        if (hit?.lagDays === 0) return { code: p.code, ...hit };
      }
      const series = await getSeries(p.code);
      const r = returnsFor(series, asOf);
      const value: PeerReturns = { wow: r.wow, mom: r.mom, ytd: r.ytd, lagDays: r.lagDays };
      // A peer that has not yet published its NAV for asOf is not cached, so a later run picks up the
      // complete week instead of reusing a shorter window forever (QA-09).
      if (cache && value.lagDays === 0) await cache.set(key, value);
      return { code: p.code, ...value };
    } catch {
      return null;
    }
  });
  // A peer whose NAV is stale relative to asOf would compare different weeks, so it is left out.
  const usable = results.filter(
    (r): r is PeerResult =>
      r?.lagDays != null && r.lagDays <= THRESHOLDS.staleLagDays && WINDOWS.some((w) => r[w] != null),
  );
  const pick = (fn: (w: ReturnWindow) => number | null): WindowValues => ({
    wow: fn('wow'),
    mom: fn('mom'),
    ytd: fn('ytd'),
  });
  const values = (w: ReturnWindow): number[] => usable.map((r) => r[w]).filter((x): x is number => x != null);
  const med = pick((w) => round2(median(values(w))));
  const avg = pick((w) => round2(mean(values(w))));
  const counts = { wow: values('wow').length, mom: values('mom').length, ytd: values('ytd').length };
  const peerCount = usable.length;
  const notes: string[] = [];
  if (fund.canonicalCategory === 'index funds')
    notes.push(
      indexKey
        ? `Peers narrowed to index funds tracking the same index.`
        : 'Index not recognised from the name.',
    );
  if (total > candidates.length)
    notes.push(`First ${candidates.length} of ${total} peers used (alphabetical).`);
  if (peerCount < THRESHOLDS.minPeers) notes.push('limited peer data');
  return {
    median: med,
    mean: avg,
    peerCount,
    peers: usable.map((r) => r.code),
    counts,
    limited: peerCount < THRESHOLDS.minPeers,
    note: notes.join(' ') || null,
  };
}
