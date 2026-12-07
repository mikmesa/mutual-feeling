import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryAverage, selectPeers, median } from '../../lib/peers';
import { resolveBenchmark, indexKeyOf } from '../../lib/benchmarks';
import type { PeerFund } from '../../lib/peers';
import type { NavPoint, PeerCandidate, PeerReturns, Plan } from '../../lib/types';
import { must, schemeCodeOf } from '../helpers';

const AS_OF = '2026-10-09';
// A series whose WoW return is exactly `wow` percent (base on 2 Oct, end on 9 Oct), YTD and MoM = 2 * wow.
function seriesWith(wow: number, { end = AS_OF }: { end?: string } = {}): NavPoint[] {
  return [
    { d: '2025-12-31', nav: 100 },
    { d: '2026-09-09', nav: 100 },
    { d: '2026-10-02', nav: 100 * (1 + wow / 100) },
    { d: end, nav: 100 * (1 + wow / 100) ** 2 },
  ];
}

const uni = (
  code: number,
  name: string,
  canonicalCategory: string,
  plan: Plan | null = 'direct',
  option = 'Growth',
  date = AS_OF,
): PeerCandidate => ({
  code,
  name,
  canonicalCategory,
  plan,
  option,
  date,
});

const FUND: PeerFund = {
  code: 1,
  name: 'Me Mid Cap Fund - Direct Plan - Growth',
  canonicalCategory: 'mid cap fund',
  plan: 'direct',
};

test('selectPeers: same category and plan, growth only, excludes self, alphabetical, capped', () => {
  const universe = [
    uni(1, 'Me Mid Cap Fund', 'mid cap fund'), // self
    uni(5, 'Echo Mid Cap', 'mid cap fund'),
    uni(2, 'Bravo Mid Cap', 'mid cap fund'),
    uni(3, 'Alpha Mid Cap', 'mid cap fund', 'regular'), // wrong plan
    uni(4, 'Delta Mid Cap', 'mid cap fund', 'direct', 'IDCW'), // IDCW
    uni(6, 'Charlie Mid Cap', 'mid cap fund'),
    uni(7, 'Zulu Small Cap', 'small cap fund'), // other category
    uni(8, 'Foxtrot Mid Cap', 'mid cap fund', 'direct', 'Growth', '2026-08-01'), // stopped publishing
    uni(9, 'Golf Mid Cap', 'mid cap fund', null), // unknown plan
  ];
  const { candidates, total } = selectPeers(FUND, universe, { asOf: AS_OF });
  assert.deepEqual(
    candidates.map((p) => p.code),
    [2, 6, 5],
  );
  assert.equal(total, 3);
  const capped = selectPeers(FUND, universe, { asOf: AS_OF, maxPeers: 2 });
  assert.deepEqual(
    capped.candidates.map((p) => p.code),
    [2, 6],
  );
});

test('selectPeers: index funds are narrowed to the same index (variants excluded)', () => {
  const fund: PeerFund = {
    code: 120716,
    name: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    canonicalCategory: 'index funds',
    plan: 'direct',
  };
  const universe = [
    uni(119063, 'HDFC Nifty 50 Index Fund', 'index funds'),
    uni(146376, 'DSP Nifty 50 Index Fund', 'index funds'),
    uni(152916, 'Kotak Nifty 50 Momentum Index Fund', 'index funds'),
    uni(147622, 'Motilal Oswal Nifty Midcap 150 Index Fund', 'index funds'),
    uni(151165, '360 ONE ELSS Tax Saver Nifty 50 Index Fund', 'index funds'),
    uni(149219, 'ICICI Prudential NASDAQ 100 Index Fund', 'index funds'),
  ];
  const { candidates } = selectPeers(fund, universe, { asOf: AS_OF });
  assert.deepEqual(candidates.map((p) => p.code).sort(), [119063, 146376]);
});

test('median and mean', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
});

test('categoryAverage: median and mean, peer count, cache, stale peers dropped', async () => {
  const wows: Record<number, number> = { 2: 1, 5: 2, 6: 3, 10: 4, 11: 10 };
  const universe = [
    ...Object.keys(wows).map((c) => uni(Number(c), `Peer ${c} Mid Cap`, 'mid cap fund')),
    uni(12, 'Stale Mid Cap', 'mid cap fund'),
  ];
  const fetched: number[] = [];
  const getSeries = async (code: number): Promise<NavPoint[]> => {
    fetched.push(code);
    if (code === 12) return seriesWith(50, { end: '2026-10-02' }); // lags 7 days -> dropped
    return seriesWith(must(wows[code]));
  };
  const store = new Map<string, PeerReturns>();
  const cache = {
    get: async (k: string): Promise<PeerReturns | null> => store.get(k) ?? null,
    set: async (k: string, v: PeerReturns): Promise<unknown> => store.set(k, v),
  };
  const r = await categoryAverage({ fund: FUND, universe, getSeries, asOf: AS_OF, cache });
  assert.equal(r.peerCount, 5);
  assert.equal(r.median.wow, 3);
  assert.equal(r.mean.wow, 4);
  assert.equal(r.limited, false);
  assert.equal(r.peers.includes(12), false);
  assert.equal(store.has(`2:${AS_OF}`), true);
  // QA-09: a peer that had not published for asOf is never cached, so a later run re-fetches it and can
  // pick up the complete week. Complete peers are served from the cache: only the stale one is fetched.
  assert.equal(store.has(`12:${AS_OF}`), false);
  const before = fetched.length;
  await categoryAverage({ fund: FUND, universe, getSeries, asOf: AS_OF, cache });
  assert.deepEqual(fetched.slice(before), [12]);
});

test('categoryAverage: a stale entry already in the cache (from before QA-09) is ignored and refetched', async () => {
  const universe = [2, 5, 6, 10, 11].map((c) => uni(c, `Peer ${c} Mid Cap`, 'mid cap fund'));
  const fetched: number[] = [];
  const store = new Map<string, PeerReturns>([[`2:${AS_OF}`, { wow: 99, mom: 99, ytd: 99, lagDays: 1 }]]);
  const cache = {
    get: async (k: string): Promise<PeerReturns | null> => store.get(k) ?? null,
    set: async (k: string, v: PeerReturns): Promise<unknown> => store.set(k, v),
  };
  const r = await categoryAverage({
    fund: FUND,
    universe,
    asOf: AS_OF,
    cache,
    getSeries: async (code: number): Promise<NavPoint[]> => {
      fetched.push(code);
      return seriesWith(1);
    },
  });
  assert.equal(fetched.includes(2), true);
  assert.equal(r.median.wow, 1);
  assert.equal(store.get(`2:${AS_OF}`)?.lagDays, 0);
});

test('categoryAverage: peer count guard below 5 flags limited peer data', async () => {
  const universe = [1, 2, 3, 4].map((i) => uni(100 + i, `P${i} Mid Cap`, 'mid cap fund'));
  const r = await categoryAverage({
    fund: FUND,
    universe,
    getSeries: async () => seriesWith(1),
    asOf: AS_OF,
  });
  assert.equal(r.peerCount, 4);
  assert.equal(r.limited, true);
  assert.match(must(r.note), /limited peer data/);
});

test('categoryAverage: concurrency limit and failing peers', async () => {
  const universe = Array.from({ length: 12 }, (_, i) =>
    uni(200 + i, `P${String(i).padStart(2, '0')} Mid Cap`, 'mid cap fund'),
  );
  let inFlight = 0;
  let maxInFlight = 0;
  const r = await categoryAverage({
    fund: FUND,
    universe,
    asOf: AS_OF,
    concurrency: 3,
    getSeries: async (code) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((res) => setTimeout(res, 2));
      inFlight--;
      if (code === 200) throw new Error('boom');
      return seriesWith(1);
    },
  });
  assert.equal(maxInFlight, 3);
  assert.equal(r.peerCount, 11);
});

test('resolveBenchmark: large cap, mid cap and the Nifty 50 index fund (never itself)', () => {
  const lc = resolveBenchmark({
    code: 1,
    name: 'X Large Cap - Direct Plan - Growth',
    canonicalCategory: 'large cap fund',
    plan: 'direct',
  });
  assert.equal(lc.label, 'Nifty 50');
  assert.equal(lc.kind, 'index_fund_nav');
  assert.equal(schemeCodeOf(lc.ref), 120716);
  const self = resolveBenchmark({
    code: 120716,
    name: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    canonicalCategory: 'index funds',
    plan: 'direct',
  });
  assert.equal(schemeCodeOf(self.ref), 119063);
  const mc = resolveBenchmark({ code: 2, name: 'Y', canonicalCategory: 'mid cap fund', plan: 'direct' });
  assert.equal(mc.label, 'Nifty Midcap 150');
  assert.equal(schemeCodeOf(mc.ref), 147622);
});

test('resolveBenchmark: regular plans get regular-plan proxies', () => {
  const r = resolveBenchmark({ code: 3, name: 'Z', canonicalCategory: 'mid cap fund', plan: 'regular' });
  assert.equal(schemeCodeOf(r.ref), 147621);
});

test('resolveBenchmark: fallback notes for small cap, short duration, overseas and unknown categories', () => {
  const sc = resolveBenchmark({ code: 4, name: 'S', canonicalCategory: 'small cap fund', plan: 'direct' });
  assert.equal(sc.label, 'Nifty Smallcap 100');
  assert.match(sc.note, /Nifty Smallcap 250 used as the proxy for Smallcap 100/);
  assert.equal(schemeCodeOf(sc.ref), 147623);

  const sd = resolveBenchmark({
    code: 5,
    name: 'D',
    canonicalCategory: 'short duration fund',
    plan: 'direct',
  });
  assert.equal(sd.kind, 'category_median');
  assert.match(sd.note, /No public series/);

  const fof = resolveBenchmark({
    code: 6,
    name: 'Franklin U. S. Opportunities FoF',
    canonicalCategory: 'fof overseas',
    plan: 'direct',
  });
  assert.equal(fof.label, 'S&P 500');
  assert.equal(schemeCodeOf(fof.ref), 148381);
  assert.match(fof.note, /may differ/);

  const nq = resolveBenchmark({
    code: 7,
    name: 'Axis NASDAQ 100 US Specific Equity Passive FOF',
    canonicalCategory: 'fof overseas',
    plan: 'direct',
  });
  assert.equal(schemeCodeOf(nq.ref), 149219);

  const other = resolveBenchmark({ code: 8, name: 'Q', canonicalCategory: 'flexi cap fund', plan: 'direct' });
  assert.equal(other.kind, 'category_median');
  assert.match(other.note, /No index mapping/);
});

test('resolveBenchmark: a saved override wins', () => {
  const r = resolveBenchmark(
    { code: 9, name: 'Q', canonicalCategory: 'mid cap fund', plan: 'direct' },
    { override: { label: 'Nifty 500', kind: 'index_fund_nav', ref: { schemeCode: 123 } } },
  );
  assert.equal(r.label, 'Nifty 500');
  assert.equal(r.overridden, true);
  assert.match(r.note, /set by hand/);
});

test('indexKeyOf', () => {
  assert.equal(indexKeyOf('UTI Nifty 50 Index Fund'), 'NIFTY50');
  assert.equal(indexKeyOf('Kotak Nifty 50 Momentum Index Fund'), null);
  assert.equal(indexKeyOf('ICICI Prudential NASDAQ 100 Index Fund'), 'NASDAQ100');
  assert.equal(indexKeyOf('Nippon India Nifty Smallcap 250 Index Fund'), 'SMALLCAP250');
});
