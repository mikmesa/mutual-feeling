// Persistence and the portfolio label (spec 3.6). Pure rules, never AI. Same input, same output.
//
// funds:   [{ code, name, kind, canonicalCategory, monthlySip, snapshot }]
//          snapshot is this week's weekly_snapshots row: { ytd, bm_ytd, cat_ytd, peer_count, selection, ... }
// history: { [code]: weekly_snapshots rows, newest first, including this week }
//
// A fund is "watch" when selection < -tol in at least 3 of its last 4 weekly snapshots, or when its YTD
// return is more than watchYtdPp behind its category median (only when peer data is not limited).

import { THRESHOLDS, LABELS, RULES_VERSION } from './config';
import { round2 } from './returns';
import { daysBetween } from './dates';
import { orZero } from './guards';
import type {
  AssessFund,
  AssessSnapshot,
  Assessment,
  AssessmentLabel,
  AssessmentRule,
  AssessmentWeight,
  FundStatus,
  WatchReason,
} from './types';

const fmt = (x: number): string => Math.abs(x).toFixed(2);
const shortName = (n: string | null | undefined): string =>
  (n || '').replace(/\s*-\s*(direct|regular) plan.*$/i, '').trim();

export function fundStatus(
  f: AssessFund,
  rows: readonly (AssessSnapshot | null | undefined)[] | undefined,
): FundStatus {
  const kind = f.kind ?? 'equity';
  const tol = THRESHOLDS.tol[kind];
  const ytdLimit = THRESHOLDS.watchYtdPp[kind];
  const { window, min } = THRESHOLDS.persistence;
  const recent = (rows ?? []).slice(0, window);
  const considered = recent.filter((r): r is AssessSnapshot & { selection: number } => r?.selection != null);
  const weeksLagging = considered.filter((r) => r.selection < -tol).length;
  const s: AssessSnapshot = f.snapshot ?? recent[0] ?? {};
  const peerOk = s.peer_count == null || s.peer_count >= THRESHOLDS.minPeers;
  const ytdSelection = peerOk && s.ytd != null && s.cat_ytd != null ? round2(s.ytd - s.cat_ytd) : null;
  const reasons: WatchReason[] = [];
  if (weeksLagging >= min) reasons.push('persistent');
  if (ytdSelection != null && ytdSelection < -ytdLimit) reasons.push('ytd');
  return {
    code: f.code,
    name: shortName(f.name),
    kind,
    tol,
    ytdLimit,
    weeksLagging,
    weeksConsidered: considered.length,
    window,
    ytdSelection,
    watch: reasons.length > 0,
    reasons,
  };
}

function fundReason(st: FundStatus): string {
  const parts: string[] = [];
  if (st.reasons.includes('persistent'))
    parts.push(`has trailed its peers in ${st.weeksLagging} of the last ${st.window} weeks`);
  if (st.ytdSelection != null && st.ytdSelection < 0 && (st.reasons.includes('ytd') || parts.length > 0))
    parts.push(
      `is ${fmt(st.ytdSelection)} points behind ${parts.length > 0 ? 'them' : 'its peers'} this year`,
    );
  return `${st.name} ${parts.join(' and ')}`;
}

export interface AssessInput {
  funds?: readonly AssessFund[];
  history?: Readonly<Record<string, readonly (AssessSnapshot | null | undefined)[] | undefined>>;
}

export function assess({ funds = [], history = {} }: AssessInput = {}): Assessment {
  const statuses = funds.map((f) => fundStatus(f, history[String(f.code)]));
  const watch = statuses.filter((s) => s.watch);

  // Weights from monthly SIP, equal when none is set.
  const sips = funds.map((f) => orZero(Number(f.monthlySip)));
  const totalSip = sips.reduce((a, b) => a + b, 0);
  const share = (i: number): number =>
    totalSip > 0 ? (sips[i] ?? 0) / totalSip : 1 / (funds.length === 0 ? 1 : funds.length);
  const weights: AssessmentWeight[] = funds.map((f, i) => ({
    code: f.code,
    weight: (round2(share(i) * 100) ?? 0) / 100,
    basis: totalSip > 0 ? 'monthly_sip' : 'equal',
  }));
  const rawW = funds.map((_, i) => share(i));

  // Portfolio YTD vs benchmark mix, over funds that have both numbers (weights renormalised).
  let wSum = 0;
  let pY = 0;
  let bY = 0;
  funds.forEach((f, i) => {
    const s = f.snapshot ?? {};
    const w = rawW[i] ?? 0;
    if (s.ytd != null && s.bm_ytd != null) {
      wSum += w;
      pY += w * s.ytd;
      bY += w * s.bm_ytd;
    }
  });
  const portfolioYtd = wSum > 0 ? round2(pY / wSum) : null;
  const benchmarkMixYtd = wSum > 0 ? round2(bY / wSum) : null;
  const portfolioGap =
    portfolioYtd != null && benchmarkMixYtd != null ? round2(portfolioYtd - benchmarkMixYtd) : null;

  const smallIdx = funds
    .map((f, i) => (f.canonicalCategory === 'small cap fund' ? i : -1))
    .filter((i) => i >= 0);
  const smallShare = smallIdx.reduce((a, i) => a + (rawW[i] ?? 0), 0);
  const smallWatch = smallIdx.some((i) => statuses[i]?.watch === true);

  let label: AssessmentLabel;
  let reason: string;
  let rule: AssessmentRule;
  const smallOnWatch = smallIdx.map((i) => statuses[i]).find((s) => s?.watch === true);
  if (watch.length >= 2) {
    label = LABELS.review;
    rule = 'two_or_more_watch';
    reason = `${watch.length} funds need attention: ${watch.map(fundReason).join('; ')}.`;
  } else if (smallShare > THRESHOLDS.segmentShareMax && smallWatch && smallOnWatch) {
    label = LABELS.review;
    rule = 'small_cap_concentration';
    reason = `Small cap makes up ${Math.round(smallShare * 100)} percent of the monthly SIP and ${fundReason(smallOnWatch)}.`;
  } else if (
    portfolioGap != null &&
    portfolioYtd != null &&
    benchmarkMixYtd != null &&
    portfolioGap < -THRESHOLDS.portfolioGapPp
  ) {
    label = LABELS.review;
    rule = 'portfolio_gap';
    reason = `This year the portfolio has returned ${portfolioYtd.toFixed(2)} percent against ${benchmarkMixYtd.toFixed(2)} percent for the matching benchmark mix, ${fmt(portfolioGap)} points behind.`;
  } else if (watch.length === 1 && watch[0]) {
    label = LABELS.one;
    rule = 'one_watch';
    reason = `${fundReason(watch[0])}.`;
  } else {
    label = LABELS.none;
    rule = 'none';
    reason =
      `No fund has trailed its peers in ${THRESHOLDS.persistence.min} of the last ${THRESHOLDS.persistence.window} weeks or fallen well behind them this year` +
      (portfolioGap != null
        ? `, and the portfolio is ${portfolioGap >= 0 ? 'ahead of' : 'behind'} its benchmark mix by ${fmt(portfolioGap)} points this year.`
        : '.');
  }

  // Rule DQ-1: missing or stale data never produces a reassuring answer. When the rules above would say
  // "No action needed" but a fund's numbers are missing or stale, the week is marked inconclusive and the
  // reason says exactly which fund and why. Watch and review labels stand: they rest on data that exists.
  const dataIssues = funds.flatMap((f) => {
    const s = f.snapshot;
    const name = shortName(f.name);
    if (!s) return [{ code: f.code, name, issue: 'no data for this week' }];
    if (s.wow == null && s.ytd == null)
      return [{ code: f.code, name, issue: 'returns could not be calculated' }];
    // QA-02: the fund's own NAV can be stale (delayed publication, suspended or merged scheme) even when
    // its benchmark is fresh. lag_days only measures the benchmark, so the fund is checked separately.
    const fundLag = s.as_of && s.week_ending ? daysBetween(s.as_of, s.week_ending) : null;
    if (fundLag != null && fundLag > THRESHOLDS.staleLagDays)
      return [
        { code: f.code, name, issue: `latest NAV is ${fundLag} days old (${s.as_of ?? 'unknown date'})` },
      ];
    if (s.lag_days != null && s.lag_days > THRESHOLDS.staleLagDays)
      return [{ code: f.code, name, issue: `benchmark data is ${s.lag_days} days old` }];
    if (s.bm_wow == null && s.bm_ytd == null)
      return [{ code: f.code, name, issue: 'benchmark comparison unavailable' }];
    return [];
  });
  const inconclusive = funds.length === 0 || (label === LABELS.none && dataIssues.length > 0);
  if (funds.length === 0) {
    reason = 'There are no active funds to assess. Add a fund on the Funds page.';
  } else if (inconclusive) {
    reason =
      `Inconclusive: ${dataIssues.map((d) => `${d.name} (${d.issue})`).join('; ')}. ` +
      'Nothing in the data that is available points to a problem, but with these gaps this week cannot be called reassuring.';
  } else if (dataIssues.length > 0) {
    // A watch or review label stands on the data that exists, but the gaps are still named (QA-03).
    reason += ` Not fully assessed this week: ${dataIssues.map((d) => `${d.name} (${d.issue})`).join('; ')}.`;
  }
  if (label === LABELS.none && !inconclusive) {
    // "No fund has trailed its peers" is only true for funds that had peers to compare with (QA-10).
    const unpeered = statuses.filter((s) => s.weeksConsidered === 0 && s.ytdSelection == null);
    if (unpeered.length > 0)
      reason += ` Peer comparison was not available for ${unpeered.map((s) => s.name).join(', ')}, so for ${unpeered.length === 1 ? 'that fund' : 'those funds'} only the benchmark was checked.`;
  }

  return {
    label,
    reason,
    watch: watch.map((s) => s.code),
    details: {
      inconclusive,
      dataIssues,
      rulesVersion: RULES_VERSION,
      rule,
      funds: statuses,
      weights,
      portfolioYtd,
      benchmarkMixYtd,
      portfolioGap,
      smallCapShare: round2(smallShare) ?? 0,
    },
  };
}
