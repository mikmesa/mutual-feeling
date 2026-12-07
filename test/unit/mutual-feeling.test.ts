// Mutual Feeling additions: long-window returns, data-quality rule DQ-1, owner session, Postgres driver choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { longReturnsFor, monthsBack, returnsFor, round2 } from '../../lib/returns';
import { assess } from '../../lib/assessment';
import { LABELS, RULES_VERSION } from '../../lib/config';
import { authMode, makeSession, passcodeMatches, sessionValid } from '../../lib/session';
import type { AssessFund } from '../../lib/types';

const pt = (d: string, nav: number): { d: string; nav: number } => ({ d, nav });

// ---- returns: the brief's worked examples

test('return: 100 -> 105 is 5.00 percent', () => {
  const r = returnsFor([pt('2026-11-27', 100), pt('2026-12-04', 105)], '2026-12-04');
  assert.equal(r.wow, 5);
});

test('return: negative and zero changes', () => {
  assert.equal(returnsFor([pt('2026-11-27', 100), pt('2026-12-04', 97)], '2026-12-04').wow, -3);
  assert.equal(returnsFor([pt('2026-11-27', 100), pt('2026-12-04', 100)], '2026-12-04').wow, 0);
});

test('return: four days of history is not enough for a week', () => {
  const r = returnsFor(
    [pt('2026-12-01', 10), pt('2026-12-02', 10.1), pt('2026-12-03', 10.2), pt('2026-12-04', 10.3)],
    '2026-12-04',
  );
  assert.equal(r.wow, null);
});

test('excess return is percentage points: fund -3, benchmark -2 -> -1 pp', () => {
  assert.equal(round2(-3 - -2), -1);
});

// ---- long windows

test('monthsBack clamps to month end and handles leap years', () => {
  assert.equal(monthsBack('2026-05-31', 3), '2026-02-28');
  assert.equal(monthsBack('2028-05-31', 3), '2028-02-29');
  assert.equal(monthsBack('2026-01-15', 1), '2025-12-15');
  assert.equal(monthsBack('2026-12-04', 36), '2023-12-04');
});

test('long returns: 3m, 6m, 1y point-to-point and 3y CAGR', () => {
  const s = [
    pt('2023-12-04', 100),
    pt('2025-12-04', 120),
    pt('2026-06-04', 125),
    pt('2026-09-04', 130),
    pt('2026-12-04', 133.1),
  ];
  const r = longReturnsFor(s, '2026-12-04');
  assert.equal(r.values.m3, round2((133.1 / 130 - 1) * 100));
  assert.equal(r.values.m6, round2((133.1 / 125 - 1) * 100));
  assert.equal(r.values.y1, round2((133.1 / 120 - 1) * 100));
  const years = 1096 / 365;
  assert.equal(r.values.y3, round2((Math.pow(1.331, 1 / years) - 1) * 100));
  assert.equal(r.bases.y3.d, '2023-12-04');
});

test('long returns: insufficient history and stale base dates give null, never zero', () => {
  const young = longReturnsFor([pt('2026-10-01', 10), pt('2026-12-04', 11)], '2026-12-04');
  assert.equal(young.values.m6, null);
  assert.equal(young.values.y3, null);
  // NAV missing for weeks around the 3-month base date: the nearest earlier NAV is too far away.
  const gappy = longReturnsFor([pt('2026-08-01', 10), pt('2026-12-04', 11)], '2026-12-04');
  assert.equal(gappy.values.m3, null);
});

test('long returns: weekend base date uses the previous business day', () => {
  // 2026-09-05 is a Saturday; the Friday NAV is used.
  const r = longReturnsFor([pt('2026-09-04', 100), pt('2026-12-05', 110)], '2026-12-05');
  assert.equal(r.bases.m3.target, '2026-09-05');
  assert.equal(r.bases.m3.d, '2026-09-04');
  assert.equal(r.values.m3, 10);
});

// ---- DQ-1: never falsely reassuring

const quiet = (code: number, extra: Partial<NonNullable<AssessFund['snapshot']>> = {}): AssessFund => ({
  code,
  name: `Fund ${code} - Direct Plan - Growth`,
  kind: 'equity',
  snapshot: {
    wow: 0.5,
    ytd: 8,
    bm_wow: 0.4,
    bm_ytd: 7.5,
    cat_ytd: 7.8,
    peer_count: 20,
    selection: 0.1,
    lag_days: 0,
    ...extra,
  },
});

test('DQ-1: clean data and nothing on watch -> No action needed, not inconclusive', () => {
  const a = assess({ funds: [quiet(1), quiet(2)] });
  assert.equal(a.label, LABELS.none);
  assert.equal(a.details.inconclusive, false);
  assert.equal(a.details.rulesVersion, RULES_VERSION);
});

test('QA-18: PUBLIC_READS=1 with a passcode keeps reads public and locks writes', () => {
  assert.equal(authMode({ APP_PASSCODE: 'x', PUBLIC_READS: '1' }), 'writes');
  assert.equal(authMode({ APP_PASSCODE: 'x' }), 'on');
  assert.equal(authMode({ PUBLIC_READS: '1' }), 'open');
});

test('DQ-1: a stale benchmark makes a quiet week inconclusive and names the fund', () => {
  const a = assess({ funds: [quiet(1), quiet(2, { lag_days: 6 })] });
  assert.equal(a.details.inconclusive, true);
  assert.match(a.reason, /^Inconclusive: Fund 2 \(benchmark data is 6 days old\)/);
});

test('QA-02: a stale fund NAV is a data gap even when its benchmark is fresh', () => {
  const a = assess({
    funds: [quiet(1), quiet(2, { lag_days: 0, as_of: '2026-11-20', week_ending: '2026-12-04' })],
  });
  assert.equal(a.details.inconclusive, true);
  assert.match(a.reason, /Fund 2 \(latest NAV is 14 days old \(2026-11-20\)\)/);
  // A normal one-day holiday lag is not a gap.
  const ok = assess({ funds: [quiet(1, { as_of: '2026-12-03', week_ending: '2026-12-04' })] });
  assert.equal(ok.details.inconclusive, false);
});

test('DQ-1: missing returns or missing benchmark are data gaps', () => {
  assert.equal(assess({ funds: [quiet(1, { wow: null, ytd: null })] }).details.inconclusive, true);
  assert.equal(assess({ funds: [quiet(1, { bm_wow: null, bm_ytd: null })] }).details.inconclusive, true);
  const none: AssessFund = { code: 9, name: 'No snapshot', kind: 'equity' };
  assert.equal(assess({ funds: [none] }).details.inconclusive, true);
});

test('DQ-1: no active funds is inconclusive with a plain reason', () => {
  const a = assess({ funds: [] });
  assert.equal(a.details.inconclusive, true);
  assert.match(a.reason, /no active funds/i);
});

test('DQ-1: a watch label is not replaced by inconclusive', () => {
  const lagging = quiet(1, { ytd: 1, cat_ytd: 8 });
  const a = assess({ funds: [lagging, quiet(2, { lag_days: 9 })] });
  assert.equal(a.label, LABELS.one);
  assert.equal(a.details.inconclusive, false);
});

// ---- owner session

test('session: valid cookie accepted, tampered or expired refused', async () => {
  const now = Date.UTC(2026, 11, 7);
  const v = await makeSession('secret-1', now);
  assert.equal(await sessionValid('secret-1', v, now + 1000), true);
  assert.equal(await sessionValid('secret-2', v, now + 1000), false);
  assert.equal(
    await sessionValid(
      'secret-1',
      v.replace(/.$/, (c) => (c === '0' ? '1' : '0')),
      now,
    ),
    false,
  );
  assert.equal(await sessionValid('secret-1', v, now + 31 * 86_400_000), false);
  assert.equal(await sessionValid('secret-1', undefined, now), false);
  assert.equal(await sessionValid('secret-1', 'garbage', now), false);
});

test('session: passcode comparison', async () => {
  assert.equal(await passcodeMatches('abc', 'abc'), true);
  assert.equal(await passcodeMatches('abc', 'abd'), false);
  assert.equal(await passcodeMatches('abc', ''), false);
});

test('auth mode: open without a passcode, sign-in on with one', () => {
  assert.equal(authMode({ APP_PASSCODE: 'x', NODE_ENV: 'production' }), 'on');
  assert.equal(authMode({ NODE_ENV: 'production' }), 'open');
  assert.equal(authMode({ NODE_ENV: 'development' }), 'open');
});
