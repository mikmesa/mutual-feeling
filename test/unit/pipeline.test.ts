import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createStore } from '../../lib/store';
import * as pipeline from '../../lib/pipeline';
import { makeFetch, loadSynthetic, goldenRun, response, FIVE } from '../fixtures/mockFetch';
import { validateReport } from '../../lib/reportValidator';
import { LABELS } from '../../lib/config';
import { z } from 'zod';
import { geminiRequest, must, promptOf } from '../helpers';
import { field } from '../../lib/guards';
import { isAssessmentLabel } from '../../lib/reportValidator';
import { parseJson } from '../../lib/schemas';
import type { Synthetic } from '../fixtures/build-fixtures';
import type { FundFact, ReportFacts, Store } from '../../lib/types';

const num = z.number().nullable();
const windows = z.object({ wow: num, mom: num, ytd: num });

// golden-weekly.json, typed as far as the spot checks below read it.
const goldenSchema = z.looseObject({
  snapshots: z.array(
    z.looseObject({
      scheme_code: z.number(),
      week_ending: z.string(),
      as_of: z.string(),
      peer_count: num,
      attribution: z.string().nullable(),
      wow: num,
      mom: num,
      ytd: num,
      bm_wow: num,
      cat_wow: num,
      market: num,
      segment: num,
      selection: num,
      notes: z.looseObject({ peers: z.array(z.number()), benchmarkKind: z.string() }),
    }),
  ),
  assessment: z.unknown(),
  market: z.unknown(),
  report: z.unknown(),
});
const loadGolden = (): z.infer<typeof goldenSchema> =>
  goldenSchema.parse(
    parseJson(fs.readFileSync(path.join(__dirname, '../fixtures/golden-weekly.json'), 'utf8')),
  );

// The facts Gemini receives, as far as the fake model below reads them.
const factsSchema = z.object({
  funds: z.array(
    z.object({
      schemeCode: z.string(),
      shortName: z.string(),
      returns: z.object({ wow: z.number() }),
      benchmark: z.object({ wow: num }),
      attribution: z.object({ class: z.string().nullable() }),
    }),
  ),
  assessment: z.unknown(),
});

// A fund entry of a saved report body, read back as the facts the template was built from.
const reportFundSchema = z.looseObject({
  schemeCode: z.number(),
  name: z.string(),
  shortName: z.string(),
  sentences: z.array(z.string()),
  returns: windows,
  benchmark: z.object({ label: z.string(), kind: z.string(), wow: num, mom: num, ytd: num }),
  category_median: windows.partial(),
  peerCount: z.number(),
  attribution: z.object({
    class: z.enum(['fund_specific', 'segment_wide', 'broad_market']).nullable(),
    market: num,
    segment: num,
    selection: num,
    vsBenchmark: num.optional(),
    relation: z.enum(['beat', 'lagged', 'in_line']).nullable().optional(),
  }),
  caveats: z.array(z.string()),
});

const NOW = new Date('2026-10-10T03:00:00Z'); // Saturday 08:30 IST

async function seeded(data: Synthetic): Promise<Store> {
  const store = createStore({ backend: 'memory', fresh: true });
  for (const code of FIVE)
    await store.upsertFund({
      scheme_code: code,
      name: must(data.schemes[String(code)]).name,
      category: must(data.schemes[String(code)]).header,
    });
  return store;
}

test('regression: five synthetic histories reproduce the golden weekly outputs', async () => {
  const golden = loadGolden();
  const got = await goldenRun();
  assert.deepEqual(got, golden);
  // Spot checks that the golden file itself encodes the spec:
  const holidayWeek = golden.snapshots.filter((s) => s.week_ending === '2026-10-02');
  assert.ok(holidayWeek.every((s) => s.as_of === '2026-10-01')); // Friday 2 Oct holiday -> Thursday
  const small = must(golden.snapshots.find((s) => s.scheme_code === 118778));
  assert.equal(small.peer_count, 4);
  assert.equal(small.attribution, null); // limited peer data: not attributed
  const mid = must(golden.snapshots.find((s) => s.scheme_code === 118989 && s.week_ending === '2026-10-09'));
  assert.equal(mid.peer_count, 5); // regular plan and IDCW peers excluded, both header spellings merged
  const nifty = must(
    golden.snapshots.find((s) => s.scheme_code === 120716 && s.week_ending === '2026-10-09'),
  );
  assert.equal(nifty.notes.peers.includes(152916), false); // momentum variant is not a Nifty 50 peer
  assert.equal(nifty.notes.benchmarkKind, 'index_fund_nav');
});

test('golden numbers match a hand calculation from the raw fixture', async () => {
  const data = loadSynthetic();
  const golden = loadGolden();
  const navAt = (code: number, d: string): number => {
    let best: number | undefined;
    data.days.forEach((day, i) => {
      if (day <= d) best = must(data.schemes[String(code)]).navs[i];
    });
    return must(best);
  };
  const s = must(golden.snapshots.find((x) => x.scheme_code === 118989 && x.week_ending === '2026-10-09'));
  const r = (a: number, b: number): number => Math.round((a / b - 1) * 10000) / 100;
  assert.equal(s.wow, r(navAt(118989, '2026-10-09'), navAt(118989, '2026-10-02')));
  assert.equal(s.mom, r(navAt(118989, '2026-10-09'), navAt(118989, '2026-09-09')));
  assert.equal(s.ytd, r(navAt(118989, '2026-10-09'), navAt(118989, '2025-12-31')));
  assert.equal(s.bm_wow, r(navAt(147622, '2026-10-09'), navAt(147622, '2026-10-02')));
  assert.equal(s.market, s.bm_wow);
  assert.equal(s.segment, Math.round((must(s.cat_wow) - must(s.bm_wow)) * 100) / 100);
  assert.equal(s.selection, Math.round((must(s.wow) - must(s.cat_wow)) * 100) / 100);
});

test('runDaily saves the latest NAV for each active fund and records a run', async () => {
  const data = loadSynthetic();
  const store = await seeded(data);
  const r = await pipeline.runDaily({ store, fetchImpl: makeFetch({ data }), now: NOW });
  assert.equal(r.status, 'ok');
  assert.equal(r.saved.length, 5);
  const nav = await store.getNavDaily(118778, 1);
  assert.equal(must(nav[0]).nav_date, '2026-10-09');
  const runs = await store.listRuns(1);
  assert.equal(must(runs[0]).kind, 'daily');
  assert.equal(must(runs[0]).status, 'ok');
});

test('runDaily marks a partial run when one fund fails', async () => {
  const data = loadSynthetic();
  const store = await seeded(data);
  await store.upsertFund({ scheme_code: 999999, name: 'Gone' });
  const r = await pipeline.runDaily({ store, fetchImpl: makeFetch({ data }), now: NOW });
  assert.equal(r.status, 'partial');
  assert.equal(must(r.errors[0]).code, 999999);
});

test('runWeekly with Gemini: snapshots, report, Telegram text and run record', async () => {
  pipeline._resetUniverseCache();
  const data = loadSynthetic();
  const store = await seeded(data);
  let geminiCalls = 0;
  const fetchImpl = makeFetch({
    data,
    gemini: (body) => {
      geminiCalls++;
      const facts = factsSchema.parse(parseJson(promptOf(geminiRequest(body)).replace(/^FACTS:\n/, '')));
      const out = {
        funds: facts.funds.map((f) => ({
          schemeCode: f.schemeCode,
          sentences: [
            `${f.shortName} moved ${Math.abs(f.returns.wow).toFixed(2)}% this week.`,
            `Its benchmark moved ${f.benchmark.wow == null ? 'an unknown amount' : `${Math.abs(f.benchmark.wow).toFixed(2)}%`}.`,
            f.attribution.class === 'fund_specific'
              ? 'This looks specific to the fund.'
              : f.attribution.class
                ? 'Headlines point to a market-wide move.'
                : 'There is not enough peer data to say more.',
          ],
        })),
        assessment: facts.assessment,
        headline: 'A quiet week for the portfolio.',
      };
      return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
    },
  });
  const sent: string[] = [];
  const r = await pipeline.runWeekly({
    store,
    fetchImpl,
    now: NOW,
    env: { GOOGLE_GEMINI_KEY: 'k' },
    sendTelegram: async (text) => {
      sent.push(text);
      return { sent: true };
    },
  });
  assert.equal(geminiCalls, 1);
  assert.equal(r.report.generator, 'gemini');
  assert.equal(r.report.week_ending, '2026-10-09');
  assert.equal(r.snapshots.length, 5);
  const label = r.report.label;
  assert.ok(isAssessmentLabel(label) && Object.values(LABELS).includes(label));
  assert.equal(must(r.report.body?.funds).length, 5);
  assert.equal(r.market.length, 3);
  assert.ok(r.market.every((m) => m.kind === 'index_fund_nav')); // Yahoo mocked as 429
  assert.equal(r.headlines.length, 2);
  assert.equal(sent.length, 1);
  assert.ok(must(sent[0]).indexOf(label) < must(sent[0]).indexOf('UTI Nifty 50')); // assessment first
  assert.match(must(sent[0]), /not investment advice/);
  const latest = await store.getLatestReport();
  assert.equal(must(latest).week_ending, '2026-10-09');
  const runs = await store.listRuns(5);
  assert.equal(must(runs[0]).kind, 'weekly');
  assert.equal(field(must(runs[0]).detail, 'generator'), 'gemini');
});

test('runWeekly without Gemini keys uses the template, which passes the validator', async () => {
  pipeline._resetUniverseCache();
  const data = loadSynthetic();
  const store = await seeded(data);
  const r = await pipeline.runWeekly({
    store,
    fetchImpl: makeFetch({ data }),
    now: NOW,
    env: {},
    notify: false,
  });
  assert.equal(r.report.generator, 'template');
  const bodyFunds = z.array(reportFundSchema).parse(r.report.body?.funds);
  const label = r.report.label;
  assert.ok(isAssessmentLabel(label));
  const facts: ReportFacts = {
    funds: bodyFunds.map((f): FundFact => ({
      ...f,
      schemeCode: String(f.schemeCode),
      category: { median: f.category_median, peerCount: f.peerCount },
    })),
    assessment: { label, reason: r.report.reason ?? '' },
    weekEnding: r.report.week_ending,
  };
  assert.ok(bodyFunds.every((f) => f.sentences.length === 3));
  assert.equal(
    validateReport(
      {
        funds: bodyFunds.map((f) => ({ schemeCode: String(f.schemeCode), sentences: f.sentences })),
        assessment: { label, reason: r.report.reason ?? '' },
        headline: r.report.headline ?? '',
      },
      facts,
    ).ok,
    true,
  );
});

test('runWeekly with no funds records an error run', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  await assert.rejects(
    pipeline.runWeekly({ store, fetchImpl: makeFetch(), now: NOW, env: {}, notify: false }),
    /No active funds/,
  );
  assert.equal(must((await store.listRuns(1))[0]).status, 'error');
});

test('backfill builds one snapshot per fund per week, oldest first, ending on the latest Friday', async () => {
  pipeline._resetUniverseCache();
  const data = loadSynthetic();
  const store = await seeded(data);
  const r = await pipeline.backfill({ store, weeks: 12, fetchImpl: makeFetch({ data }), now: NOW });
  assert.equal(r.status, 'ok');
  assert.equal(r.snapshots, 60);
  assert.equal(r.weeks[0], '2026-07-24');
  assert.equal(r.weeks[11], '2026-10-09');
  assert.equal((await store.listSnapshots(118989, 12)).length, 12);
});

test('previewFund: valid fund, IDCW rejection, bad code and unknown code', async () => {
  pipeline._resetUniverseCache();
  const data = loadSynthetic();
  const fetchImpl = makeFetch({ data });
  const ok = await pipeline.previewFund('118989', { fetchImpl });
  if (!('name' in ok)) assert.fail(ok.reason);
  assert.equal(ok.ok, true);
  assert.equal(ok.name, 'HDFC Mid Cap Fund - Direct Plan - Growth Option');
  assert.equal(ok.canonicalCategory, 'mid cap fund');
  assert.equal(ok.plan, 'direct');
  assert.equal(ok.latestDate, '2026-10-09');
  assert.equal(ok.benchmark.label, 'Nifty Midcap 150');
  assert.equal(ok.peerCount, 5);
  assert.equal(ok.growth, true);

  const idcw = await pipeline.previewFund('900107', { fetchImpl });
  assert.equal(idcw.ok, false);
  if (!('idcw' in idcw)) assert.fail(idcw.reason);
  assert.equal(idcw.idcw, true);
  assert.match(must(idcw.reason), /IDCW/);

  assert.equal((await pipeline.previewFund('12x', { fetchImpl })).ok, false);
  const missing = await pipeline.previewFund('123456', { fetchImpl });
  assert.equal(missing.ok, false);
  assert.match(must(missing.reason), /No scheme found/);
});

test('a benchmark override saved on the fund row is used', async () => {
  pipeline._resetUniverseCache();
  const data = loadSynthetic();
  const store = await seeded(data);
  await store.upsertFund({
    scheme_code: 118989,
    benchmark_label: 'Custom index',
    benchmark_kind: 'index_fund_nav',
    benchmark_ref: '119063',
  });
  const r = await pipeline.runWeekly({
    store,
    fetchImpl: makeFetch({ data }),
    now: NOW,
    env: {},
    notify: false,
  });
  const s = must(r.snapshots.find((x) => x.scheme_code === 118989));
  assert.equal(s.notes.benchmarkLabel, 'Custom index');
  assert.deepEqual(s.notes.benchmarkRef, { schemeCode: 119063 });
});
