// "What changed since last Saturday". Pure: compares this week's computed
// facts with the previous stored report and lists only fixed, documented kinds of change, so a quiet week
// reads in seconds. Every line is written here from stored facts; the AI never sees or writes these lines,
// and the three sentences per fund are unchanged.
//
// Kinds, in the order they are shown:
//   label       the overall answer changed
//   watch_on    a fund joined the watch list; watch_off: a fund left it
//   rule_fired  one of Meera's own rules applies this week and did not last week
//   check_back  a decision's check-back date fell in the past week
//   notice      something the blind-spot watcher found this week (lib/sentinel.ts)
//   exposure    a newer holdings disclosure was loaded
//   stale       a data caveat this week (old prices, an index that could not be fetched)

import type { StoredReportBody, WeekChange } from './types';

export interface FiredRule {
  /** Stable key: rule id and fund code, so the same rule on two funds counts twice. */
  key: string;
  code: number;
  label: string;
  reason: string;
}

export interface DueDecision {
  scheme_code: number;
  action: string;
  reason: string;
  check_back_date: string | null;
  created_at: string;
}

export interface WeekDiffInput {
  weekEnding: string;
  label: string;
  watch: readonly number[];
  names: Readonly<Record<string, string>>;
  previous: { week_ending: string; label?: string | undefined; body?: StoredReportBody | undefined } | null;
  rulesFired: readonly FiredRule[];
  decisions: readonly DueDecision[];
  exposureAsOf: Readonly<Record<string, string>>;
  notices?: readonly { code?: number; text: string }[];
  stale?: readonly { code?: number; text: string }[];
}

const DAY = 86_400_000;
const minusDays = (iso: string, n: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);

export function weekDiff(input: WeekDiffInput): WeekChange[] {
  const name = (code: number): string => input.names[String(code)] ?? String(code);
  const prev = input.previous;
  if (!prev)
    return [{ kind: 'first', text: 'This is the first report, so there is nothing to compare with yet.' }];
  const body = prev.body ?? {};
  const out: WeekChange[] = [];

  if (prev.label && prev.label !== input.label)
    out.push({ kind: 'label', text: `The overall answer changed from "${prev.label}" to "${input.label}".` });

  if (Array.isArray(body.watch)) {
    const before = new Set(body.watch);
    const now = new Set(input.watch);
    for (const c of input.watch)
      if (!before.has(c))
        out.push({ kind: 'watch_on', code: c, text: `${name(c)} is now on the watch list.` });
    for (const c of body.watch)
      if (!now.has(c))
        out.push({ kind: 'watch_off', code: c, text: `${name(c)} is no longer on the watch list.` });
  }

  const firedBefore = new Set(body.rulesFired ?? []);
  for (const r of input.rulesFired)
    if (!firedBefore.has(r.key))
      out.push({
        kind: 'rule_fired',
        code: r.code,
        text: `Your rule applies to ${name(r.code)}: ${r.reason}`,
      });

  const from = prev.week_ending < input.weekEnding ? prev.week_ending : minusDays(input.weekEnding, 7);
  for (const d of input.decisions) {
    const due = d.check_back_date;
    if (!due || due <= from || due > input.weekEnding) continue;
    out.push({
      kind: 'check_back',
      code: d.scheme_code,
      text: `You planned to look again at ${name(d.scheme_code)} by ${due}. On ${d.created_at.slice(0, 10)} you chose "${d.action}" because "${d.reason}".`,
    });
  }

  for (const n of input.notices ?? [])
    out.push({ kind: 'notice', ...(n.code === undefined ? {} : { code: n.code }), text: n.text });

  // Only comparable when last week's report recorded which disclosures it saw.
  if (body.exposureAsOf)
    for (const [code, asOf] of Object.entries(input.exposureAsOf)) {
      const was = body.exposureAsOf[code];
      if (was !== asOf && (was === undefined || asOf > was))
        out.push({
          kind: 'exposure',
          code: Number(code),
          text: `A newer holdings disclosure for ${name(Number(code))} is loaded (as of ${asOf}).`,
        });
    }

  for (const s of input.stale ?? [])
    out.push({ kind: 'stale', ...(s.code === undefined ? {} : { code: s.code }), text: s.text });
  return out;
}

/** The lines shown at the top of the note. A quiet week says so in one line. */
export function changeLines(changes: readonly WeekChange[] | null | undefined): string[] {
  const list = changes ?? [];
  if (list.length === 0) return ['No change since last week.'];
  return list.map((c) => `- ${c.text}`);
}
