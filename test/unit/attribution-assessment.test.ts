import test from 'node:test';
import assert from 'node:assert/strict';
import { attribute, windowFacts } from '../../lib/attribution';
import { assess } from '../../lib/assessment';
import { LABELS } from '../../lib/config';
import { clone, must } from '../helpers';
import type { AssessFund, AssessSnapshot } from '../../lib/types';

test('attribution: fund_specific when |selection| > tol, both directions', () => {
  const up = attribute({ F: 3, B: 1, C: 1.2, kind: 'equity' });
  assert.deepEqual([up.market, up.segment, up.selection], [1, 0.2, 1.8]);
  assert.equal(up.class, 'fund_specific');
  assert.equal(up.direction, 'outperformed_peers');
  const down = attribute({ F: -2, B: -0.5, C: -0.6, kind: 'equity' });
  assert.equal(down.class, 'fund_specific');
  assert.equal(down.direction, 'lagged_peers');
  assert.equal(down.selection, -1.4);
});

test('attribution: segment_wide when selection is small but the segment beat or lagged the index', () => {
  const r = attribute({ F: -2.1, B: -0.5, C: -2.0, kind: 'equity' });
  assert.equal(r.segment, -1.5);
  assert.equal(r.selection, -0.1);
  assert.equal(r.class, 'segment_wide');
  assert.equal(r.direction, 'segment_lagged_index');
});

test('attribution: broad_market when the fund tracks peers and peers track the index', () => {
  const r = attribute({ F: -2.4, B: -2.5, C: -2.3, kind: 'equity' });
  assert.equal(r.class, 'broad_market');
  assert.equal(r.direction, 'market_down');
});

test('attribution: tolerance boundary and per-kind tolerance (debt 0.10, overseas 1.0)', () => {
  assert.equal(attribute({ F: 1.75, B: 1, C: 1, kind: 'equity' }).class, 'broad_market'); // exactly tol
  assert.equal(attribute({ F: 1.76, B: 1, C: 1, kind: 'equity' }).class, 'fund_specific');
  assert.equal(attribute({ F: 0.25, B: 0.1, C: 0.1, kind: 'debt' }).class, 'fund_specific');
  assert.equal(attribute({ F: 1.9, B: 1, C: 1, kind: 'overseas' }).class, 'broad_market');
});

test('attribution: no category median means nothing is attributed; no benchmark still classifies vs peers', () => {
  const r = attribute({ F: 1, B: 0.5, C: null });
  assert.equal(r.class, null);
  assert.equal(r.selection, null);
  assert.equal(r.vsBenchmark, 0.5);
  const nb = attribute({ F: 1, B: null, C: 0.9 });
  assert.equal(nb.class, 'broad_market');
  assert.equal(nb.direction, 'with_peers');
  assert.equal(nb.market, null);
});

test('windowFacts covers all three windows', () => {
  const w = windowFacts({
    fund: { wow: 1, mom: 2, ytd: 3 },
    bm: { wow: 1, mom: 1, ytd: 1 },
    cat: { wow: 1, mom: 2, ytd: 6 },
    kind: 'equity',
  });
  assert.equal(w.wow.class, 'broad_market');
  assert.equal(w.mom.class, 'segment_wide');
  assert.equal(w.ytd.class, 'fund_specific');
  assert.equal(w.ytd.selection, -3);
});

// --- assessment

type Snap = AssessSnapshot & { week_ending?: string };
const snap = (o: Snap = {}): Snap => ({
  ytd: 10,
  bm_ytd: 10,
  cat_ytd: 10,
  peer_count: 10,
  selection: 0,
  ...o,
});
const fund = (code: number, o: Partial<AssessFund> = {}): AssessFund => ({
  code,
  name: `Fund ${code} - Direct Plan - Growth`,
  kind: 'equity',
  canonicalCategory: 'large cap fund',
  monthlySip: null,
  snapshot: snap(o.snapshot),
  ...o,
  ...(o.snapshot ? { snapshot: snap(o.snapshot) } : {}),
});
const weeks = (...sels: (number | null)[]): Snap[] =>
  sels.map((selection, i) =>
    snap({ selection, week_ending: `2026-10-${String(9 - 7 * i).padStart(2, '0')}` }),
  );

test('assessment: No action needed', () => {
  const r = assess({ funds: [fund(1), fund(2)], history: { 1: weeks(0, 0, 0, 0), 2: weeks(-1, 0, 0, 0) } });
  assert.equal(r.label, LABELS.none);
  assert.deepEqual(r.watch, []);
  assert.match(r.reason, /No fund has trailed its peers in 3 of the last 4 weeks/);
});

test('assessment: one fund worth watching from persistence (3 of 4 weeks below -tol)', () => {
  const r = assess({
    funds: [fund(1), fund(2)],
    history: { 1: weeks(-1, -0.8, 0.2, -2), 2: weeks(0, 0, 0, 0) },
  });
  assert.equal(r.label, LABELS.one);
  assert.deepEqual(r.watch, [1]);
  assert.match(r.reason, /trailed its peers in 3 of the last 4 weeks/);
  assert.equal(r.details.rule, 'one_watch');
});

test('assessment: 2 of 4 weeks is not persistent', () => {
  const r = assess({ funds: [fund(1)], history: { 1: weeks(-1, -0.8, 0.2, 0.3) } });
  assert.equal(r.label, LABELS.none);
});

test('assessment: one fund worth watching from YTD selection, equity 3 pp and debt 0.5 pp', () => {
  const eq = assess({
    funds: [fund(1, { snapshot: { ytd: 5, bm_ytd: 5, cat_ytd: 8.1 } })],
    history: { 1: weeks(0) },
  });
  assert.equal(eq.label, LABELS.one);
  assert.match(eq.reason, /3\.10 points behind its peers this year/);
  const eqOk = assess({
    funds: [fund(1, { snapshot: { ytd: 5, bm_ytd: 5, cat_ytd: 8 } })],
    history: { 1: weeks(0) },
  });
  assert.equal(eqOk.label, LABELS.none);
  const debt = assess({
    funds: [fund(1, { kind: 'debt', snapshot: { ytd: 5, cat_ytd: 5.6, bm_ytd: 5.6 } })],
    history: { 1: weeks(0) },
  });
  assert.equal(debt.label, LABELS.one);
});

test('assessment: limited peer data never triggers a YTD watch', () => {
  const r = assess({
    funds: [fund(1, { snapshot: { ytd: 0, bm_ytd: 0, cat_ytd: 10, peer_count: 3 } })],
    history: { 1: weeks(null) },
  });
  assert.equal(must(r.details.funds[0]).ytdSelection, null);
  assert.equal(r.label, LABELS.none);
});

test('assessment: two watch funds -> Consider reviewing your allocation', () => {
  const r = assess({
    funds: [fund(1), fund(2), fund(3)],
    history: { 1: weeks(-1, -1, -1, 0), 2: weeks(-2, -2, -2, -2), 3: weeks(0) },
  });
  assert.equal(r.label, LABELS.review);
  assert.equal(r.details.rule, 'two_or_more_watch');
  assert.deepEqual(r.watch, [1, 2]);
});

test('assessment: small cap above half the SIP and on watch -> review', () => {
  const funds = [
    fund(1, { canonicalCategory: 'small cap fund', monthlySip: 6000 }),
    fund(2, { monthlySip: 2000 }),
    fund(3, { monthlySip: 2000 }),
  ];
  const r = assess({ funds, history: { 1: weeks(-1, -1, -1, -1), 2: weeks(0), 3: weeks(0) } });
  assert.equal(r.label, LABELS.review);
  assert.equal(r.details.rule, 'small_cap_concentration');
  assert.match(r.reason, /60 percent/);
  assert.equal(must(r.details.weights[0]).weight, 0.6);
  assert.equal(must(r.details.weights[0]).basis, 'monthly_sip');
  // Same watch with small cap at 40 percent is just one fund worth watching.
  must(funds[0]).monthlySip = 4000;
  must(funds[1]).monthlySip = 3000;
  must(funds[2]).monthlySip = 3000;
  assert.equal(
    assess({ funds, history: { 1: weeks(-1, -1, -1, -1), 2: weeks(0), 3: weeks(0) } }).label,
    LABELS.one,
  );
});

test('assessment: portfolio YTD more than 3 pp below the benchmark mix -> review', () => {
  const funds = [
    fund(1, { snapshot: { ytd: 2, bm_ytd: 6, cat_ytd: 2 } }),
    fund(2, { snapshot: { ytd: 4, bm_ytd: 7, cat_ytd: 4 } }),
  ];
  const r = assess({ funds, history: { 1: weeks(0), 2: weeks(0) } });
  assert.equal(r.details.portfolioYtd, 3);
  assert.equal(r.details.benchmarkMixYtd, 6.5);
  assert.equal(r.label, LABELS.review);
  assert.equal(r.details.rule, 'portfolio_gap');
  assert.match(r.reason, /3\.50 points behind/);
});

test('assessment is deterministic', () => {
  const input = {
    funds: [fund(1), fund(2, { snapshot: { ytd: 1, cat_ytd: 9 } })],
    history: { 1: weeks(-1, -1, -1), 2: weeks(0) },
  };
  assert.deepEqual(assess(input), assess(clone(input)));
});
