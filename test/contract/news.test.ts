// Contract: recorded finlight, NewsAPI, Google News RSS and publisher RSS through the production mappers.
// Mutations must degrade as designed: dropped items counted in coverage, never invented dates or titles.
import test from 'node:test';
import assert from 'node:assert';
import { z } from 'zod';
import { mapFinlight, parseRss, getHeadlinesDetailed } from '../../lib/sources/news';
import { loadFixture, clone, fakeFetch } from './_helpers';
import { must } from '../helpers';

// Recorded article lists; fields stay unknown so the mutations below can rename them.
const articles = z.looseObject({ articles: z.array(z.record(z.string(), z.unknown())) });
const newsApiArticles = z.looseObject({
  articles: z.array(z.looseObject({ publishedAt: z.string().optional(), title: z.string().optional() })),
});

const fin = loadFixture('finlight', articles);
const nap = loadFixture('newsapi', newsApiArticles);
const grss = loadFixture('google-rss', z.string());
const prss = loadFixture('publisher-rss', z.string());
const wrap = (items: string): string => `<?xml version="1.0"?><rss><channel>${items}</channel></rss>`;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
// A clock just after the recorded articles so the age filter keeps them.
const nowFor = (iso: string): Date => new Date(Date.parse(iso) + 86400000);

test('finlight recorded: mapFinlight gives typed items', (t) => {
  if (!fin) {
    t.skip('finlight fixture not recorded');
    return;
  }
  const items = mapFinlight(fin.body);
  assert.ok(items.length >= 1);
  for (const it of items) {
    assert.ok(it.title.length > 5);
    assert.match(must(it.date), ISO);
    assert.strictEqual(typeof it.ts, 'number');
    assert.match(it.url, /^https?:\/\//);
    assert.ok(it.source && !it.source.startsWith('www.'), 'domain mapped without www');
  }
});

test('finlight mutated: renamed publishDate and title are dropped or undated, not guessed', (t) => {
  if (!fin) {
    t.skip('finlight fixture not recorded');
    return;
  }
  const a = clone(fin.body);
  a.articles = a.articles.map(({ publishDate, ...r }) => ({ ...r, published: publishDate }));
  const items = mapFinlight(a);
  assert.ok(items.every((i) => i.ts === null && i.date === null));
  const b = clone(fin.body);
  b.articles = b.articles.map(({ title, ...r }) => ({ ...r, headline: title }));
  assert.deepStrictEqual(mapFinlight(b), []);
  assert.deepStrictEqual(mapFinlight({ error: 'quota' }), []);
});

test('NewsAPI recorded, end to end through getHeadlinesDetailed with the key in a header only', async (t) => {
  if (!nap) {
    t.skip('newsapi fixture not recorded');
    return;
  }
  const newest = Math.max(...nap.body.articles.map((a) => Date.parse(a.publishedAt ?? '')));
  const f = fakeFetch([['newsapi.org', nap.body]]);
  const r = await getHeadlinesDetailed({
    apiKey: 'test-key-not-real',
    provider: 'newsapi',
    fetchImpl: f,
    publishers: false,
    now: nowFor(new Date(newest).toISOString()),
    queries: ['Nifty'],
  });
  const call = must(f.calls.find((c) => c.url.includes('newsapi.org')));
  assert.ok(!call.url.includes('test-key-not-real'), 'key never in the URL');
  assert.strictEqual(call.init.headers?.['X-Api-Key'], 'test-key-not-real');
  assert.ok(r.headlines.length >= 1);
  for (const h of r.headlines) {
    assert.ok(h.title && h.source);
    assert.match(must(h.date), ISO);
  }
  assert.ok(r.coverage.providers_ok.includes('newsapi'));
});

test('NewsAPI mutated: renamed publishedAt and title leave no headline, and coverage shows zero raw items', async (t) => {
  if (!nap) {
    t.skip('newsapi fixture not recorded');
    return;
  }
  const m = {
    ...nap.body,
    articles: nap.body.articles.map(({ publishedAt, title, ...r }) => ({
      ...r,
      published_at: publishedAt,
      name: title,
    })),
  };
  const r = await getHeadlinesDetailed({
    apiKey: 'k',
    provider: 'newsapi',
    fetchImpl: fakeFetch([['newsapi.org', m]]),
    publishers: false,
    now: new Date(),
    queries: ['Nifty'],
  });
  assert.strictEqual(r.coverage.raw_count, 0);
  assert.deepStrictEqual(r.headlines, []);
});

test('Google News RSS recorded: title suffix stripped, source and date typed', (t) => {
  if (!grss) {
    t.skip('google-rss fixture not recorded');
    return;
  }
  const items = parseRss(wrap(grss.body));
  assert.ok(items.length >= 1);
  for (const it of items) {
    assert.ok(it.title.length > 5);
    assert.ok(it.source);
    assert.ok(!it.title.endsWith(` - ${it.source}`), 'source suffix removed');
    assert.match(must(it.date), ISO);
    assert.ok(it.url);
  }
});

test('publisher RSS recorded: summary populated and HTML stripped', (t) => {
  if (!prss) {
    t.skip('publisher-rss fixture not recorded');
    return;
  }
  const items = parseRss(wrap(prss.body), 'Mint', { withSummary: true });
  assert.ok(items.length >= 1);
  for (const it of items) {
    assert.ok(it.title);
    assert.match(must(it.date), ISO);
    assert.ok(!/<[a-z]/i.test(it.summary || ''), 'no tags in summary');
  }
});

test('RSS mutated: renamed pubDate gives null date, an Atom feed gives no items, never a made-up date', (t) => {
  if (!grss) {
    t.skip('google-rss fixture not recorded');
    return;
  }
  const renamed = grss.body.replace(/pubDate>/g, 'published>');
  const items = parseRss(wrap(renamed));
  assert.ok(items.length >= 1);
  assert.ok(items.every((i) => i.date === null && i.ts === null));
  assert.deepStrictEqual(parseRss('<feed><entry><title>x</title></entry></feed>'), []);
  const badDate = grss.body.replace(/<pubDate>[^<]*<\/pubDate>/g, '<pubDate>14/10/2026 09:00</pubDate>');
  assert.ok(parseRss(wrap(badDate)).every((i) => i.date === null));
});
