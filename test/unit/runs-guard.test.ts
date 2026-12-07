// Run guard and run housekeeping (follow-ups to the QA audit).
import test from 'node:test';
import assert from 'node:assert';
import { createStore } from '../../lib/store';
import { closeStaleRuns } from '../../lib/pipeline';
import { manualRunBlocked, RUN_MAX_PER_HOUR } from '../../app/_server/engine';

const NOW = Date.parse('2026-12-07T10:00:00Z');
const ago = (min: number): string => new Date(NOW - min * 60000).toISOString();

test('a finished or failed run never blocks a retry', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  await store.saveRun({
    kind: 'weekly',
    started_at: ago(1),
    finished_at: ago(0),
    status: 'error',
    detail: {},
  });
  assert.equal(await manualRunBlocked('weekly', NOW, store), null);
});

test('a run of the same kind still in progress blocks; another kind does not', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  await store.saveRun({ kind: 'weekly', started_at: ago(2), status: 'running', detail: {} });
  assert.match(String(await manualRunBlocked('weekly', NOW, store)), /already in progress/);
  assert.equal(await manualRunBlocked('daily', NOW, store), null);
});

test('the hourly budget stops runaway runs', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  for (let i = 0; i < RUN_MAX_PER_HOUR; i++)
    await store.saveRun({
      kind: 'daily',
      started_at: ago(50 - i * 5),
      finished_at: ago(49 - i * 5),
      status: 'ok',
      detail: {},
    });
  assert.match(String(await manualRunBlocked('daily', NOW, store)), /in the last hour/);
  assert.equal(await manualRunBlocked('daily', NOW + 11 * 60000, store), null);
});

test('closeStaleRuns marks long-dead running rows as errors and leaves fresh ones', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  await store.saveRun({ kind: 'weekly', started_at: ago(40), status: 'running', detail: {} });
  await store.saveRun({ kind: 'daily', started_at: ago(3), status: 'running', detail: {} });
  assert.equal(await closeStaleRuns(store, new Date(NOW)), 1);
  const runs = await store.listRuns(10);
  const weekly = runs.find((r) => r.kind === 'weekly');
  const daily = runs.find((r) => r.kind === 'daily');
  assert.equal(weekly?.status, 'error');
  assert.match(JSON.stringify(weekly?.detail), /did not finish/);
  assert.equal(daily?.status, 'running');
});
