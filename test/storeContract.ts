// Store contract suites shared by every backend: the memory and file stores in the unit tests, and the
// Neon store in test/integration against a real Postgres schema.

import assert from 'node:assert/strict';
import { must } from './helpers';
import type { ExposureInput, Store } from '../lib/types';

export async function coreContract(store: Store): Promise<void> {
  await store.upsertFund({
    scheme_code: 118778,
    name: 'Nippon India Small Cap Fund',
    monthly_sip: '5000',
    added_at: '2026-10-01T00:00:00Z',
  });
  await store.upsertFund({ scheme_code: 120716, name: 'UTI Nifty 50', added_at: '2026-10-02T00:00:00Z' });
  await store.upsertFund({ scheme_code: 118778, plan: 'direct' }); // partial update keeps other columns
  const f = must(await store.getFund(118778));
  assert.equal(f.name, 'Nippon India Small Cap Fund');
  assert.equal(f.monthly_sip, 5000);
  assert.equal(f.plan, 'direct');
  assert.equal(f.active, true);
  assert.deepEqual(
    (await store.listFunds()).map((x) => x.scheme_code),
    [118778, 120716],
  );
  await store.removeFund(120716);
  assert.deepEqual(
    (await store.listFunds()).map((x) => x.scheme_code),
    [118778],
  );
  assert.equal((await store.listFunds({ activeOnly: false })).length, 2);
  assert.equal(await store.getFund(999), null);

  await store.saveNavDaily([
    { scheme_code: 118778, nav_date: '2026-10-13', nav: 200 },
    { scheme_code: 118778, nav_date: '2026-10-14', nav: 201 },
  ]);
  await store.saveNavDaily([
    { scheme_code: 118778, nav_date: '2026-10-14', nav: 999 },
    { scheme_code: 118778, nav_date: '2026-10-14', nav: 202 },
  ]); // upsert, and the last of two rows with one key wins
  const navs = await store.getNavDaily(118778, 5);
  assert.deepEqual(
    navs.map((n) => [n.nav_date, n.nav]),
    [
      ['2026-10-14', 202],
      ['2026-10-13', 200],
    ],
  );

  for (const we of ['2026-09-25', '2026-10-09', '2026-10-02'])
    await store.saveSnapshot({
      scheme_code: 118778,
      week_ending: we,
      wow: 1,
      selection: -1,
      notes: { benchmarkNote: 'a' },
    });
  await store.saveSnapshot({
    scheme_code: 118778,
    week_ending: '2026-10-09',
    wow: 2,
    selection: -1,
    notes: { benchmarkNote: 'b' },
  });
  const snaps = await store.listSnapshots(118778, 2);
  assert.deepEqual(
    snaps.map((s) => [s.week_ending, s.wow]),
    [
      ['2026-10-09', 2],
      ['2026-10-02', 1],
    ],
  );
  assert.equal((await store.listAllSnapshots('2026-10-02')).length, 1);

  await store.saveReport({ week_ending: '2026-10-02', label: 'No action needed', reason: 'r', body: {} });
  await store.saveReport({
    week_ending: '2026-10-09',
    label: 'One fund worth watching',
    reason: 'r2',
    body: { funds: [] },
  });
  assert.equal(must(await store.getLatestReport()).week_ending, '2026-10-09');
  assert.equal((await store.listReports(5)).length, 2);

  const run = await store.saveRun({ kind: 'weekly', started_at: '2026-10-10T03:00:00Z' });
  assert.equal(typeof run.id, 'number');
  const done = await store.saveRun({
    id: run.id,
    status: 'ok',
    finished_at: '2026-10-10T03:01:00Z',
    detail: { n: 5 },
  });
  assert.equal(done.status, 'ok');
  assert.equal(must((await store.listRuns(5))[0]).status, 'ok');

  assert.equal(await store.getPeerReturns('118989:2026-10-09'), null);
  await store.savePeerReturns('118989:2026-10-09', { wow: 1.5, mom: 2, ytd: -3, lagDays: 0 });
  assert.deepEqual(await store.getPeerReturns('118989:2026-10-09'), {
    wow: 1.5,
    mom: 2,
    ytd: -3,
    lagDays: 0,
  });
}

const EXP = (o: ExposureInput = {}): ExposureInput => ({
  scheme_code: 118989,
  as_of: '2026-09-30',
  kind: 'sector',
  name: 'Banking',
  weight: 22.5,
  source_url: 'https://amc.test/factsheet.pdf',
  ...o,
});

export async function decisionContract(store: Store): Promise<void> {
  // exposure
  assert.equal(
    await store.upsertExposure([
      EXP(),
      EXP({ kind: 'holding', name: 'HDFC Bank', sector: 'Banking', weight: 5 }),
    ]),
    2,
  );
  await store.upsertExposure([EXP({ weight: 23 })]); // same key: replaced, not duplicated
  // The same key twice in one batch: the last row wins, in every backend (Postgres refuses a plain
  // INSERT ... ON CONFLICT that touches one row twice, so the store has to settle it first).
  await store.upsertExposure([EXP({ weight: 99 }), EXP({ weight: 23 })]);
  await store.upsertExposure([EXP({ scheme_code: 120716, as_of: '2026-08-31', weight: 30 })]);
  const all = await store.listExposure();
  assert.equal(all.length, 3);
  assert.equal((await store.listExposure({ scheme_code: 118989 })).length, 2);
  assert.equal(
    must((await store.listExposure({ scheme_code: 118989 })).find((r) => r.kind === 'sector')).weight,
    23,
  );
  assert.equal(
    must((await store.listExposure({ scheme_code: 118989 })).find((r) => r.kind === 'sector')).sector,
    null,
  );
  await assert.rejects(store.upsertExposure([EXP({ as_of: '' })]), /as_of/);
  await assert.rejects(store.upsertExposure([EXP({ weight: '' })]), /weight/);
  await assert.rejects(store.upsertExposure([EXP({ kind: 'thing' })]), /kind/);
  assert.equal((await store.listExposure()).length, 3); // nothing partial written

  // signals
  const s1 = await store.addSignal({
    scheme_code: 118989,
    direction: 'watch',
    note: 'Manager interview said smaller tickets',
    signal_date: '2026-10-01',
    confidence: 'high',
  });
  assert.equal(typeof s1.id, 'number');
  assert.ok(s1.created_at);
  assert.equal(s1.author, 'meera');
  assert.equal(s1.confirmed, true);
  assert.equal(s1.source_url, null);
  const s2 = await store.addSignal({
    sector: 'Banking',
    direction: 'down',
    note: 'AI-read headline',
    signal_date: '2026-10-02',
    author: 'ai',
    source_url: 'https://news.test/a',
  });
  assert.equal(s2.confirmed, false);
  assert.equal(s2.scheme_code, null);
  assert.notEqual(s1.id, s2.id);
  assert.deepEqual(
    (await store.listSignals()).map((s) => s.id),
    [s2.id, s1.id],
  );
  assert.equal((await store.listSignals({ scheme_code: 118989 })).length, 1);
  assert.equal((await store.listSignals({ sector: 'Banking' })).length, 1);
  assert.equal((await store.listSignals({ limit: 1 })).length, 1);
  const upd = await store.updateSignal(s2.id, { confirmed: true });
  assert.equal(must(upd).confirmed, true);
  assert.equal(must((await store.listSignals({ sector: 'Banking' }))[0]).confirmed, true);
  assert.equal(await store.updateSignal(9999, { confirmed: true }), null);
  await assert.rejects(
    store.addSignal({ direction: 'up', note: 'x', signal_date: '2026-10-01' }),
    /scheme_code or a sector/,
  );
  await assert.rejects(
    store.addSignal({ scheme_code: 1, direction: 'up', note: '  ', signal_date: '2026-10-01' }),
    /note/,
  );
  await assert.rejects(store.addSignal({ scheme_code: 1, direction: 'up', note: 'x' }), /signal_date/);
  await assert.rejects(
    store.addSignal({ scheme_code: 1, direction: 'sideways', note: 'x', signal_date: '2026-10-01' }),
    /direction/,
  );

  // decisions
  const d1 = await store.addDecision({
    scheme_code: 118989,
    action: 'watch',
    reason: 'Behind peers three weeks',
  });
  const d2 = await store.addDecision({
    scheme_code: 118989,
    action: 'continue',
    reason: 'Recovered',
    check_back_date: '2026-12-01',
  });
  await store.addDecision({ scheme_code: 120716, action: 'continue', reason: 'Index fund, fine' });
  assert.equal(d1.check_back_date, null);
  assert.ok(d2.id > d1.id);
  assert.deepEqual(
    (await store.listDecisions({ scheme_code: 118989 })).map((d) => d.id),
    [d2.id, d1.id],
  );
  assert.equal((await store.listDecisions({ limit: 1 })).length, 1);
  await assert.rejects(store.addDecision({ scheme_code: 118989, action: 'exit', reason: '' }), /reason/);
  await assert.rejects(store.addDecision({ scheme_code: 118989, action: 'sell', reason: 'x' }), /action/);
  await assert.rejects(store.addDecision({ action: 'exit', reason: 'x' }), /scheme_code/);

  // rules
  const r1 = await store.addRule({
    scheme_code: 118989,
    kind: 'behind_peers_weeks',
    params: { weeks: 4, threshold: 3 },
    label: 'Behind 3 of 4',
  });
  await store.addRule({ scheme_code: null, kind: 'ytd_gap_below', params: { points: -3 }, label: 'YTD gap' });
  assert.equal(r1.active, true);
  assert.equal((await store.listRules()).length, 2);
  assert.equal((await store.listRules({ scheme_code: 118989 })).length, 1);
  const removed = await store.removeRule(r1.id);
  assert.equal(must(removed).active, false);
  assert.equal((await store.listRules({ activeOnly: true })).length, 1);
  assert.equal((await store.listRules()).length, 2); // kept for history
  assert.equal(await store.removeRule(9999), null);
  await assert.rejects(store.addRule({ kind: 'nope', params: {}, label: 'x' }), /rule kind/);
  await assert.rejects(store.addRule({ kind: 'ytd_gap_below', params: {}, label: '' }), /label/);
}
