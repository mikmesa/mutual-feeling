import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, mentions, newsQueryFor, identityFindings, newsFindings } from '../../lib/sentinel';
import { blindSpots, withChecks } from '../../lib/blindspots';
import { runSentinel } from '../../lib/pipeline';
import { createStore } from '../../lib/store';
import { response } from '../fixtures/mockFetch';
import { must } from '../helpers';
import type { FundRow, HttpResponse, NewsItem, UniverseRow } from '../../lib/types';

const FRANKLIN = 'Franklin U. S. Opportunities Equity Active Fund of Funds - Direct Plan - Growth';
const MIDCAP = 'HDFC Mid Cap Fund - Direct Plan - Growth Option';

test('classify files headlines under one blind-spot topic, most specific first', () => {
  assert.equal(classify('HDFC Mid Cap Fund appoints new fund manager')?.id, 'manager_change');
  assert.equal(classify('Franklin suspends fresh SIPs in US feeder funds')?.id, 'scheme_notice');
  assert.equal(classify('Two AMCs announce merger of schemes')?.id, 'scheme_notice');
  assert.equal(classify('Rating agency downgrades bonds held by debt funds')?.id, 'credit_event');
  assert.equal(classify('UTI changes benchmark of its large cap fund to TRI')?.id, 'benchmark_change');
  assert.equal(classify('Sensex rises 500 points on bank rally'), null);
});

test('acceptance: the real Franklin overseas limits of May and July 2026 are caught for the FoF', () => {
  // Headlines as Google News returned them on 2026-10-17 (query in newsQueryFor, last 180 days).
  const real: NewsItem[] = [
    {
      title: 'Franklin Templeton caps investments in two overseas funds from May 18 amid SEBI limit',
      source: 'Business Standard',
      date: '2026-05-17',
      url: 'https://example.com/may',
    },
    {
      title: 'Franklin Templeton Mutual Fund suspends fresh SIP, STP registrations in two overseas schemes',
      source: 'Mint',
      date: '2026-07-13',
      url: 'https://example.com/jul',
    },
    {
      title:
        'Franklin U.S. Opportunities Equity Active Fund Of Fund Review: Plans, NAV, Returns and Portfolio Analysis 2026',
      source: 'x',
      date: '2026-08-05',
      url: 'https://example.com/review',
    },
    {
      title: 'Only one international fund remains open to fresh SIPs',
      source: 'x',
      date: '2026-07-10',
      url: 'https://example.com/other-house',
    },
  ];
  const out = newsFindings({ scheme_code: 118551, name: FRANKLIN }, real, { since: '2026-04-20', max: 5 });
  assert.deepEqual(
    out.map((f) => [f.signal_date, f.topic.id]),
    [
      ['2026-05-17', 'scheme_notice'],
      ['2026-07-13', 'scheme_notice'],
    ],
  );
  // A domestic fund from the same house is not matched by "overseas".
  assert.ok(
    !mentions(
      'Franklin Templeton caps investments in two overseas funds',
      'Franklin India Flexi Cap Fund - Direct - Growth',
    ),
  );
});

test('mentions needs the fund house and a distinctive word, and the query names the fund', () => {
  assert.ok(mentions('Franklin Templeton halts fresh SIPs in U.S. Opportunities fund', FRANKLIN));
  assert.ok(!mentions('Franklin Templeton launches a new gilt fund', FRANKLIN));
  assert.ok(mentions('HDFC Mid Cap Fund gets a new fund manager', MIDCAP));
  assert.ok(!mentions('HDFC Bank shares rise', MIDCAP));
  assert.match(newsQueryFor(FRANKLIN), /^"Franklin U\.S\. Opportunities Equity" \(merger OR .* when:14d$/);
});

const fund = (o: Partial<FundRow> = {}): FundRow => ({
  scheme_code: 118989,
  name: MIDCAP,
  category: 'Equity Scheme - Mid Cap Fund',
  active: true,
  ...o,
});
const row = (o: Partial<UniverseRow> = {}): UniverseRow => ({
  code: 118989,
  name: MIDCAP,
  plan: 'direct',
  option: 'Growth Option',
  category: 'Equity Scheme - Mid Cap Fund',
  canonicalCategory: 'mid cap fund',
  nav: 221.5,
  date: '2026-10-16',
  ...o,
});
const OPTS = { today: '2026-10-17', sourceUrl: 'https://portal.amfiindia.com/spages/NAVAll.txt' };

test('identityFindings: renames, recategorisation, a missing code and a segregated portfolio', () => {
  assert.deepEqual(identityFindings([fund()], [row()], OPTS), []);
  // AMFI's list carries the base name, the stored name carries plan and option: not a rename. (This exact
  // case produced five false 'renamed' notices on the first live run.)
  assert.deepEqual(identityFindings([fund()], [row({ name: 'HDFC Mid Cap Fund' })], OPTS), []);
  const renamed = identityFindings(
    [fund()],
    [row({ name: 'HDFC Midcap Opportunities Fund - Direct Plan - Growth Option' })],
    OPTS,
  );
  assert.equal(renamed.length, 1);
  assert.match(must(renamed[0]).note, /^Regulatory or scheme notice: AMFI now lists scheme 118989 as/);
  assert.match(must(renamed[0]).note, /as "HDFC Midcap Opportunities Fund" \(it was "HDFC Mid Cap Fund"\)/);
  const moved = identityFindings([fund()], [row({ category: 'Equity Scheme - Flexi Cap Fund' })], OPTS);
  assert.match(must(moved[0]).note, /under "Equity Scheme - Flexi Cap Fund"/);
  assert.match(
    must(identityFindings([fund()], [row({ code: 1 })], OPTS)[0]).note,
    /no longer in AMFI's daily scheme list/,
  );
  const seg = identityFindings(
    [fund()],
    [
      row(),
      row({ code: 999, name: 'HDFC Mid Cap Fund ( Segregated - 01102026 ) - Direct Plan - Growth Option' }),
    ],
    OPTS,
  );
  assert.match(must(seg[0]).note, /segregated portfolio next to HDFC Mid Cap Fund/);
  // The list failed to load: say nothing, never "missing".
  assert.deepEqual(identityFindings([fund()], [], OPTS), []);
});

test('newsFindings keeps recent, dated, linked headlines that name the fund and match a topic', () => {
  const item = (o: Partial<NewsItem>): NewsItem => ({
    title: 'HDFC Mid Cap Fund appoints a new fund manager',
    source: 'Mint',
    date: '2026-10-15',
    url: 'https://example.com/a',
    ...o,
  });
  const out = newsFindings(
    { scheme_code: 118989, name: MIDCAP },
    [
      item({}),
      item({ url: 'https://example.com/a' }), // duplicate link
      item({ url: 'https://example.com/b', date: '2026-09-01' }), // too old
      item({ url: 'https://example.com/c', date: null }), // undated
      item({ url: 'https://example.com/d', title: 'HDFC Mid Cap Fund NAV rises' }), // no topic
      item({ url: 'https://example.com/e', title: 'Nippon names a new fund manager' }), // other fund
    ],
    { since: '2026-10-03' },
  );
  assert.equal(out.length, 1);
  assert.equal(must(out[0]).topic.id, 'manager_change');
  assert.match(
    must(out[0]).note,
    /^Fund manager change: a news item may concern HDFC Mid Cap Fund: "HDFC Mid Cap Fund appoints a new fund manager" \(Mint, 2026-10-15\)/,
  );
  assert.equal(must(out[0]).confidence, 'low');
});

test('runSentinel files unconfirmed system signals once and never edits the fund', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  await store.upsertFund(fund());
  const rss = `<rss><channel><item><title>HDFC Mid Cap Fund appoints a new fund manager - Mint</title><source>Mint</source><pubDate>Thu, 15 Oct 2026 08:00:00 GMT</pubDate><link>https://example.com/a</link></item></channel></rss>`;
  const fetchImpl = async (url: string): Promise<HttpResponse> =>
    url.includes('news.google.com') ? response(200, rss) : response(404, '');
  const universe = [row({ name: 'HDFC Midcap Opportunities Fund - Direct Plan - Growth Option' })];
  const now = new Date('2026-10-17T03:00:00Z');
  const first = await runSentinel({ store, fetchImpl, now, universe });
  assert.deepEqual(
    { identity: first.identity, news: first.news, checkedOn: first.checkedOn },
    { identity: 1, news: 1, checkedOn: '2026-10-17' },
  );
  const signals = await store.listSignals();
  assert.equal(signals.length, 2);
  assert.ok(signals.every((s) => s.author === 'system' && !s.confirmed && s.direction === 'watch'));
  assert.equal(must(await store.getFund(118989)).name, MIDCAP, 'the fund row is left as it was');
  const again = await runSentinel({ store, fetchImpl, now, universe });
  assert.deepEqual({ identity: again.identity, news: again.news }, { identity: 0, news: 0 });
  assert.equal((await store.listSignals()).length, 2, 'nothing is filed twice');
});

test('withChecks: found, clear only when the watcher ran, and never claims items it cannot check', () => {
  const spots = blindSpots({ shortName: 'HDFC Mid Cap Fund' });
  const signals = [
    {
      author: 'system',
      note: 'Fund manager change: a news item may concern HDFC Mid Cap Fund: "x"',
      signal_date: '2026-10-15',
      source_url: 'https://example.com/a',
    },
    { author: 'meera', note: 'Fund manager change: my own note', signal_date: '2026-10-16' },
  ];
  const ran = withChecks(spots, { signals, checkedOn: '2026-10-17' });
  const by = (id: string): string => must(ran.find((b) => b.id === id)).status;
  assert.equal(by('manager_change'), 'found');
  assert.equal(by('scheme_notice'), 'clear');
  assert.equal(by('aum_flow'), 'not_checked');
  assert.match(
    must(ran.find((b) => b.id === 'manager_change')).statusText,
    /Found 1 item, latest dated 2026-10-15/,
  );
  const never = withChecks(spots, { signals: [], checkedOn: null });
  assert.ok(never.every((b) => b.status === 'not_checked'));
});
