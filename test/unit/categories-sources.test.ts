import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import * as c from '../../lib/categories';
import { parseNavAll, loadUniverse, NAVALL_URL } from '../../lib/sources/amfi';
import * as mfapi from '../../lib/sources/mfapi';
import { response } from '../fixtures/mockFetch';
import { must } from '../helpers';
import type { UniverseRow } from '../../lib/types';

const NAVALL = fs.readFileSync(path.join(__dirname, '../fixtures/navall-sample.txt'), 'utf8');

test('canonicalCategory merges "Equity Scheme" and "Equity Schemes"', () => {
  assert.equal(c.canonicalCategory('Equity Scheme - Large Cap Fund'), 'large cap fund');
  assert.equal(c.canonicalCategory('Equity Schemes - Large Cap Fund'), 'large cap fund');
  assert.equal(c.canonicalCategory('Open Ended Schemes(Equity Schemes - Small Cap Fund)'), 'small cap fund');
});

test('canonicalCategory merges the two overseas FoF headers, renamed debt names and index headers', () => {
  assert.equal(c.canonicalCategory('Other Scheme - FoF Overseas'), 'fof overseas');
  assert.equal(
    c.canonicalCategory('Overseas Fund of Funds - Fund of Funds investing overseas'),
    'fof overseas',
  );
  assert.equal(c.canonicalCategory('Income/Debt Oriented Schemes - Short Term Fund'), 'short duration fund');
  assert.equal(c.canonicalCategory('Debt Scheme - Short Duration Fund'), 'short duration fund');
  assert.equal(c.canonicalCategory('Other Scheme - Index Funds'), 'index funds');
  assert.equal(c.canonicalCategory('Index Funds - Equity Funds'), 'index funds');
  assert.equal(c.canonicalCategory(''), '');
});

test('kindOf', () => {
  assert.equal(c.kindOf('large cap fund'), 'equity');
  assert.equal(c.kindOf('short duration fund'), 'debt');
  assert.equal(c.kindOf('fof overseas'), 'overseas');
  assert.equal(c.kindOf('index funds'), 'index');
});

test('IDCW, dividend, payout and bonus options are rejected; growth accepted', () => {
  for (const n of [
    'X Fund - Direct Plan - IDCW',
    'X Fund - Regular Plan - Dividend',
    'X Fund - IDCW Payout',
    'X Fund - Bonus Option',
    'X Fund - Income Distribution cum Capital Withdrawal',
  ]) {
    assert.equal(c.isIdcw(n), true, n);
    assert.equal(c.validateScheme(n).ok, false, n);
  }
  assert.match(must(c.validateScheme('X Fund - Direct Plan - IDCW').reason), /IDCW/);
  assert.equal(c.validateScheme('X Fund - Direct Plan - Growth').ok, true);
  assert.equal(c.validateScheme('X Fund - Direct Plan').ok, false); // no option stated
});

test('planOf and isGrowthDirect are case-insensitive and prefer the Plan field', () => {
  assert.equal(c.planOf('X Fund', 'DIRECT PLAN'), 'direct');
  assert.equal(c.planOf('X Fund', 'regular plan'), 'regular');
  assert.equal(c.planOf('X Fund - Direct Plan - Growth', ''), 'direct');
  assert.equal(c.planOf('X Fund', ''), null);
  assert.equal(c.isGrowthDirect('X Fund', 'Direct Plan', 'GROWTH OPTION'), true);
  assert.equal(c.isGrowthDirect('X Fund', 'Regular Plan', 'Growth'), false);
  assert.equal(c.isGrowthDirect('X Fund', 'Direct Plan', 'Monthly IDCW'), false);
  assert.equal(c.isGrowthDirect('X Fund', 'Direct Plan', 'SG1 Direct Growth'), false); // segregated portfolio
});

test('parseNavAll reads headers, plan/option case variants, blank plans and AMFI dates', () => {
  const rows = parseNavAll(NAVALL);
  assert.equal(rows.length, 9);
  const byCode = (code: number): UniverseRow => must(rows.find((r) => r.code === code));
  assert.equal(byCode(118989).canonicalCategory, 'mid cap fund');
  assert.equal(byCode(118989).plan, 'direct');
  assert.equal(byCode(118989).date, '2026-10-14');
  assert.equal(byCode(118989).nav, 220.903);
  assert.equal(byCode(100002).canonicalCategory, 'mid cap fund'); // "Equity Schemes" header
  assert.equal(byCode(100002).plan, 'direct'); // "direct plan" lower case
  assert.equal(byCode(100003).plan, 'regular');
  assert.equal(byCode(145552).plan, null); // blank plan, no plan in name
  assert.equal(byCode(149961).canonicalCategory, 'fof overseas');
  assert.equal(byCode(100004).nav, null); // N.A. NAV
});

test('loadUniverse calls the portal URL and rejects an HTML error page', async () => {
  const seen: string[] = [];
  const rows = await loadUniverse({
    fetchImpl: async (u) => {
      seen.push(u);
      return response(200, NAVALL, 'text/plain');
    },
  });
  assert.equal(seen[0], NAVALL_URL);
  assert.match(NAVALL_URL, /portal\.amfiindia\.com/);
  assert.equal(rows.length, 9);
  await assert.rejects(
    loadUniverse({ fetchImpl: async () => response(200, '<html>maintenance</html>', 'text/html') }),
    /header row/,
  );
});

test('mfapi getScheme returns an ascending numeric series and normalised meta', async () => {
  const json = {
    meta: {
      fund_house: 'H',
      scheme_category: 'Equity Scheme - Mid Cap Fund',
      scheme_code: 118989,
      scheme_name: 'HDFC Mid Cap Fund - Direct Plan - Growth Option',
    },
    data: [
      { date: '14-10-2026', nav: '220.90300' },
      { date: '13-10-2026', nav: '219.50000' },
      { date: '12-10-2026', nav: '0.00000' }, // dropped
      { date: '09-10-2026', nav: '219.81600' },
    ],
    status: 'SUCCESS',
  };
  const r = await mfapi.getScheme(118989, { fetchImpl: async () => response(200, json) });
  assert.deepEqual(r.meta, {
    code: 118989,
    name: json.meta.scheme_name,
    fundHouse: 'H',
    category: 'Equity Scheme - Mid Cap Fund',
  });
  assert.deepEqual(r.series, [
    { d: '2026-10-09', nav: 219.816 },
    { d: '2026-10-13', nav: 219.5 },
    { d: '2026-10-14', nav: 220.903 },
  ]);
  const latest = await mfapi.getLatest(118989, {
    fetchImpl: async () => response(200, { ...json, data: json.data.slice(0, 1) }),
  });
  assert.equal(latest.d, '2026-10-14');
  await assert.rejects(mfapi.getScheme('12ab'), /Invalid scheme code/);
  await assert.rejects(
    mfapi.getScheme(999999, { fetchImpl: async () => response(200, { meta: {}, data: [] }) }),
    /no NAV/,
  );
});

test('mfapi search maps results', async () => {
  const r = await mfapi.search('nasdaq', {
    fetchImpl: async (u) => {
      assert.match(u, /search\?q=nasdaq/);
      return response(200, [
        { schemeCode: 149219, schemeName: 'ICICI Prudential NASDAQ 100 Index Fund - Direct Plan - Growth' },
      ]);
    },
  });
  assert.deepEqual(r, [
    { code: 149219, name: 'ICICI Prudential NASDAQ 100 Index Fund - Direct Plan - Growth' },
  ]);
});
