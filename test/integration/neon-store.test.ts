// The Neon store against real Postgres. Each test gets its own throwaway schema (it_<random>), applies
// db/schema.sql to it, runs the same contract suites as the memory and file stores, and drops it. Only
// schemas named it_* are ever written or dropped; public is never touched.
// Needs TEST_DATABASE_URL (in CI: a Neon branch made for the run). Without it the suite is skipped.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { neon } from '@neondatabase/serverless';
import { createStore } from '../../lib/store';
import { dropSchema, migrate } from '../../lib/store/migrate';
import { coreContract, decisionContract } from '../storeContract';
import { field } from '../../lib/guards';
import { must } from '../helpers';
import type { Store } from '../../lib/types';

const URL = process.env.TEST_DATABASE_URL ?? '';
const skip = URL ? false : 'TEST_DATABASE_URL is not set (CI sets it to a fresh Neon branch)';

async function withSchema(fn: (store: Store, schema: string) => Promise<void>): Promise<void> {
  const schema = `it_${crypto.randomBytes(5).toString('hex')}`;
  await migrate(URL, schema);
  try {
    await fn(createStore({ env: { DATABASE_URL: URL }, schema }), schema);
  } finally {
    await dropSchema(URL, schema);
  }
}

test('neon store: core contract on real Postgres', { skip }, async () => {
  await withSchema(async (store) => {
    assert.equal(store.backend(), 'neon');
    await coreContract(store);
  });
});

test('neon store: decision support contract on real Postgres', { skip }, async () => {
  await withSchema(async (store) => {
    await decisionContract(store);
  });
});

test(
  'schema: migrate is idempotent, RLS is on for every table, checks hold in the database',
  { skip },
  async () => {
    await withSchema(async (store, schema) => {
      await migrate(URL, schema); // second run changes nothing and does not fail
      const sql = neon(URL);
      const tables = await sql.query(
        `select c.relname as name, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = $1 and c.relkind = 'r' order by 1`,
        [schema],
      );
      assert.deepEqual(
        tables.map((t) => field(t, 'name')),
        [
          'decisions',
          'exposure',
          'funds',
          'nav_daily',
          'peer_returns',
          'reports',
          'rules',
          'runs',
          'signals',
          'weekly_snapshots',
        ],
      );
      assert.ok(
        tables.every((t) => field(t, 'rls') === true),
        'row level security off on a table',
      );
      // Constraints the app relies on are enforced by Postgres too, not only by the store's checks.
      await assert.rejects(
        sql.query(
          `insert into "${schema}".reports (week_ending, label) values ('2026-10-10', 'Sell everything')`,
        ),
        /check constraint/,
      );
      await assert.rejects(
        sql.query(
          `insert into "${schema}".decisions (scheme_code, action, reason) values (1, 'watch', '   ')`,
        ),
        /check constraint/,
      );
      // Numbers, dates and jsonb come back in the shapes the engine expects.
      await store.saveSnapshot({
        scheme_code: 1,
        week_ending: '2026-10-09',
        wow: 1.23,
        notes: { benchmarkLabel: 'Nifty 50', benchmarkRef: [1, 2] },
      });
      const snap = must((await store.listSnapshots(1, 1))[0]);
      assert.equal(snap.week_ending, '2026-10-09');
      assert.equal(snap.wow, 1.23);
      assert.deepEqual(snap.notes, { benchmarkLabel: 'Nifty 50', benchmarkRef: [1, 2] });
    });
  },
);

test('dropSchema refuses public', async () => {
  await assert.rejects(dropSchema('postgresql://unused', 'public'), /refusing/);
});
