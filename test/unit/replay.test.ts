import test from 'node:test';
import assert from 'node:assert/strict';
import { replayLabels, replayMarkdown } from '../../lib/replay';
import type { SnapshotRow } from '../../lib/types';
import { must } from '../helpers';

// Fridays from 2026-01-02, one row per week with the given weekly selection (fund minus category median).
function series(code: number, selections: readonly number[]): SnapshotRow[] {
  return selections.map((selection, i) => {
    const d = new Date(Date.UTC(2026, 0, 2 + 7 * i));
    return {
      scheme_code: code,
      week_ending: d.toISOString().slice(0, 10),
      ytd: 1,
      cat_ytd: 1,
      bm_ytd: 1,
      peer_count: 20,
      selection,
      notes: {},
    };
  });
}

test('replayLabels: the same rules as the Saturday job, week by week', () => {
  // Fund 1 lags (-1 < -0.75 tolerance) in weeks 3 to 6, so it is on watch from week 5 (3 of the last 4).
  const laggard = series(1, [0, 0, -1, -1, -1, -1, 0, 0, 0, 0]);
  const steady = series(2, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const r = replayLabels({
    funds: [
      { code: 1, name: 'Laggard', kind: 'equity' },
      { code: 2, name: 'Steady', kind: 'equity' },
    ],
    snapshots: { 1: [...laggard].reverse(), 2: steady }, // any order in, sorted inside
    horizon: 2,
  });
  assert.equal(r.weeks.length, 10);
  assert.deepEqual(
    r.weeks.map((w) => w.watch.join(',')),
    ['', '', '', '', '1', '1', '1', '', '', ''],
  );
  assert.equal(r.weeks[4]?.label, 'One fund worth watching');
  assert.equal(r.weeks[0]?.label, 'No action needed');
  assert.deepEqual(r.labelCounts, { 'No action needed': 7, 'One fund worth watching': 3 });
});

test('replayLabels: outcomes compare flagged and unflagged weeks and never guess missing future', () => {
  // Flagged in weeks 5-7 (index 4-6). Next 2 weeks' selection sum: week 5 -> -1+0 < 0 (trailed),
  // week 6 -> 0+0 (not), week 7 -> 0+0 (not). Last 2 weeks have no full future.
  const r = replayLabels({
    funds: [{ code: 1, name: 'Laggard', kind: 'equity' }],
    snapshots: { 1: series(1, [0, 0, -1, -1, -1, -1, 0, 0, 0, 0]) },
    horizon: 2,
  });
  const o = must(r.outcomes[0]);
  assert.deepEqual(o.flagged, { weeks: 3, trailedAfter: 1, rate: 33.33 });
  assert.equal(o.notFlagged.weeks, 5);
  assert.equal(r.total.noFuture, 2);
  const md = replayMarkdown(r, { note: 'Synthetic.' });
  assert.match(md, /\| Laggard \| 3 \| 1 \(33%\) \| 5 \|/);
  assert.match(md, /2 fund-weeks near the end/);
});
