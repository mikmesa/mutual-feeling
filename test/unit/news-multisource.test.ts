import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getHeadlines,
  getHeadlinesDetailed,
  dedupeAcross,
  canonicalUrl,
  mapFinlight,
  parseRss,
} from '../../lib/sources/news';
import { response } from '../fixtures/mockFetch';
import { z } from 'zod';
import { must } from '../helpers';
import { parseJson } from '../../lib/schemas';
import type { FetchLike, HttpRequestInit, HttpResponse, NewsItem } from '../../lib/types';

const NOW = new Date('2026-10-10T03:00:00Z');
// The finlight request body, as the tests read it.
const finlightBody = z.object({
  query: z.unknown(),
  from: z.unknown(),
  orderBy: z.unknown(),
  order: z.unknown(),
  page: z.unknown(),
  pageSize: z.number(),
});
const day = (n: number): string => new Date(NOW.getTime() - n * 86400000).toUTCString();
interface FeedItem {
  title: string;
  link: string;
  pub: string;
  desc?: string;
}
const feed = (items: readonly FeedItem[]): string =>
  `<rss><channel>${items
    .map(
      (i) =>
        `<item><title>${i.title}</title><link>${i.link}</link><description>${i.desc || ''}</description><pubDate>${i.pub}</pubDate></item>`,
    )
    .join('')}</channel></rss>`;

type Handler = HttpResponse | ((url: string, init: HttpRequestInit) => HttpResponse);
type Router = FetchLike & { calls: { url: string; init: HttpRequestInit }[] };

function router(routes: readonly (readonly [string, Handler])[]): Router {
  const calls: { url: string; init: HttpRequestInit }[] = [];
  const f = async (url: string, init: HttpRequestInit = {}): Promise<HttpResponse> => {
    calls.push({ url, init });
    for (const [needle, handler] of routes)
      if (url.includes(needle)) return typeof handler === 'function' ? handler(url, init) : handler;
    return response(404, 'nope', 'text/plain');
  };
  return Object.assign(f, { calls });
}

const FIN = {
  page: 1,
  pageSize: 25,
  articles: [
    {
      link: 'https://www.livemint.com/markets/a-1?utm_source=x',
      source: 'www.livemint.com',
      title: 'Sensex jumps 400 points as banks rally',
      summary: 'Banks led gains.',
      publishDate: '2026-10-09T08:00:00Z',
      language: 'en',
      sentiment: 'positive',
      confidence: '0.87',
      categories: ['markets'],
      countries: ['IN'],
      companies: [{ ticker: 'HDFCBANK' }, { name: 'no ticker' }],
    },
  ],
};

test('finlight request shape: POST, X-API-KEY header only, JSON body', async () => {
  const f = router([['api.finlight.me', response(200, FIN)]]);
  await getHeadlines({ finlightKey: 'SECRET', fetchImpl: f, now: NOW, publishers: false });
  const calls = f.calls.filter((c) => c.url.includes('finlight'));
  assert.equal(calls.length, 3);
  const c = must(calls[0]);
  assert.equal(c.url, 'https://api.finlight.me/v2/articles');
  assert.equal(c.init.method, 'POST');
  assert.equal(c.init.headers?.['X-API-KEY'], 'SECRET');
  assert.ok(f.calls.every((x) => !x.url.includes('SECRET')));
  const body = finlightBody.parse(parseJson(must(c.init.body)));
  assert.equal(body.orderBy, 'publishDate');
  assert.equal(body.order, 'DESC');
  assert.equal(body.page, 1);
  assert.ok(body.pageSize >= 1 && body.pageSize <= 100);
  assert.equal(body.from, '2026-10-02');
  assert.ok(typeof body.query === 'string' && body.query.length > 0);
});

test('finlight mapping keeps sentiment, confidence number, categories, tickers, summary', () => {
  const a = must(mapFinlight(FIN)[0]);
  assert.equal(a.url, must(FIN.articles[0]).link);
  assert.equal(a.source, 'Mint');
  assert.equal(a.date, '2026-10-09');
  assert.equal(a.sentiment, 'positive');
  assert.equal(a.confidence, 0.87);
  assert.deepEqual(a.categories, ['markets']);
  assert.deepEqual(a.tickers, ['HDFCBANK']);
  assert.equal(a.summary, 'Banks led gains.');
});

test('custom queries are used for finlight', async () => {
  const f = router([['api.finlight.me', response(200, FIN)]]);
  await getHeadlines({
    finlightKey: 'k',
    queries: ['HDFC Flexi Cap'],
    fetchImpl: f,
    now: NOW,
    publishers: false,
  });
  const bodies = f.calls
    .filter((c) => c.url.includes('finlight'))
    .map((c) => finlightBody.parse(parseJson(must(c.init.body))).query);
  assert.deepEqual(bodies, ['HDFC Flexi Cap']);
});

test('each publisher RSS parses, uses publisher name and filters out non-market noise', async () => {
  const f = router([
    [
      'economictimes',
      response(
        200,
        feed([
          {
            title: 'Nifty closes higher on bank buying',
            link: 'https://economictimes.indiatimes.com/x/1.cms',
            pub: day(1),
            desc: '<p>Index up.</p>',
          },
          {
            title: 'Celebrity wedding photos go viral',
            link: 'https://economictimes.indiatimes.com/x/2.cms',
            pub: day(1),
          },
        ]),
        'application/xml',
      ),
    ],
    [
      'livemint',
      response(
        200,
        feed([{ title: 'RBI holds repo rate', link: 'https://www.livemint.com/r', pub: day(2) }]),
        'application/xml',
      ),
    ],
    [
      'business-standard',
      response(
        200,
        feed([
          { title: 'Crude oil slips, rupee gains', link: 'https://www.business-standard.com/c', pub: day(3) },
        ]),
        'application/xml',
      ),
    ],
    [
      'thehindubusinessline',
      response(
        200,
        feed([
          {
            title: 'SEBI tightens mutual fund norms',
            link: 'https://www.thehindubusinessline.com/s',
            pub: day(4),
          },
        ]),
        'application/xml',
      ),
    ],
  ]);
  const r = await getHeadlinesDetailed({ fetchImpl: f, now: NOW });
  const bySource = Object.fromEntries(r.headlines.map((h) => [h.source, h.title]));
  assert.equal(bySource['Economic Times'], 'Nifty closes higher on bank buying');
  assert.equal(bySource.Mint, 'RBI holds repo rate');
  assert.equal(bySource['Business Standard'], 'Crude oil slips, rupee gains');
  assert.equal(bySource['The Hindu BusinessLine'], 'SEBI tightens mutual fund norms');
  assert.ok(!r.headlines.some((h) => h.title.includes('wedding')));
});

test('publisher items older than the age window are dropped', async () => {
  const f = router([
    [
      'livemint',
      response(
        200,
        feed([{ title: 'Sensex old news', link: 'https://www.livemint.com/o', pub: day(20) }]),
        'application/xml',
      ),
    ],
  ]);
  assert.deepEqual(await getHeadlines({ fetchImpl: f, now: NOW }), []);
});

test('one provider failing still returns the others and is reported', async () => {
  const f = router([
    ['api.finlight.me', response(500, { error: 'boom' })],
    [
      'livemint',
      response(
        200,
        feed([{ title: 'Nifty rallies', link: 'https://www.livemint.com/n', pub: day(1) }]),
        'application/xml',
      ),
    ],
  ]);
  const r = await getHeadlinesDetailed({ finlightKey: 'k', fetchImpl: f, now: NOW });
  assert.equal(r.headlines.length, 1);
  assert.ok(r.coverage.providers_tried.includes('finlight'));
  assert.ok(!r.coverage.providers_ok.includes('finlight'));
  assert.ok(r.coverage.providers_ok.includes('rss:livemint'));
  assert.deepEqual(r.coverage.providers_contributed, ['rss:livemint']);
});

test('everything failing or empty returns [] without throwing', async () => {
  const boom = async (): Promise<HttpResponse> => {
    throw new Error('network down');
  };
  assert.deepEqual(await getHeadlines({ finlightKey: 'k', apiKey: 'k', fetchImpl: boom, now: NOW }), []);
  const r = await getHeadlinesDetailed({ fetchImpl: router([]), now: NOW });
  assert.deepEqual(r.headlines, []);
  assert.equal(r.coverage.raw_count, 0);
  assert.deepEqual(dedupeAcross([]), []);
  assert.deepEqual(dedupeAcross(undefined), []);
});

test('canonicalUrl drops www, query, fragment, trailing slash; Google redirects are opaque', () => {
  assert.equal(canonicalUrl('https://WWW.Example.com/a/b/?utm_source=x&id=2#top'), 'example.com/a/b');
  assert.equal(canonicalUrl('https://news.google.com/rss/articles/CBMi123'), null);
  assert.equal(canonicalUrl(''), null);
});

const T = Date.parse('2026-10-09T10:00:00Z');
const it = (o: Partial<NewsItem>): NewsItem => ({
  title: 'x',
  source: 'S',
  url: '',
  ts: T,
  date: '2026-10-09',
  ...o,
});

test('dedupe by canonical URL', () => {
  const out = dedupeAcross([
    it({
      title: 'Completely different words here',
      source: 'A',
      url: 'https://www.a.com/story/1/?utm_medium=z',
    }),
    it({ title: 'Another unrelated heading entirely', source: 'B', url: 'https://a.com/story/1#c' }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(must(out[0]).count, 2);
});

test('Google News redirect links are compared by title only', () => {
  const out = dedupeAcross([
    it({ title: 'Alpha story about oil', source: 'A', url: 'https://news.google.com/rss/articles/1' }),
    it({ title: 'Beta story about gold', source: 'B', url: 'https://news.google.com/rss/articles/1' }),
  ]);
  assert.equal(out.length, 2);
});

test('dedupe by normalised title, ignoring " - Source" suffix and punctuation', () => {
  const out = dedupeAcross([
    it({ title: 'RBI keeps repo rate unchanged - Mint', source: 'Mint', url: 'https://m/1' }),
    it({ title: 'RBI keeps repo rate, unchanged!', source: 'ET', url: 'https://e/1' }),
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(must(must(out[0]).also_in).length, 1);
});

test('near-duplicates by Jaccard and by containment of a short headline', () => {
  const jac = dedupeAcross([
    it({ title: 'Nifty ends week higher as banks gain', source: 'A', url: 'https://a/1' }),
    it({ title: 'Nifty ends the week higher as banks gain', source: 'B', url: 'https://b/1' }),
  ]);
  assert.equal(jac.length, 1);
  const cont = dedupeAcross([
    it({ title: 'Sensex Nifty close lower', source: 'A', url: 'https://a/2' }),
    it({
      title: 'Sensex Nifty close lower on foreign fund outflows and weak global cues amid crude oil surge',
      source: 'B',
      url: 'https://b/2',
    }),
  ]);
  assert.equal(cont.length, 1);
  const distinct = dedupeAcross([
    it({ title: 'RBI keeps repo rate unchanged', source: 'A', url: 'https://a/3' }),
    it({ title: 'Crude oil jumps on supply fears', source: 'B', url: 'https://b/3' }),
  ]);
  assert.equal(distinct.length, 2);
});

test('merge keeps the richest item and sets also_in and count', () => {
  const out = dedupeAcross([
    it({
      title: 'Sensex jumps as banks rally',
      source: 'Google Src',
      url: 'https://news.google.com/x',
      _provider: 'google-rss',
    }),
    it({
      title: 'Sensex jumps as banks rally',
      source: 'Mint',
      url: 'https://livemint.com/a',
      summary: 'Banks led.',
      sentiment: 'positive',
      _provider: 'finlight',
    }),
    it({ title: 'Sensex jumps as banks rally', source: 'ET', url: 'https://et.com/a', _provider: 'rss:et' }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(must(out[0]).source, 'Mint');
  assert.equal(must(out[0]).sentiment, 'positive');
  assert.equal(must(out[0]).count, 3);
  assert.deepEqual(must(must(out[0]).also_in).sort(), ['ET', 'Google Src']);
  assert.ok(!('_provider' in must(out[0])));
});

test('caps at 2 per source and orders by recency, then coverage', () => {
  const items = [];
  for (let i = 0; i < 5; i++)
    items.push(
      it({
        title: `Unique topic number ${i} alpha${i} beta${i}`,
        source: 'Loud',
        url: `https://l/${i}`,
        ts: T - i * 3600000,
      }),
    );
  items.push(
    it({ title: 'Quiet but fresh story zeta', source: 'Quiet', url: 'https://q/1', ts: T + 7200000 }),
  );
  const out = dedupeAcross(items);
  assert.equal(out.filter((x) => x.source === 'Loud').length, 2);
  assert.equal(must(out[0]).source, 'Quiet');
  // same day, multi-source coverage wins the tie-break
  const tie = dedupeAcross([
    it({ title: 'Solo story gamma delta', source: 'A', url: 'https://a/s', ts: T + 3600000 }),
    it({ title: 'Covered story epsilon theta', source: 'B', url: 'https://b/c', ts: T }),
    it({ title: 'Covered story epsilon theta', source: 'C', url: 'https://c/c', ts: T }),
  ]);
  assert.equal(must(tie[0]).title, 'Covered story epsilon theta');
  assert.equal(must(tie[0]).count, 2);
  // a newer day beats coverage
  const recent = dedupeAcross([
    it({ title: 'Old covered story kappa lambda', source: 'B', url: 'https://b/o', ts: T - 2 * 86400000 }),
    it({ title: 'Old covered story kappa lambda', source: 'C', url: 'https://c/o', ts: T - 2 * 86400000 }),
    it({ title: 'Brand new single omega sigma', source: 'A', url: 'https://a/n', ts: T }),
  ]);
  assert.equal(must(recent[0]).source, 'A');
});

test('parseRss default source name and Google items unchanged', () => {
  const a = must(parseRss(feed([{ title: 'Nifty up', link: 'https://x/1', pub: day(1) }]), 'Mint')[0]);
  assert.equal(a.source, 'Mint');
  assert.ok(!('summary' in a));
});

test('finlight mapping tolerates null or missing optional fields and omits them', () => {
  const out = mapFinlight({
    articles: [
      {
        link: 'https://example.com/n',
        source: null,
        title: 'Nifty flat',
        summary: null,
        publishDate: '2026-10-09T08:00:00Z',
        sentiment: null,
        confidence: null,
        categories: null,
        countries: null,
        companies: null,
      },
      { title: 'Sparse', link: 'https://example.com/s', publishDate: 'garbage', companies: [null, {}] },
      null,
    ],
  });
  assert.equal(out.length, 2);
  for (const a of out)
    for (const k of ['summary', 'sentiment', 'confidence', 'categories', 'tickers'] as const)
      assert.ok(!(k in a) || a[k] === undefined);
  assert.equal(must(out[0]).date, '2026-10-09');
  assert.equal(must(out[1]).ts, null);
  assert.deepEqual(mapFinlight(null), []);
  assert.deepEqual(mapFinlight({}), []);
});
