// Label replay (docs/TEN_X.md section 8, item 1). Runs the same rules as the Saturday job (lib/assessment.ts)
// week by week over reconstructed snapshots, and scores the "watch" flag against what happened next.
// Pure: the caller supplies the snapshots. Nothing here writes anywhere.
//
// Outcome for a fund-week: did the fund keep trailing its peers over the next `horizon` weeks, that is, is the
// sum of its weekly selection (fund minus category median) over those weeks below zero? Comparing that rate
// for flagged and unflagged weeks says whether the flag carries information. Weeks without enough future
// data are left out and counted, never guessed.

import { assess, fundStatus } from './assessment';
import { THRESHOLDS } from './config';
import { round2 } from './returns';
import type { AssessFund, AssessmentLabel, FundKind, SnapshotRow } from './types';

export interface ReplayFund {
  code: number;
  name: string;
  kind?: FundKind;
  canonicalCategory?: string;
  monthlySip?: number | null;
}

export interface ReplayWeek {
  weekEnding: string;
  label: AssessmentLabel;
  rule: string;
  watch: number[];
  funds: number;
}

export interface OutcomeCounts {
  weeks: number;
  trailedAfter: number;
  rate: number | null;
}

export interface FundOutcome {
  code: number;
  name: string;
  flagged: OutcomeCounts;
  notFlagged: OutcomeCounts;
}

export interface ReplayResult {
  weeks: ReplayWeek[];
  horizon: number;
  outcomes: FundOutcome[];
  total: { flagged: OutcomeCounts; notFlagged: OutcomeCounts; noFuture: number };
  labelCounts: Record<string, number>;
}

const counts = (weeks: number, trailedAfter: number): OutcomeCounts => ({
  weeks,
  trailedAfter,
  rate: weeks > 0 ? round2((trailedAfter / weeks) * 100) : null,
});

/**
 * replayLabels({ funds, snapshots, horizon }).
 * snapshots: { [code]: rows } in any order; each fund is sorted by week_ending here.
 */
export function replayLabels({
  funds,
  snapshots,
  horizon = 12,
}: {
  funds: readonly ReplayFund[];
  snapshots: Readonly<Record<string, readonly SnapshotRow[]>>;
  horizon?: number;
}): ReplayResult {
  const byFund = new Map<number, SnapshotRow[]>();
  for (const f of funds)
    byFund.set(
      f.code,
      [...(snapshots[String(f.code)] ?? [])].sort((a, b) => (a.week_ending < b.week_ending ? -1 : 1)),
    );
  const allWeeks = [
    ...new Set([...byFund.values()].flatMap((rows) => rows.map((r) => r.week_ending))),
  ].sort();
  const { window } = THRESHOLDS.persistence;

  const weeks: ReplayWeek[] = [];
  const flaggedByFundWeek = new Map<string, boolean>();
  for (const we of allWeeks) {
    const present: AssessFund[] = [];
    const history: Record<string, SnapshotRow[]> = {};
    for (const f of funds) {
      const rows = byFund.get(f.code) ?? [];
      const upto = rows.filter((r) => r.week_ending <= we);
      const now = upto[upto.length - 1];
      if (now?.week_ending !== we) continue;
      const recent = upto.slice(-window).reverse(); // newest first, as the Saturday job reads them
      history[String(f.code)] = recent;
      const fund: AssessFund = {
        code: f.code,
        name: f.name,
        monthlySip: f.monthlySip ?? null,
        snapshot: now,
        ...(f.kind ? { kind: f.kind } : {}),
        ...(f.canonicalCategory ? { canonicalCategory: f.canonicalCategory } : {}),
      };
      present.push(fund);
      flaggedByFundWeek.set(`${f.code}|${we}`, fundStatus(fund, recent).watch);
    }
    if (present.length === 0) continue;
    const a = assess({ funds: present, history });
    weeks.push({
      weekEnding: we,
      label: a.label,
      rule: a.details.rule,
      watch: a.watch,
      funds: present.length,
    });
  }

  let noFuture = 0;
  const outcomes: FundOutcome[] = funds.map((f) => {
    const rows = byFund.get(f.code) ?? [];
    let fw = 0;
    let ft = 0;
    let nw = 0;
    let nt = 0;
    rows.forEach((r, i) => {
      const flagged = flaggedByFundWeek.get(`${f.code}|${r.week_ending}`);
      if (flagged === undefined) return;
      const future = rows.slice(i + 1, i + 1 + horizon).map((x) => x.selection);
      if (future.length < horizon || future.some((x) => x == null)) {
        noFuture++;
        return;
      }
      const trailed = future.reduce<number>((s, x) => s + (x ?? 0), 0) < 0;
      if (flagged) {
        fw++;
        if (trailed) ft++;
      } else {
        nw++;
        if (trailed) nt++;
      }
    });
    return { code: f.code, name: f.name, flagged: counts(fw, ft), notFlagged: counts(nw, nt) };
  });

  const sum = (pick: (o: FundOutcome) => OutcomeCounts): OutcomeCounts =>
    counts(
      outcomes.reduce((s, o) => s + pick(o).weeks, 0),
      outcomes.reduce((s, o) => s + pick(o).trailedAfter, 0),
    );
  const labelCounts: Record<string, number> = {};
  for (const w of weeks) labelCounts[w.label] = (labelCounts[w.label] ?? 0) + 1;
  return {
    weeks,
    horizon,
    outcomes,
    total: { flagged: sum((o) => o.flagged), notFlagged: sum((o) => o.notFlagged), noFuture },
    labelCounts,
  };
}

/** Markdown summary for docs; every figure comes from the result. */
export function replayMarkdown(r: ReplayResult, { note }: { note: string }): string {
  const pct = (c: OutcomeCounts): string => (c.rate == null ? 'n/a' : `${c.rate.toFixed(0)}%`);
  const lines: string[] = [];
  const first = r.weeks[0]?.weekEnding ?? 'n/a';
  const last = r.weeks[r.weeks.length - 1]?.weekEnding ?? 'n/a';
  lines.push(`Replay of ${r.weeks.length} Saturdays, ${first} to ${last}. ${note}`, '');
  lines.push('| Label | Weeks |', '| --- | --- |');
  for (const [label, n] of Object.entries(r.labelCounts)) lines.push(`| ${label} | ${n} |`);
  lines.push('');
  lines.push(
    `Did a "watch" flag carry information? Share of fund-weeks where the fund kept trailing its peers over the next ${r.horizon} weeks (sum of weekly gaps to the category median below zero):`,
    '',
  );
  lines.push(
    '| Fund | Flagged weeks | Kept trailing after | Not flagged weeks | Kept trailing after |',
    '| --- | --- | --- | --- | --- |',
  );
  for (const o of r.outcomes)
    lines.push(
      `| ${o.name} | ${o.flagged.weeks} | ${o.flagged.trailedAfter} (${pct(o.flagged)}) | ${o.notFlagged.weeks} | ${o.notFlagged.trailedAfter} (${pct(o.notFlagged)}) |`,
    );
  lines.push(
    `| All funds | ${r.total.flagged.weeks} | ${r.total.flagged.trailedAfter} (${pct(r.total.flagged)}) | ${r.total.notFlagged.weeks} | ${r.total.notFlagged.trailedAfter} (${pct(r.total.notFlagged)}) |`,
    '',
  );
  lines.push(
    `${r.total.noFuture} fund-weeks near the end had fewer than ${r.horizon} later weeks and are left out of the outcome table.`,
  );
  lines.push('', '| Week ending | Label | Rule | Funds on watch |', '| --- | --- | --- | --- |');
  for (const w of r.weeks)
    lines.push(`| ${w.weekEnding} | ${w.label} | ${w.rule} | ${w.watch.join(', ') || 'none'} |`);
  return lines.join('\n');
}
