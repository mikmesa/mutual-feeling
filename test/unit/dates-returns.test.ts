import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../../lib/dates';
import { windowsFor, returnsFor } from '../../lib/returns';
import type { NavPoint } from '../../lib/types';
import { must } from '../helpers';

const S = (pairs: readonly (readonly [string, number])[]): NavPoint[] =>
  pairs.map(([dd, nav]) => ({ d: dd, nav }));

test('parseMfDate handles mfapi and AMFI formats', () => {
  assert.equal(d.parseMfDate('14-10-2026'), '2026-10-14');
  assert.equal(d.parseMfDate('14-Oct-2026'), '2026-10-14');
  assert.equal(d.parseMfDate('4-1-2026'), '2026-01-04');
  assert.equal(d.parseMfDate('2026-10-14'), '2026-10-14');
  assert.equal(d.parseMfDate('garbage'), null);
});

test('navOnOrBefore falls back over a weekend and a holiday', () => {
  const s = S([
    ['2026-09-30', 10],
    ['2026-10-01', 11], // Thu; Fri 2 Oct is a holiday
    ['2026-10-05', 12], // Mon
  ]);
  assert.deepEqual(d.navOnOrBefore(s, '2026-10-04'), { d: '2026-10-01', nav: 11 }); // Sunday -> Thursday
  assert.deepEqual(d.navOnOrBefore(s, '2026-10-02'), { d: '2026-10-01', nav: 11 }); // holiday -> Thursday
  assert.deepEqual(d.navOnOrBefore(s, '2026-10-05'), { d: '2026-10-05', nav: 12 }); // exact
  assert.equal(d.navOnOrBefore(s, '2026-09-29'), null); // before the series starts
  assert.equal(d.navOnOrBefore([], '2026-09-29'), null);
});

test('sameDayPrevMonth clamps to month end, crosses the year and handles leap years', () => {
  assert.equal(d.sameDayPrevMonth('2026-03-31'), '2026-02-28');
  assert.equal(d.sameDayPrevMonth('2024-03-31'), '2024-02-29'); // leap year
  assert.equal(d.sameDayPrevMonth('2024-03-29'), '2024-02-29');
  assert.equal(d.sameDayPrevMonth('2026-05-31'), '2026-04-30');
  assert.equal(d.sameDayPrevMonth('2026-01-15'), '2025-12-15'); // year boundary
  assert.equal(d.sameDayPrevMonth('2026-10-14'), '2026-09-14');
});

test('shiftDays, prevYearEnd and week helpers', () => {
  assert.equal(d.shiftDays('2026-01-03', -7), '2025-12-27');
  assert.equal(d.shiftDays('2024-03-01', -1), '2024-02-29');
  assert.equal(d.prevYearEnd('2026-01-02'), '2025-12-31');
  assert.equal(d.lastSaturdayOnOrBefore('2026-10-15'), '2026-10-10');
  assert.equal(d.lastSaturdayOnOrBefore('2026-10-10'), '2026-10-10');
  assert.equal(d.lastFridayOnOrBefore('2026-10-15'), '2026-10-09');
  assert.equal(d.lastFridayOnOrBefore('2026-10-09'), '2026-10-09');
  assert.equal(d.daysBetween('2026-10-09', '2026-10-14'), 5);
});

test('istNow converts UTC to India time across midnight', () => {
  const t = d.istNow(new Date('2026-10-09T19:30:00Z'));
  assert.equal(t.date, '2026-10-10');
  assert.equal(t.hour, 1);
  assert.equal(t.weekday, 6);
});

test('windowsFor gives WoW, MoM and YTD base dates', () => {
  assert.deepEqual(windowsFor('2026-10-09'), { wow: '2026-10-02', mom: '2026-09-09', ytd: '2025-12-31' });
  assert.deepEqual(windowsFor('2026-03-31'), { wow: '2026-03-24', mom: '2026-02-28', ytd: '2025-12-31' });
});

test('returnsFor computes simple point-to-point returns with on-or-before bases', () => {
  const s = S([
    ['2025-12-31', 100],
    ['2026-09-09', 110],
    ['2026-10-01', 120], // WoW base for 9 Oct (2 Oct is a holiday)
    ['2026-10-09', 126],
  ]);
  const r = returnsFor(s, '2026-10-09');
  assert.equal(r.wow, 5); // 126/120 - 1
  assert.equal(r.mom, 14.55); // 126/110 - 1 = 14.545..
  assert.equal(r.ytd, 26);
  assert.equal(r.lagDays, 0);
  assert.equal(must(r.bases.wow).d, '2026-10-01');
  assert.equal(must(r.bases.wow).target, '2026-10-02');
});

test('returnsFor: YTD base on the year boundary and a weekend year end', () => {
  // 31 Dec 2022 was a Saturday, so the YTD base is Friday 30 Dec.
  const s = S([
    ['2022-12-30', 50],
    ['2023-01-02', 51],
  ]);
  const r = returnsFor(s, '2023-01-02');
  assert.equal(r.ytd, 2);
  assert.equal(must(r.bases.ytd).d, '2022-12-30');
});

test('returnsFor returns nulls when history is too short and records lag', () => {
  const s = S([
    ['2026-10-05', 10],
    ['2026-10-06', 10.1],
  ]);
  const r = returnsFor(s, '2026-10-09');
  assert.equal(r.wow, null); // no NAV on or before 2 Oct
  assert.equal(r.mom, null);
  assert.equal(r.ytd, null);
  assert.equal(r.lagDays, 3);
  assert.equal(r.navDate, '2026-10-06');
  const empty = returnsFor([], '2026-10-09');
  assert.equal(empty.wow, null);
  assert.equal(empty.lagDays, null);
});

test('returnsFor handles a leap-day month base', () => {
  const s = S([
    ['2024-02-29', 100],
    ['2024-03-29', 103],
  ]);
  assert.equal(returnsFor(s, '2024-03-29').mom, 3);
});
