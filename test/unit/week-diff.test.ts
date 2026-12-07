import test from 'node:test';
import assert from 'node:assert/strict';
import { weekDiff, changeLines } from '../../lib/weekDiff';
import type { DueDecision, WeekDiffInput } from '../../lib/weekDiff';
import { formatReportText } from '../../lib/telegram';

const NAMES = {
  118989: 'HDFC Mid Cap Fund',
  118551: 'Franklin U.S. Opportunities FoF',
  120716: 'UTI Nifty 50 Index',
};
const base = (o: Partial<WeekDiffInput> = {}): WeekDiffInput => ({
  weekEnding: '2026-10-16',
  label: 'One fund worth watching',
  watch: [118551],
  names: NAMES,
  previous: {
    week_ending: '2026-10-09',
    label: 'One fund worth watching',
    body: { watch: [118551], rulesFired: [], exposureAsOf: { 118989: '2026-09-30' } },
  },
  rulesFired: [],
  decisions: [],
  exposureAsOf: { 118989: '2026-09-30' },
  ...o,
});

test('a quiet week has no changes and says so in one line', () => {
  const c = weekDiff(base());
  assert.deepEqual(c, []);
  assert.deepEqual(changeLines(c), ['No change since last week.']);
});

test('label and watch-list changes, in a fixed order', () => {
  const c = weekDiff(base({ label: 'Consider reviewing your allocation', watch: [118551, 118989] }));
  assert.deepEqual(
    c.map((x) => x.kind),
    ['label', 'watch_on'],
  );
  assert.match(must0(c).text, /from "One fund worth watching" to "Consider reviewing your allocation"/);
  const off = weekDiff(base({ watch: [] }));
  assert.deepEqual(off, [
    {
      kind: 'watch_off',
      code: 118551,
      text: 'Franklin U.S. Opportunities FoF is no longer on the watch list.',
    },
  ]);
});

test('a rule counts once, the week it starts to apply', () => {
  const fired = [
    { key: '7:118989', code: 118989, label: 'Behind 3 of 4', reason: 'Behind 3 of 4: weeks a, b, c.' },
  ];
  assert.equal(weekDiff(base({ rulesFired: fired }))[0]?.kind, 'rule_fired');
  const again = base({ rulesFired: fired });
  again.previous = {
    ...must(again.previous),
    body: { ...must(again.previous).body, rulesFired: ['7:118989'] },
  };
  assert.deepEqual(weekDiff(again), []);
});

test('check-back dates in the past week are shown with her own reason, others are not', () => {
  const d = (check: string | null): DueDecision => ({
    scheme_code: 118989,
    action: 'watch',
    reason: 'Gap to similar funds is widening',
    check_back_date: check,
    created_at: '2026-09-01T10:00:00Z',
  });
  const c = weekDiff(base({ decisions: [d('2026-10-12'), d('2026-10-09'), d('2026-10-20'), d(null)] }));
  assert.equal(c.length, 1);
  assert.equal(
    must0(c).text,
    'You planned to look again at HDFC Mid Cap Fund by 2026-10-12. On 2026-09-01 you chose "watch" because "Gap to similar funds is widening".',
  );
});

test('a newer disclosure, notices and stale data are listed; disclosures only when comparable', () => {
  const c = weekDiff(
    base({
      exposureAsOf: { 118989: '2026-10-31' },
      notices: [{ code: 118551, text: 'AMFI lists a new name for this fund.' }],
      stale: [{ text: 'Nifty Smallcap 100: not available this week' }],
    }),
  );
  assert.deepEqual(
    c.map((x) => x.kind),
    ['notice', 'exposure', 'stale'],
  );
  const noField = base({ exposureAsOf: { 118989: '2026-10-31' } });
  noField.previous = {
    week_ending: '2026-10-09',
    label: 'One fund worth watching',
    body: { watch: [118551] },
  };
  assert.deepEqual(weekDiff(noField), []);
});

test('the first report says there is nothing to compare with', () => {
  assert.equal(weekDiff(base({ previous: null }))[0]?.kind, 'first');
});

test('the Telegram note puts the changes right after the label and keeps the fund sentences', () => {
  const text = formatReportText(
    {
      week_ending: '2026-10-16',
      label: 'One fund worth watching',
      reason: 'Franklin has trailed its peers.',
      body: {
        changes: [{ kind: 'watch_on', code: 118551, text: 'Franklin is now on the watch list.' }],
        funds: [{ shortName: 'Franklin', sentences: ['One.', 'Two.', 'Three.'] }],
        footer: 'Not advice.',
      },
    },
    {},
  );
  const lines = text.split('\n');
  assert.deepEqual(lines.slice(2, 7), [
    'One fund worth watching',
    'Franklin has trailed its peers.',
    '',
    'What changed since last week:',
    '- Franklin is now on the watch list.',
  ]);
  assert.match(text, /One\. Two\. Three\./);
  const old = formatReportText({ week_ending: '2026-10-09', label: 'x', reason: 'y', body: {} }, {});
  assert.ok(!old.includes('What changed'));
});

function must<T>(x: T | null | undefined): T {
  if (x == null) throw new Error('missing');
  return x;
}
function must0<T>(xs: readonly T[]): T {
  return must(xs[0]);
}
