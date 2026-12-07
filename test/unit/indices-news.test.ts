import test from 'node:test';
import assert from 'node:assert/strict';
import { getIndexSeries, parseYahoo } from '../../lib/sources/indices';
import { getHeadlines, parseRss, dedupe } from '../../lib/sources/news';
import { response, makeFetch } from '../fixtures/mockFetch';
import { must, schemeCodeOf } from '../helpers';

function yahooChart(n: number): unknown {
  const start = Date.parse('2026-06-01T03:45:00Z') / 1000;
  return {
    chart: {
      result: [
        {
          meta: { gmtoffset: 19800 },
          timestamp: Array.from({ length: n }, (_, i) => start + i * 86400),
          indicators: {
            quote: [{ close: Array.from({ length: n }, (_, i) => (i === 3 ? null : 25000 + i)) }],
          },
        },
      ],
      error: null,
    },
  };
}

test('parseYahoo maps timestamps to IST dates and drops null closes', () => {
  const s = parseYahoo(yahooChart(5));
  assert.equal(s.length, 4);
  assert.equal(must(s[0]).d, '2026-06-01');
  assert.equal(must(s[0]).nav, 25000);
});

test('getIndexSeries: Yahoo price index when it works', async () => {
  const r = await getIndexSeries('NIFTY50', {
    fetchImpl: async (u) => {
      assert.match(u, /chart\/%5ENSEI\?range=1y&interval=1d/);
      return response(200, yahooChart(30));
    },
  });
  assert.equal(r.kind, 'price_index');
  assert.equal(r.label, 'Nifty 50');
  assert.equal(r.series.length, 29);
});

test('getIndexSeries: ^CNXSC with one point falls back to the Nifty Smallcap 100 ETF NAV, with no proxy', async () => {
  const navs = Array.from({ length: 30 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10).split('-').reverse().join('-'),
    nav: String(10 + i / 10),
  })).reverse();
  const r = await getIndexSeries('SMALLCAP100', {
    fetchImpl: async (u) =>
      u.includes('CNXSC')
        ? response(200, yahooChart(1))
        : response(200, {
            meta: { scheme_name: 'Zerodha CASE Nifty Smallcap 100 ETF - Direct Plan' },
            data: navs,
            status: 'SUCCESS',
          }),
  });
  assert.equal(r.kind, 'index_fund_nav');
  assert.equal(r.label, 'Nifty Smallcap 100');
  assert.doesNotMatch(r.note, /proxy/);
  assert.match(r.note, /Smallcap 100 ETF/);
});

test('getIndexSeries: Yahoo 429 falls back to an index fund NAV from mfapi', async () => {
  const fetchImpl = makeFetch({ yahoo: 'fail' });
  const r = await getIndexSeries('MIDCAP150', { fetchImpl });
  assert.equal(r.kind, 'index_fund_nav');
  assert.equal(schemeCodeOf(r.ref), 147622);
  assert.match(r.note, /Yahoo had no usable series/);
  assert.ok(r.series.length > 100);
});

test('getIndexSeries: everything down throws instead of inventing data', async () => {
  await assert.rejects(
    getIndexSeries('NIFTY50', { fetchImpl: async () => response(503, 'down', 'text/plain') }),
    /No series for Nifty 50/,
  );
  await assert.rejects(getIndexSeries('NOPE'), /Unknown index/);
});

const NOW = new Date('2026-10-10T03:00:00Z');

test('parseRss strips the " - Source" suffix and reads dates', () => {
  const xml = `<rss><channel><item><title><![CDATA[Nifty &amp; Sensex rise - Mint]]></title><link>https://x/1</link><pubDate>Fri, 09 Oct 2026 10:00:00 GMT</pubDate><source url="https://mint">Mint</source></item></channel></rss>`;
  const it = must(parseRss(xml)[0]);
  assert.equal(it.title, 'Nifty & Sensex rise');
  assert.equal(it.source, 'Mint');
  assert.equal(it.date, '2026-10-09');
  assert.equal(it.url, 'https://x/1');
});

test('dedupe removes near-identical titles', () => {
  const out = dedupe([
    { title: 'Nifty ends week higher as banks gain' },
    { title: 'Nifty ends the week higher as banks gain' },
    { title: 'RBI keeps repo rate unchanged' },
  ]);
  assert.deepEqual(
    out.map((x) => x.title),
    ['Nifty ends week higher as banks gain', 'RBI keeps repo rate unchanged'],
  );
});

test('getHeadlines via Google News RSS: last 8 days only, deduped, capped, only title/source/date/url', async () => {
  const fetchImpl = makeFetch({ now: NOW.getTime() });
  const h = await getHeadlines({ fetchImpl, now: NOW, max: 8 });
  assert.deepEqual(
    h.map((x) => x.title),
    ['Nifty ends week higher as banks gain', 'RBI keeps repo rate unchanged'],
  );
  for (const k of ['date', 'source', 'title', 'url']) assert.ok(k in must(h[0]));
  assert.equal(must(h[0]).count, 2); // the two near-duplicate wire stories merged
  const google = fetchImpl.calls.filter((u) => u.includes('news.google.com'));
  assert.ok(
    google.length > 0 &&
      google.every((u) => u.includes('news.google.com/rss/search') && u.includes('hl=en-IN')),
  );
  const one = await getHeadlines({ fetchImpl, now: NOW, max: 1 });
  assert.equal(one.length, 1);
});

test('getHeadlines uses GNews with a key, and falls back to RSS when the key fails', async () => {
  const gnewsCalls: string[] = [];
  const h = await getHeadlines({
    apiKey: 'KEY',
    provider: 'gnews',
    now: NOW,
    queries: ['Nifty week'],
    fetchImpl: async (u) => {
      gnewsCalls.push(u);
      return response(200, {
        articles: [
          {
            title: 'Sensex weekly wrap',
            source: { name: 'ET' },
            publishedAt: '2026-10-09T12:00:00Z',
            url: 'https://et/1',
          },
        ],
      });
    },
  });
  assert.match(must(gnewsCalls[0]), /gnews\.io\/api\/v4\/search/);
  assert.deepEqual(h, [
    { title: 'Sensex weekly wrap', source: 'ET', date: '2026-10-09', url: 'https://et/1' },
  ]);

  const rss = makeFetch({ now: NOW.getTime() });
  const fallback = await getHeadlines({
    apiKey: 'BAD',
    provider: 'newsapi',
    now: NOW,
    queries: ['Nifty week'],
    fetchImpl: async (u, init) =>
      u.includes('newsapi.org') ? response(401, { status: 'error' }) : rss(u, init),
  });
  assert.equal(must(fallback[0]).title, 'Nifty ends week higher as banks gain');
});
