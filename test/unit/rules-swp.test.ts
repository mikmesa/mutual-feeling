import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRules } from '../../lib/rules';
import { swp, swpCases } from '../../lib/swp';
import { rebalance } from '../../lib/rebalance';
import { blindSpots } from '../../lib/blindspots';
import { must } from '../helpers';
import type { RuleSnapshot } from '../../lib/rules';

const snap = (week_ending: string, o: Partial<RuleSnapshot> = {}): RuleSnapshot => ({
  scheme_code: 1,
  week_ending,
  ...o,
});

test('behind_peers_weeks fires at the threshold and cites weeks and numbers', () => {
  const snaps = [
    snap('2026-10-09', { selection: -1.2 }),
    snap('2026-10-02', { selection: 0.4 }),
    snap('2026-09-25', { selection: -0.3 }),
    snap('2026-09-18', { selection: -2 }),
    snap('2026-09-11', { selection: -5 }), // outside the 4 week window
  ];
  const rule = {
    id: 1,
    scheme_code: 1,
    kind: 'behind_peers_weeks',
    params: { weeks: 4, threshold: 3 },
    label: 'Lagging',
  };
  const r = must(evaluateRules([rule], snaps)[0]);
  assert.equal(r.fired, true);
  assert.match(r.reason, /3 of the last 4 weeks/);
  assert.match(r.reason, /2026-10-09 -1\.20/);
  assert.equal(r.rule, rule);
  const r2 = must(evaluateRules([{ ...rule, params: { weeks: 4, threshold: 4 } }], snaps)[0]);
  assert.equal(r2.fired, false);
});

test('rules do not fire on a flat series or when nothing is behind', () => {
  const flat = [0, 1, 2, 3].map((i) =>
    snap(`2026-10-0${9 - i}`, { selection: 0, wow: 1, cat_wow: 1, attribution: 'broad_market' }),
  );
  const out = evaluateRules(
    [
      { kind: 'behind_peers_weeks', params: { weeks: 4, threshold: 1 }, label: 'a' },
      { kind: 'fund_specific_weeks', params: { weeks: 4, threshold: 1 }, label: 'b' },
    ],
    flat,
  );
  assert.deepEqual(
    out.map((o) => o.fired),
    [false, false],
  );
});

test('behind_peers_weeks falls back to wow minus cat_wow and ignores weeks without data', () => {
  const snaps = [
    snap('2026-10-09', { wow: 1, cat_wow: 2 }),
    snap('2026-10-02', {}),
    snap('2026-09-25', { wow: 0, cat_wow: 1 }),
  ];
  const r = must(
    evaluateRules([{ kind: 'behind_peers_weeks', params: { weeks: 4, threshold: 2 }, label: 'x' }], snaps)[0],
  );
  assert.equal(r.fired, true);
  assert.match(r.reason, /2 of the last 2 weeks/);
  assert.match(r.reason, /Only 2 of 4 weeks have data/);
});

test('ytd_gap_below uses the newest snapshot with both figures; boundary is inclusive', () => {
  const rule = { kind: 'ytd_gap_below', params: { points: -3 }, label: 'YTD' };
  assert.equal(must(evaluateRules([rule], [snap('2026-10-09', { ytd: 5, cat_ytd: 8 })])[0]).fired, true);
  assert.equal(must(evaluateRules([rule], [snap('2026-10-09', { ytd: 5.01, cat_ytd: 8 })])[0]).fired, false);
  const none = must(evaluateRules([rule], [snap('2026-10-09', { ytd: null, cat_ytd: 8 })])[0]);
  assert.equal(none.fired, false);
  assert.match(none.reason, /no year to date/);
  assert.equal(must(evaluateRules([rule], [])[0]).fired, false);
});

test('fund_specific_weeks counts attribution and inactive or invalid rules never fire', () => {
  const snaps = [
    snap('2026-10-09', { attribution: 'fund_specific' }),
    snap('2026-10-02', { attribution: 'segment_wide' }),
    snap('2026-09-25', { attribution: 'fund_specific' }),
  ];
  const out = evaluateRules(
    [
      { kind: 'fund_specific_weeks', params: { weeks: 4, threshold: 2 }, label: 'own' },
      { kind: 'fund_specific_weeks', params: { weeks: 4, threshold: 2 }, label: 'off', active: false },
      { kind: 'fund_specific_weeks', params: { weeks: 2, threshold: 3 }, label: 'bad' },
      {
        scheme_code: 2,
        kind: 'fund_specific_weeks',
        params: { weeks: 4, threshold: 1 },
        label: 'other fund',
      },
    ],
    snaps,
  );
  assert.deepEqual(
    out.map((o) => o.fired),
    [true, false, false, false],
  );
  assert.match(must(out[1]).reason, /switched off/);
  assert.match(must(out[2]).reason, /not valid/);
});

test('swp: lasts, depletes, survives', () => {
  const lasts = swp({ corpus: 120000, monthly: 10000, annualReturnPct: 0, years: 1 });
  assert.deepEqual(lasts, { months_lasted: 12, end_balance: 0, years_target: 1 });
  const half = swp({ corpus: 120000, monthly: 5000, annualReturnPct: 0, years: 1 });
  assert.equal(half.months_lasted, 24);
  assert.equal(half.end_balance, 60000);
  const forever = swp({ corpus: 1200000, monthly: 1000, annualReturnPct: 12, years: 10 });
  assert.equal(forever.months_lasted, null);
  assert.ok(forever.end_balance > 1200000);
});

test('swp: monthly compounding, withdrawal at month end', () => {
  const r = swp({ corpus: 1000, monthly: 100, annualReturnPct: 12, years: 1 / 12 });
  assert.equal(r.end_balance, 910); // 1000 * 1.01 - 100
});

test('swp edge cases: zero corpus, withdrawal above corpus, rate 0, zero withdrawal, bad input', () => {
  assert.equal(swp({ corpus: 0, monthly: 100, annualReturnPct: 8, years: 5 }).months_lasted, 0);
  assert.equal(swp({ corpus: 0, monthly: 100, annualReturnPct: 8, years: 5 }).end_balance, 0);
  assert.equal(swp({ corpus: 0, monthly: 0, annualReturnPct: 8, years: 5 }).months_lasted, null);
  const big = swp({ corpus: 5000, monthly: 6000, annualReturnPct: 12, years: 2 });
  assert.deepEqual(big, { months_lasted: 0, end_balance: 0, years_target: 2 });
  assert.equal(swp({ corpus: 1000, monthly: 0, annualReturnPct: 0, years: 3 }).end_balance, 1000);
  assert.equal(swp({ corpus: '5000', monthly: '1000', annualReturnPct: '0', years: '1' }).months_lasted, 5);
  for (const bad of [
    { corpus: -1 },
    { monthly: -1 },
    { annualReturnPct: -1 },
    { years: -1 },
    { corpus: NaN },
    { monthly: Infinity },
    { years: 'x' },
    { corpus: '' },
  ])
    assert.throws(
      () => swp({ corpus: 1000, monthly: 10, annualReturnPct: 5, years: 1, ...bad }),
      /must be a finite number/,
    );
});

test('swpCases returns three cases by default, ordered by return', () => {
  const cases = swpCases({ corpus: 1000000, monthly: 10000, years: 10 });
  assert.deepEqual(
    cases.map((c) => c.annualReturnPct),
    [4, 8, 12],
  );
  assert.ok(must(cases[0]).end_balance < must(cases[1]).end_balance);
  assert.ok(must(cases[1]).end_balance < must(cases[2]).end_balance);
  assert.equal(swpCases({ corpus: 10, monthly: 1, years: 1 }, [0]).length, 1);
});

test('rebalance: status and gap, array or object targets, missing sector counts as zero', () => {
  const lt = {
    sectors: [
      { sector: 'Banking', weight: 32.5, byFund: [] },
      { sector: 'IT', weight: 8, byFund: [] },
    ],
  };
  const out = rebalance({
    lookThrough: lt,
    targets: [
      { sector: 'Banking', min: 15, max: 30 },
      { sector: 'it', min: 10, max: 20 },
      { sector: 'Pharma', min: 5, max: 10 },
      { sector: 'Auto', min: 0, max: 10 },
    ],
  });
  assert.deepEqual(
    out.map((o) => [o.sector, o.actual, o.status, o.gap]),
    [
      ['Banking', 32.5, 'over', 2.5],
      ['it', 8, 'under', -2],
      ['Pharma', 0, 'under', -5],
      ['Auto', 0, 'within', 0],
    ],
  );
  const asObj = rebalance({ lookThrough: lt, targets: { Banking: { min: 30, max: 40 } } });
  assert.equal(must(asObj[0]).status, 'within');
  assert.throws(
    () => rebalance({ lookThrough: lt, targets: [{ sector: 'X', min: 10, max: 5 }] }),
    /min <= max/,
  );
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(out)));
});

test('blindSpots is a fixed six item checklist that mentions the disclosure date', () => {
  const a = blindSpots({ name: 'Fund A' }, { asOf: '2026-09-30' });
  const b = blindSpots({ name: 'Fund B' }, {});
  assert.deepEqual(
    a.map((x) => x.id),
    b.map((x) => x.id),
  );
  assert.equal(a.length, 6);
  assert.ok(a.every((x) => x.id && x.label && x.why));
  assert.match(must(a.find((x) => x.id === 'sector_event')).why, /2026-09-30/);
  assert.match(must(b.find((x) => x.id === 'sector_event')).why, /no disclosure date/);
});
