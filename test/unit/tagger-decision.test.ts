import test from 'node:test';
import assert from 'node:assert/strict';
import { tagNews, geminiTagger } from '../../lib/signalTagger';
import { fundDecisionView } from '../../lib/decisionSupport';
import { response } from '../fixtures/mockFetch';
import { geminiRequest, must, promptOf } from '../helpers';
import type { GeminiRequest } from '../helpers';
import type { Tagger } from '../../lib/signalTagger';
import type { HttpRequestInit, HttpResponse } from '../../lib/types';

const FUNDS = [
  { scheme_code: 118989, name: 'HDFC Mid Cap Fund - Direct Plan - Growth Option', category: 'Mid Cap' },
  { scheme_code: 120716, name: 'UTI Nifty 50 Index Fund - Direct Plan - Growth' },
];
const ITEMS = [
  { title: 'RBI keeps repo rate unchanged', url: 'https://n.test/1', date: '2026-10-08', source: 'ET' },
  { title: 'HDFC Mid Cap Fund adds new stocks', url: 'https://n.test/2', date: '2026-10-09T05:00:00Z' },
  { title: 'Cricket final tonight', url: 'https://n.test/3', date: '2026-10-09' },
  { title: 'Bank stocks rally', url: '', date: '2026-10-09' },
  { title: 'Steel prices fall', url: 'https://n.test/5' },
  { title: 'RBI keeps repo rate unchanged', url: 'https://n.test/1', date: '2026-10-08' },
];

test('tagNews keyword fallback: drops items without url or date, never invents, marks ai unconfirmed', async () => {
  const out = await tagNews(ITEMS, FUNDS, {});
  assert.deepEqual(
    out.map((o) => [o.source_url, o.scheme_code, o.sector]),
    [
      ['https://n.test/1', null, 'Interest rates'],
      ['https://n.test/2', 118989, null],
    ],
  );
  for (const o of out) {
    assert.equal(o.author, 'ai');
    assert.equal(o.confirmed, false);
    assert.equal(o.ai, true);
    assert.equal(o.direction, 'watch');
  }
  assert.equal(must(out[1]).signal_date, '2026-10-09');
  assert.equal(must(out[0]).summary, 'RBI keeps repo rate unchanged');
});

test('tagNews with a model: uses tags, ignores unknown indexes and unknown funds, falls back on error', async () => {
  const gemini: Tagger = async ({ items }) => {
    assert.equal(items.length, 3); // only items with url and date, deduplicated
    return [
      { index: 0, scheme_code: '', sector: 'banking', summary: 'RBI left the repo rate as it was.' },
      { index: 1, scheme_code: '120716', sector: '', summary: '' },
      { index: 7, scheme_code: '120716', sector: 'IT', summary: 'ghost' },
      { index: 2, scheme_code: '555', sector: 'Made up', summary: 'nothing here' },
    ];
  };
  const out = await tagNews(ITEMS, FUNDS, { gemini });
  assert.equal(out.length, 2);
  assert.equal(must(out[0]).sector, 'Banking');
  assert.equal(must(out[0]).summary, 'RBI left the repo rate as it was.');
  assert.equal(must(out[1]).scheme_code, 120716);
  assert.equal(must(out[1]).summary, 'HDFC Mid Cap Fund adds new stocks'); // empty summary becomes the headline
  assert.ok(out.every((o) => ['https://n.test/1', 'https://n.test/2'].includes(o.source_url)));

  const failing = await tagNews(ITEMS, FUNDS, {
    gemini: async () => {
      throw new Error('quota');
    },
  });
  assert.equal(failing.length, 2); // keyword fallback
  assert.deepEqual(await tagNews([], FUNDS, { gemini }), []);
  assert.deepEqual(await tagNews([{ title: 'x', url: '', date: '' }], FUNDS, {}), []);
});

test('geminiTagger sends items and funds through the Gemini endpoint', async () => {
  const requests: GeminiRequest[] = [];
  const fetchImpl = async (_url: string, init?: HttpRequestInit): Promise<HttpResponse> => {
    requests.push(geminiRequest(init?.body));
    const text = JSON.stringify({ items: [{ index: 0, sector: 'Banking', summary: 'S' }] });
    return response(200, { candidates: [{ content: { parts: [{ text }] } }] });
  };
  const tagger = geminiTagger({ env: { GOOGLE_GEMINI_KEY: 'k' }, fetchImpl });
  const out = await tagNews(ITEMS, FUNDS, { gemini: tagger });
  assert.equal(out.length, 1);
  const sent = must(requests[0]);
  assert.match(must(sent.systemInstruction.parts[0]).text, /tag news headlines/);
  assert.equal(must(sent.generationConfig.responseSchema.properties.items).type, 'ARRAY');
  assert.match(promptOf(sent), /RBI keeps repo rate/);
  assert.doesNotMatch(promptOf(sent), /n\.test/); // urls never go to the model
  // no key: tagNews falls back to keywords instead of failing
  const noKey = await tagNews(ITEMS, FUNDS, { gemini: geminiTagger({ env: {}, fetchImpl }) });
  assert.equal(noKey.length, 2);
});

const snaps = [
  {
    scheme_code: 118989,
    week_ending: '2026-10-09',
    as_of: '2026-10-09',
    nav: 110,
    wow: -1,
    cat_wow: 0.5,
    selection: -1.5,
    ytd: 4,
    cat_ytd: 9,
    attribution: 'fund_specific',
    peer_count: 20,
    notes: { benchmarkLabel: 'Nifty Midcap 150' },
  },
  {
    scheme_code: 118989,
    week_ending: '2026-10-02',
    as_of: '2026-10-02',
    nav: 111,
    selection: -2,
    attribution: 'fund_specific',
  },
  { scheme_code: 118989, week_ending: '2026-09-25', as_of: '2026-09-25', nav: 100, selection: -0.1 },
];

test('fundDecisionView assembles rules, signals (Meera first), decision outcome, exposure and blind spots', () => {
  const view = fundDecisionView({
    fund: { scheme_code: 118989, name: 'HDFC Mid Cap' },
    snapshots: snaps,
    rules: [
      {
        id: 1,
        scheme_code: 118989,
        kind: 'behind_peers_weeks',
        params: { weeks: 4, threshold: 3 },
        label: 'Behind',
        active: true,
      },
      { id: 2, scheme_code: null, kind: 'ytd_gap_below', params: { points: -3 }, label: 'YTD', active: true },
      {
        id: 3,
        scheme_code: 120716,
        kind: 'ytd_gap_below',
        params: { points: -3 },
        label: 'Other fund',
        active: true,
      },
    ],
    signals: [
      {
        id: 1,
        scheme_code: 118989,
        author: 'ai',
        confirmed: false,
        note: 'a',
        signal_date: '2026-10-09',
        direction: 'watch',
      },
      {
        id: 2,
        scheme_code: 118989,
        author: 'meera',
        confirmed: true,
        note: 'm',
        signal_date: '2026-10-01',
        direction: 'up',
      },
      {
        id: 3,
        scheme_code: null,
        sector: 'banking',
        author: 'ai',
        confirmed: true,
        note: 's',
        signal_date: '2026-10-05',
        direction: 'down',
      },
      {
        id: 4,
        scheme_code: 120716,
        author: 'meera',
        confirmed: true,
        note: 'x',
        signal_date: '2026-10-05',
        direction: 'up',
      },
      {
        id: 5,
        scheme_code: null,
        sector: 'Pharma',
        author: 'meera',
        confirmed: true,
        note: 'x',
        signal_date: '2026-10-05',
        direction: 'up',
      },
    ],
    decisions: [
      { id: 1, scheme_code: 118989, action: 'watch', reason: 'older', created_at: '2026-09-20T10:00:00Z' },
      {
        id: 2,
        scheme_code: 118989,
        action: 'continue',
        reason: 'newer',
        created_at: '2026-09-28T10:00:00Z',
        check_back_date: '2026-10-10',
      },
    ],
    exposure: [
      { scheme_code: 118989, as_of: '2026-08-31', kind: 'sector', name: 'Banking', weight: 99 },
      {
        scheme_code: 118989,
        as_of: '2026-09-30',
        kind: 'sector',
        name: 'Banking',
        weight: 20,
        source_url: 'https://amc.test/f',
      },
      { scheme_code: 120716, as_of: '2026-09-30', kind: 'sector', name: 'IT', weight: 12 },
    ],
    today: '2026-10-15',
  });
  assert.equal(must(view.label_context).selection, -1.5);
  assert.equal(must(view.label_context).benchmark_label, 'Nifty Midcap 150');
  assert.deepEqual(
    view.rules.map((r) => [r.rule.id, r.fired]),
    [
      [1, true],
      [2, true],
    ],
  );
  assert.equal(view.rules_fired.length, 2);
  assert.deepEqual(
    view.signals.map((s) => [s.id, s.label]),
    [
      [2, 'Meera'],
      [3, 'AI-read, confirmed by Meera'],
      [1, 'AI-read, not confirmed'],
    ],
  );
  // 2026-09-28 has no snapshot on or before it except 09-25 (nav 100); latest is 110
  assert.equal(must(view.last_decision).id, 2);
  assert.equal(must(view.last_decision).return_since, 10);
  assert.equal(must(must(view.last_decision).since).base_date, '2026-09-25');
  assert.equal(must(view.last_decision).check_back_due, true);
  assert.equal(view.exposure.as_of, '2026-09-30');
  assert.equal(view.exposure.level, 'fresh');
  assert.equal(view.exposure.sectors.length, 1);
  assert.equal(must(view.exposure.sectors[0]).weight, 20);
  assert.equal(must(view.exposure.sectors[0]).age_days, 15);
  assert.equal(view.blind_spots.length, 6);
});

test('fundDecisionView with nothing loaded: no exposure, no decision, null return, no invented numbers', () => {
  const view = fundDecisionView({ fund: { scheme_code: 5, name: 'F' }, today: '2026-10-15' });
  assert.equal(view.exposure.loaded, false);
  assert.equal(view.exposure.level, null);
  assert.equal(view.last_decision, null);
  assert.equal(view.label_context, null);
  assert.deepEqual(view.signals, []);
});

test('return_since is null when the decision predates all NAV data; navs param refines the base', () => {
  const base = {
    fund: { scheme_code: 118989, name: 'F' },
    snapshots: snaps,
    decisions: [
      { id: 1, scheme_code: 118989, action: 'watch', reason: 'r', created_at: '2026-01-01T00:00:00Z' },
    ],
    today: '2026-10-15',
  };
  assert.equal(must(fundDecisionView(base).last_decision).return_since, null);
  const refined = fundDecisionView({
    ...base,
    decisions: [
      { id: 1, scheme_code: 118989, action: 'watch', reason: 'r', created_at: '2026-09-29T00:00:00Z' },
    ],
    navs: [{ scheme_code: 118989, nav_date: '2026-09-29', nav: 105 }],
  });
  assert.equal(must(must(refined.last_decision).since).base_nav, 105);
  assert.equal(must(refined.last_decision).return_since, 4.76);
});
