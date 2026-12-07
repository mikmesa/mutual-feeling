import test from 'node:test';
import assert from 'node:assert/strict';
import { staleness, lookThrough, parseExposureCsv } from '../../lib/exposure';
import { must } from '../helpers';
import type { ExposureKind, ExposureRow } from '../../lib/types';

test('staleness boundaries: 35 fresh, 36 aging, 60 aging, 61 stale', () => {
  const today = '2026-10-15';
  const at = (n: number): string => {
    const d = new Date(Date.UTC(2026, 9, 15) - n * 86400000);
    return d.toISOString().slice(0, 10);
  };
  assert.deepEqual(staleness(at(0), today), { age_days: 0, level: 'fresh' });
  assert.equal(staleness(at(35), today).level, 'fresh');
  assert.equal(staleness(at(36), today).level, 'aging');
  assert.equal(staleness(at(60), today).level, 'aging');
  assert.equal(staleness(at(61), today).level, 'stale');
  assert.equal(staleness(at(61), today).age_days, 61);
});

test('staleness treats a missing or malformed date as stale, never fresh', () => {
  assert.deepEqual(staleness(null, '2026-10-15'), { age_days: null, level: 'stale' });
  assert.equal(staleness('15-09-2026', '2026-10-15').level, 'stale');
});

const R = (
  scheme_code: number,
  as_of: string,
  kind: ExposureKind,
  name: string,
  weight: number,
  sector: string | null = null,
): ExposureRow => ({
  scheme_code,
  as_of,
  kind,
  name,
  sector,
  weight,
  source_url: 'https://example.test/x',
});

test('lookThrough: equal weights by default, latest disclosure per scheme, overlap across funds', () => {
  const rows = [
    R(1, '2026-08-31', 'sector', 'Banking', 90), // older disclosure, ignored
    R(1, '2026-09-30', 'sector', 'Banking', 30),
    R(1, '2026-09-30', 'sector', 'IT', 10),
    R(2, '2026-09-30', 'sector', 'banking', 50),
    R(1, '2026-09-30', 'holding', 'HDFC Bank', 8, 'Banking'),
    R(2, '2026-09-30', 'holding', 'hdfc bank ', 12, 'Banking'),
    R(2, '2026-09-30', 'holding', 'Infosys', 4, 'IT'),
  ];
  const lt = lookThrough(rows, undefined, { today: '2026-10-15' });
  const bank = must(lt.sectors.find((s) => s.sector === 'Banking'));
  assert.equal(bank.weight, 40); // (30 + 50) / 2
  assert.deepEqual(bank.byFund, [
    { scheme_code: 1, weight: 30 },
    { scheme_code: 2, weight: 50 },
  ]);
  assert.equal(must(lt.sectors.find((s) => s.sector === 'IT')).weight, 5);
  assert.equal(must(lt.sectors[0]).sector, 'Banking');
  assert.equal(lt.overlap.length, 1);
  assert.equal(must(lt.overlap[0]).name, 'HDFC Bank');
  assert.deepEqual(must(lt.overlap[0]).funds, [
    { scheme_code: 1, weight: 8 },
    { scheme_code: 2, weight: 12 },
  ]);
  assert.deepEqual(
    lt.disclosure.map((d) => [d.scheme_code, d.as_of, d.age_days, d.level]),
    [
      [1, '2026-09-30', 15, 'fresh'],
      [2, '2026-09-30', 15, 'fresh'],
    ],
  );
});

test('lookThrough: explicit weights are normalised and a fund without rows adds nothing', () => {
  const rows = [R(1, '2026-09-30', 'sector', 'Banking', 40), R(2, '2026-09-30', 'sector', 'Banking', 20)];
  const lt = lookThrough(rows, { 1: 3000, 2: 1000, 3: 6000 }, { today: '2026-10-15' });
  assert.equal(must(lt.sectors[0]).weight, 14); // 0.3 * 40 + 0.1 * 20; fund 3 has no rows
});

test('lookThrough: sectors summed from holdings when a fund has no sector rows; stale flagged', () => {
  const rows = [
    R(5, '2026-06-30', 'holding', 'A', 6, 'Auto'),
    R(5, '2026-06-30', 'holding', 'B', 4, 'Auto'),
    R(5, '2026-06-30', 'holding', 'C', 5, null),
  ];
  const lt = lookThrough(rows, undefined, { today: '2026-10-15' });
  assert.deepEqual(
    lt.sectors.map((s) => [s.sector, s.weight]),
    [['Auto', 10]],
  );
  assert.equal(must(lt.disclosure[0]).level, 'stale');
  assert.equal(lookThrough([], undefined).sectors.length, 0);
});

test('lookThrough: all zero weights do not divide by zero', () => {
  const rows = [R(1, '2026-09-30', 'sector', 'Banking', 40)];
  const lt = lookThrough(rows, { 1: 0 }, { today: '2026-10-15' });
  assert.equal(must(lt.sectors[0]).weight, 0);
});

const HEAD = 'scheme_code,as_of,kind,name,sector,weight,source_url';

test('parseExposureCsv: good rows parsed, quoted names kept', () => {
  const { rows, errors } = parseExposureCsv(
    `${HEAD}\n118989,2026-09-30,sector,"Banks, private",,22.5,https://x.test/a\n118989,2026-09-30,holding,HDFC Bank,Banking,5.1%,\n`,
  );
  assert.equal(errors.length, 0);
  assert.equal(rows.length, 2);
  assert.equal(must(rows[0]).name, 'Banks, private');
  assert.equal(must(rows[0]).sector, null);
  assert.equal(must(rows[1]).weight, 5.1);
  assert.equal(must(rows[1]).source_url, null);
});

test('parseExposureCsv rejects missing date, missing weight, bad kind and duplicates; never guesses', () => {
  const { rows, errors } = parseExposureCsv(
    [
      HEAD,
      '1,,sector,Banking,,10,',
      '1,30-09-2026,sector,Banking,,10,',
      '1,2026-09-30,sector,Banking,,,',
      '1,2026-09-30,sector,Banking,,abc,',
      '1,2026-09-30,sector,Banking,,150,',
      '1,2026-09-30,thing,Banking,,10,',
      'x,2026-09-30,sector,Banking,,10,',
      '1,2026-09-30,sector,Banking,,10,',
      '1,2026-09-30,sector,banking,,11,',
    ].join('\n'),
  );
  assert.equal(rows.length, 1);
  assert.equal(errors.length, 8);
  assert.match(must(errors[0]).message, /as_of .* missing/);
  assert.equal(must(errors[0]).line, 2);
  assert.match(must(errors[1]).message, /YYYY-MM-DD/);
  assert.match(must(errors[2]).message, /weight is missing/);
  assert.match(must(errors[7]).message, /Duplicate/);
});

test('parseExposureCsv: missing required column or empty file', () => {
  assert.match(
    must(parseExposureCsv('scheme_code,as_of,kind,name\n1,2026-09-30,sector,X').errors[0]).message,
    /weight/,
  );
  assert.equal(parseExposureCsv('').errors.length, 1);
  assert.equal(parseExposureCsv('﻿' + HEAD + '\n1,2026-09-30,sector,X,,1,').rows.length, 1);
});
