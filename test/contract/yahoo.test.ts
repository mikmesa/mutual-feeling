// Contract: Yahoo chart response through parseYahoo. The real sample is recorded when Yahoo does not
// answer 429; otherwise the tests run on a synthetic sample with the documented shape and say so.
import test from 'node:test';
import assert from 'node:assert';
import { parseYahoo, getIndexSeries } from '../../lib/sources/indices';
import { z } from 'zod';
import { loadFixture, clone, fakeFetch } from './_helpers';
import { must } from '../helpers';

// The recorded Yahoo body, typed only as far as these tests reach into it.
const chartBody = z.looseObject({
  chart: z.looseObject({
    result: z
      .array(
        z.looseObject({
          meta: z.looseObject({}),
          timestamp: z.array(z.number()).optional(),
          time: z.array(z.number()).optional(),
          indicators: z.looseObject({
            quote: z.array(
              z.looseObject({
                close: z.array(z.union([z.number(), z.string()]).nullable()).optional(),
                adjclose: z.unknown().optional(),
              }),
            ),
          }),
        }),
      )
      .nullable(),
    error: z.unknown(),
  }),
});
type ChartBody = z.infer<typeof chartBody>;
const mfapiBody = z.unknown();
type ChartResult = NonNullable<ChartBody['chart']['result']>[number];
const result0 = (b: ChartBody): ChartResult => must(must(b.chart.result)[0]);
const quote0 = (b: ChartBody): ChartResult['indicators']['quote'][number] =>
  must(result0(b).indicators.quote[0]);

const rec = loadFixture('yahoo', chartBody);
const base = 1760000000; // 2025-10-09 UTC, any weekday works
const synthetic: ChartBody = {
  chart: {
    result: [
      {
        meta: { symbol: '^NSEI', gmtoffset: 19800 },
        timestamp: Array.from({ length: 20 }, (_, i) => base + i * 86400),
        indicators: { quote: [{ close: Array.from({ length: 20 }, (_, i) => 25000 + i * 10.5) }] },
      },
    ],
    error: null,
  },
};
const sample = rec ? rec.body : synthetic;
const label = rec ? 'recorded' : 'synthetic (real sample not recorded)';

test(`yahoo ${label}: ascending ISO dates and numeric closes`, () => {
  const s = parseYahoo(sample);
  assert.ok(s.length >= 5);
  for (const p of s) {
    assert.match(p.d, /^\d{4}-\d{2}-\d{2}$/);
    assert.strictEqual(typeof p.nav, 'number');
    assert.ok(p.nav > 1000);
  }
  for (let i = 1; i < s.length; i++) assert.ok(must(s[i - 1]).d < must(s[i]).d);
});

test('yahoo mutated: renamed close, renamed timestamp, nulls and string closes never become numbers', () => {
  const noClose = clone(sample);
  const q = quote0(noClose);
  q.adjclose = q.close;
  delete q.close;
  assert.deepStrictEqual(parseYahoo(noClose), []);

  const noTs = clone(sample);
  result0(noTs).time = result0(noTs).timestamp;
  delete result0(noTs).timestamp;
  assert.deepStrictEqual(parseYahoo(noTs), []);

  const nulls = clone(sample);
  must(quote0(nulls).close)[2] = null;
  assert.strictEqual(parseYahoo(nulls).length, parseYahoo(sample).length - 1);

  const asString = clone(sample);
  quote0(asString).close = must(quote0(asString).close).map(String);
  assert.deepStrictEqual(parseYahoo(asString), [], 'string closes are rejected, not coerced');

  assert.deepStrictEqual(parseYahoo({ chart: { result: null, error: { code: 'Not Found' } } }), []);
});

test('yahoo mutated: too few usable points throws and falls through to the mfapi fund, labelled as such', async () => {
  const noClose = clone(sample);
  delete quote0(noClose).close;
  const mf = loadFixture('mfapi', mfapiBody);
  if (!mf) return;
  const f = fakeFetch([
    ['finance.yahoo.com', noClose],
    ['api.mfapi.in/mf/', mf.body],
  ]);
  const r = await getIndexSeries('NIFTY50', { fetchImpl: f });
  assert.strictEqual(r.kind, 'index_fund_nav');
  assert.match(r.note, /Yahoo had no usable series/);
  assert.ok(must(r.tried).length >= 1);
});
