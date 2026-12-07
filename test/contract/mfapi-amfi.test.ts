// Contract: recorded real mfapi and AMFI responses through the production parsers, plus mutated copies
// that must fail loudly (throw) rather than yield wrong numbers.
import test from 'node:test';
import assert from 'node:assert';
import { z } from 'zod';
import { getScheme, parseSchemeResponse } from '../../lib/sources/mfapi';
import { parseNavAll, loadUniverse } from '../../lib/sources/amfi';
import { loadFixture, clone, fakeFetch } from './_helpers';
import { must } from '../helpers';

// Recorded mfapi body. Rows are loose so the mutations below can rename or retype their fields.
const mfRow = z.looseObject({
  date: z.string().optional(),
  nav: z.string().optional(),
  value: z.unknown().optional(),
});
const mfBody = z.looseObject({
  meta: z.looseObject({}),
  status: z.unknown().optional(),
  data: z.array(mfRow).optional(),
  rows: z.unknown().optional(),
});
type MfRow = z.infer<typeof mfRow>;

const mf = loadFixture('mfapi', mfBody);
const amfi = loadFixture('amfi', z.string());
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const rowsOf = (body: z.infer<typeof mfBody>): MfRow[] => must(body.data);

test('mfapi recorded: meta fields, ascending ISO dates, positive numeric NAVs', async (t) => {
  if (!mf) {
    t.skip('mfapi fixture not recorded');
    return;
  }
  const f = fakeFetch([['api.mfapi.in/mf/120716', mf.body]]);
  const { meta, series } = await getScheme(120716, { fetchImpl: f });
  assert.strictEqual(meta.code, 120716);
  assert.match(meta.name, /Nifty 50/);
  assert.ok(meta.fundHouse && meta.category);
  assert.ok(series.length >= 20);
  for (const p of series) {
    assert.match(p.d, ISO);
    assert.strictEqual(typeof p.nav, 'number');
    assert.ok(p.nav > 0 && p.nav < 100000);
  }
  for (let i = 1; i < series.length; i++) assert.ok(must(series[i - 1]).d < must(series[i]).d, 'ascending');
  // Newest recorded row is the last point, with its string NAV parsed exactly.
  const first = must(rowsOf(mf.body)[0]);
  const last = must(series[series.length - 1]);
  assert.strictEqual(last.nav, Number(first.nav));
  assert.strictEqual(last.d, must(first.date).split('-').reverse().join('-'));
});

test('mfapi mutated: renamed nav key, renamed data key, unparseable dates all fail loudly', async (t) => {
  if (!mf) {
    t.skip('mfapi fixture not recorded');
    return;
  }
  const run = (body: unknown): Promise<unknown> =>
    getScheme(120716, { fetchImpl: fakeFetch([['api.mfapi.in/mf/', body]]) });

  const noNav = clone(mf.body);
  noNav.data = rowsOf(noNav).map((r) => ({ date: r.date, value: r.nav }));
  await assert.rejects(run(noNav), /no NAV history/);

  const noData = clone(mf.body);
  noData.rows = noData.data;
  delete noData.data;
  await assert.rejects(run(noData), /no data/);

  const usDates = clone(mf.body);
  usDates.data = rowsOf(usDates).map((r) => ({
    ...r,
    date: r.date?.replace(/^(\d+)-(\d+)-(\d+)$/, '$2/$1/$3'),
  }));
  await assert.rejects(run(usDates), /no NAV history/);

  const textNav = clone(mf.body);
  textNav.data = rowsOf(textNav).map((r) => ({ ...r, nav: 'N.A.' }));
  await assert.rejects(run(textNav), /no NAV history/);
});

test('mfapi mutated: a missing day is dropped, never turned into a zero NAV', () => {
  const body = clone(must(mf).body);
  const rows = rowsOf(body);
  must(rows[3]).nav = '0';
  must(rows[4]).nav = '';
  const { series } = parseSchemeResponse(body, 120716);
  assert.strictEqual(series.length, rows.length - 2);
  assert.ok(series.every((p) => p.nav > 0));
});

test('AMFI recorded: header columns, category headers and typed rows', () => {
  assert.ok(amfi, 'amfi fixture missing');
  const text = amfi.body;
  assert.match(text.split('\n')[0] ?? '', /^Scheme Code;.*Scheme Name;Plan;Option;Net Asset Value;Date$/);
  const rows = parseNavAll(text);
  assert.ok(rows.length >= 5);
  for (const r of rows) {
    assert.ok(Number.isInteger(r.code) && r.code > 0);
    assert.ok(r.name.length > 3);
    assert.match(must(r.date), ISO);
    assert.ok(r.nav === null || (typeof r.nav === 'number' && r.nav > 0));
    assert.ok(r.category, 'category header carried onto the row');
  }
  assert.ok(rows.some((r) => r.plan === 'direct'));
  const children = must(rows.find((r) => r.name.includes('Children')));
  assert.strictEqual(children.nav, Number(must(/Direct Plan;Growth Option;([\d.]+);/.exec(text))[1]));
});

test('AMFI recorded: loadUniverse accepts the real file', async () => {
  const rows = await loadUniverse({
    fetchImpl: fakeFetch([['NAVAll', must(amfi).body]]),
    url: 'https://x/NAVAll.txt',
  });
  assert.ok(rows.length >= 5);
});

test('AMFI mutated: dropped column, inserted column, renamed NAV header and an HTML page fail loudly', async () => {
  const body = must(amfi).body;
  const load = (text: string): Promise<unknown> =>
    loadUniverse({ fetchImpl: fakeFetch([['NAVAll', text]]), url: 'https://x/NAVAll.txt' });
  const lines = body.split('\n');
  const mapCols = (fn: (cols: string[]) => string[]): string =>
    lines.map((l) => (l.includes(';') ? fn(l.split(';')).join(';') : l)).join('\n');

  // ISIN column dropped from header and rows: 7 columns.
  await assert.rejects(
    load(mapCols((c) => c.filter((_, i) => i !== 2))),
    /header columns changed|no scheme rows/,
  );
  // A new column inserted before the NAV: every value would shift by one position.
  await assert.rejects(
    load(mapCols((c) => [...c.slice(0, 6), 'X', ...c.slice(6)])),
    /header columns changed/,
  );
  // NAV and Date swapped.
  await assert.rejects(
    load(mapCols((c) => [...c.slice(0, 6), c[7] ?? '', c[6] ?? ''])),
    /header columns changed/,
  );
  // Header renamed beyond recognition.
  await assert.rejects(load(body.replace('Net Asset Value', 'Price')), /header columns changed/);
  // HTML error page.
  await assert.rejects(load('<html><body>Service unavailable</body></html>'), /header/i);
});

test('AMFI mutated: a changed date format yields null dates, not a guessed day', () => {
  const text = must(amfi).body.replace(/(\d{2})-([A-Za-z]{3})-(\d{4})/g, '$2 $1, $3');
  const rows = parseNavAll(text);
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.date === null));
});
