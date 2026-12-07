// One object for the fund decision page: facts, which of Meera's own rules fired, her signals first,
// her last decision with what happened since, dated exposure and the fixed blind-spot list.
// Information, not advice: nothing here says to buy or sell.

import { evaluateRules, selectionOf } from './rules';
import type { RuleSnapshot } from './rules';
import { staleness } from './exposure';
import { blindSpots } from './blindspots';
import type { BlindSpot } from './blindspots';
import { navOnOrBefore, daysBetween } from './dates';
import { firstNonZero } from './guards';
import type { ExposureLike, NavPoint, RuleLike, RuleResult, Staleness, StalenessLevel } from './types';

const round2 = (x: number | null | undefined): number | null =>
  x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100;
const day = (v: string | null | undefined): string | null => (v ? v.slice(0, 10) : null);

/** The snapshot fields the decision page reads. */
export interface DecisionSnapshot extends RuleSnapshot {
  as_of?: string | null;
  nav?: number | string | null;
  peer_count?: number | null;
  notes?: { benchmarkLabel?: string | null } | null;
}

export interface NavRowLike {
  scheme_code?: number | string;
  nav_date?: string;
  d?: string;
  nav?: number | string | null;
}

export interface SignalLike {
  id?: number;
  scheme_code?: number | string | null;
  sector?: string | null;
  author?: string;
  confirmed?: boolean;
  signal_date?: string;
}

export interface DecisionLike {
  id?: number;
  scheme_code?: number | string;
  created_at?: string;
  check_back_date?: string | null;
}

/** Ascending { d, nav } from daily NAV rows and weekly snapshots (as_of or week_ending), deduplicated. */
function buildSeries(
  snapshots: readonly DecisionSnapshot[] | null | undefined,
  navs: readonly NavRowLike[] | null | undefined,
): NavPoint[] {
  const m = new Map<string, number>();
  for (const s of snapshots ?? []) {
    const d = day(s.as_of || s.week_ending);
    if (d && s.nav != null && Number.isFinite(Number(s.nav))) m.set(d, Number(s.nav));
  }
  for (const n of navs ?? []) {
    const d = day(n.nav_date || n.d);
    if (d && n.nav != null && Number.isFinite(Number(n.nav))) m.set(d, Number(n.nav));
  }
  return [...m].map(([d, nav]) => ({ d, nav })).sort((a, b) => (a.d < b.d ? -1 : 1));
}

function signalLabel(s: SignalLike): string {
  if (s.author === 'ai') return s.confirmed ? 'AI-read, confirmed by Meera' : 'AI-read, not confirmed';
  return 'Meera';
}

export interface LastDecision {
  decision_date: string | null;
  return_since: number | null;
  since: {
    base_date: string;
    base_nav: number;
    latest_date: string;
    latest_nav: number;
    days: number;
  } | null;
  check_back_due: boolean;
}

export type DatedExposure = ExposureLike & {
  age_days: number | null;
  level: StalenessLevel;
};

export interface FundDecisionView<R extends RuleLike, S extends SignalLike, D extends DecisionLike> {
  scheme_code: number;
  name: string;
  as_of: string | null;
  label_context: {
    week_ending: string | undefined;
    wow: number | string | null;
    cat_wow: number | string | null;
    ytd: number | string | null;
    cat_ytd: number | string | null;
    selection: number | null;
    attribution: string | null;
    peer_count: number | null;
    benchmark_label: string | null;
  } | null;
  rules_fired: RuleResult<R>[];
  rules: RuleResult<R>[];
  signals: (S & { label: string })[];
  last_decision: (D & LastDecision) | null;
  decisions: D[];
  exposure: {
    loaded: boolean;
    as_of: string | null;
    age_days: number | null;
    level: StalenessLevel | null;
    sectors: DatedExposure[];
    holdings: DatedExposure[];
    source_urls: string[];
  };
  blind_spots: BlindSpot[];
  note: string;
}

export function fundDecisionView<
  R extends RuleLike = RuleLike,
  S extends SignalLike = SignalLike,
  D extends DecisionLike = DecisionLike,
>({
  fund,
  snapshots = [],
  rules = [],
  signals = [],
  decisions = [],
  exposure = [],
  navs = [],
  today = new Date().toISOString().slice(0, 10),
}: {
  fund?: { scheme_code?: number | string; code?: number | string; name?: string; shortName?: string } | null;
  snapshots?: readonly (DecisionSnapshot | null | undefined)[] | null;
  rules?: readonly R[] | null;
  signals?: readonly S[] | null;
  decisions?: readonly D[] | null;
  exposure?: readonly ExposureLike[] | null;
  navs?: readonly NavRowLike[] | null;
  today?: string;
} = {}): FundDecisionView<R, S, D> {
  const code = Number(fund?.scheme_code ?? fund?.code);
  const snaps = (snapshots ?? []).filter(
    (s): s is DecisionSnapshot => s != null && (s.scheme_code == null || Number(s.scheme_code) === code),
  );
  const latest = snaps[0] ?? null;

  const ownRules = (rules ?? []).filter((r) => r.scheme_code == null || Number(r.scheme_code) === code);
  const evaluated = evaluateRules(ownRules, snaps);

  // Exposure: this fund's latest disclosure only, every figure with its age.
  const mine = (exposure ?? []).filter((r) => Number(r.scheme_code) === code);
  const asOf = mine.reduce((m, r) => (r.as_of > m ? r.as_of : m), '') || null;
  const stale: Staleness = staleness(asOf, today);
  const latestMine = mine.filter((r) => r.as_of === asOf);
  const withAge = (r: ExposureLike): DatedExposure => ({
    ...r,
    age_days: stale.age_days,
    level: stale.level,
  });
  const sectors = latestMine
    .filter((r) => r.kind === 'sector')
    .sort((a, b) => b.weight - a.weight)
    .map(withAge);
  const holdings = latestMine
    .filter((r) => r.kind === 'holding')
    .sort((a, b) => b.weight - a.weight)
    .map(withAge);
  const sectorNames = new Set(
    [
      ...sectors.map((r) => r.name),
      ...holdings.map((r) => r.sector).filter((s): s is string => Boolean(s)),
    ].map((n) => n.toLowerCase()),
  );

  // Signals about this fund or about a sector it holds; Meera's own first, then newest.
  const rank = (s: SignalLike): number => (s.author === 'ai' ? (s.confirmed ? 1 : 2) : 0);
  const byDate = (a: SignalLike, b: SignalLike): number => {
    const x = a.signal_date ?? '';
    const y = b.signal_date ?? '';
    return x < y ? 1 : x > y ? -1 : 0;
  };
  const relevant = (signals ?? [])
    .filter(
      (s) =>
        (s.scheme_code != null && Number(s.scheme_code) === code) ||
        (s.scheme_code == null && Boolean(s.sector) && sectorNames.has(String(s.sector).toLowerCase())),
    )
    .map((s) => ({ ...s, label: signalLabel(s) }))
    .sort((a, b) => firstNonZero(rank(a) - rank(b), byDate(a, b)));

  // Decisions: newest first; the last one gets the move in NAV since that day.
  const mineDecisions = (decisions ?? [])
    .filter((d) => Number(d.scheme_code) === code)
    .sort((a, b) => {
      const x = day(a.created_at) ?? '';
      const y = day(b.created_at) ?? '';
      return x < y ? 1 : x > y ? -1 : (b.id ?? 0) - (a.id ?? 0);
    });
  const series = buildSeries(snaps, navs);
  const last = series[series.length - 1] ?? null;
  let lastDecision: (D & LastDecision) | null = null;
  const d = mineDecisions[0];
  if (d) {
    const when = day(d.created_at);
    const base = when ? navOnOrBefore(series, when) : null;
    const ok = base && last && last.d >= base.d ? { base, last } : null;
    lastDecision = {
      ...d,
      decision_date: when,
      return_since: ok ? round2((ok.last.nav / ok.base.nav - 1) * 100) : null,
      since: ok
        ? {
            base_date: ok.base.d,
            base_nav: ok.base.nav,
            latest_date: ok.last.d,
            latest_nav: ok.last.nav,
            days: daysBetween(ok.base.d, ok.last.d),
          }
        : null,
      check_back_due: Boolean(d.check_back_date && d.check_back_date <= today),
    };
  }

  return {
    scheme_code: code,
    name: fund?.name || String(code),
    as_of: latest ? latest.as_of || latest.week_ending || null : null,
    label_context: latest
      ? {
          week_ending: latest.week_ending,
          wow: latest.wow ?? null,
          cat_wow: latest.cat_wow ?? null,
          ytd: latest.ytd ?? null,
          cat_ytd: latest.cat_ytd ?? null,
          selection: selectionOf(latest),
          attribution: latest.attribution ?? null,
          peer_count: latest.peer_count ?? null,
          benchmark_label: latest.notes?.benchmarkLabel || null,
        }
      : null,
    rules_fired: evaluated.filter((e) => e.fired),
    rules: evaluated,
    signals: relevant,
    last_decision: lastDecision,
    decisions: mineDecisions,
    exposure: {
      loaded: latestMine.length > 0,
      as_of: asOf,
      age_days: stale.age_days,
      level: asOf ? stale.level : null,
      sectors,
      holdings,
      source_urls: [...new Set(latestMine.map((r) => r.source_url).filter((u): u is string => Boolean(u)))],
    },
    blind_spots: blindSpots(fund, { asOf }),
    note: 'Information from your own data and rules, not personal advice.',
  };
}

/** Namespace default export for the JavaScript app, which imports this module as a default. */
const decisionSupportModule = { fundDecisionView };
export default decisionSupportModule;
