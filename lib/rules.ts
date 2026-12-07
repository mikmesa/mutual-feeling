// Meera's own rules evaluated against weekly snapshots (newest first). Plain facts: which weeks, which
// numbers. A rule that has too little data to judge says so and does not fire.

import { round2 } from './returns';
import type { RuleKind, RuleLike, RuleResult } from './types';

export const DEFAULTS: Readonly<Record<RuleKind, Readonly<Record<string, number>>>> = {
  behind_peers_weeks: { weeks: 4, threshold: 3 },
  ytd_gap_below: { points: -3 },
  fund_specific_weeks: { weeks: 4, threshold: 2 },
};

/** The snapshot fields rule evaluation reads. */
export interface RuleSnapshot {
  scheme_code?: number | string | null;
  week_ending?: string;
  // Rows from the app's sample store may carry numbers as strings, so every figure goes through Number().
  selection?: number | string | null;
  wow?: number | string | null;
  cat_wow?: number | string | null;
  ytd?: number | string | null;
  cat_ytd?: number | string | null;
  attribution?: string | null;
}

const isRuleKind = (k: string): k is RuleKind => Object.prototype.hasOwnProperty.call(DEFAULTS, k);
const posInt = (v: unknown): v is number => Number.isInteger(v) && typeof v === 'number' && v > 0;
const fmt = (x: number): string => (x > 0 ? `+${x.toFixed(2)}` : x.toFixed(2));
const show = (v: unknown): string => String(v);

/** Gap to the category median for one snapshot, in points; null when either side is missing. */
export function selectionOf(s: RuleSnapshot): number | null {
  if (s.selection != null && Number.isFinite(Number(s.selection))) return round2(Number(s.selection));
  if (s.wow != null && s.cat_wow != null) return round2(Number(s.wow) - Number(s.cat_wow));
  return null;
}

function evalRule(rule: RuleLike, snaps: readonly RuleSnapshot[]): { fired: boolean; reason: string } {
  const params: Readonly<Record<string, unknown>> = {
    ...(isRuleKind(rule.kind) ? DEFAULTS[rule.kind] : {}),
    ...(rule.params ?? {}),
  };
  const own =
    rule.scheme_code == null
      ? snaps
      : snaps.filter((s) => s.scheme_code == null || Number(s.scheme_code) === Number(rule.scheme_code));
  const label = rule.label || rule.kind;
  if (rule.active === false) return { fired: false, reason: `${label}: rule is switched off.` };

  if (rule.kind === 'behind_peers_weeks' || rule.kind === 'fund_specific_weeks') {
    const { weeks, threshold } = params;
    if (!posInt(weeks) || !posInt(threshold) || threshold > weeks)
      return {
        fired: false,
        reason: `${label}: settings are not valid (weeks ${show(weeks)}, threshold ${show(threshold)}).`,
      };
    const recent = own.slice(0, weeks);
    const behind = rule.kind === 'behind_peers_weeks';
    const judged = recent
      .map((s) => {
        const sel = selectionOf(s);
        const hit = behind
          ? sel == null
            ? null
            : sel < 0
          : s.attribution == null
            ? null
            : s.attribution === 'fund_specific';
        return { week: s.week_ending ?? 'undefined', hit, sel, attribution: s.attribution ?? null };
      })
      .filter((w) => w.hit !== null);
    const count = judged.filter((w) => w.hit === true).length;
    const list = judged
      .map((w) => `${w.week} ${behind ? fmt(w.sel ?? 0) : String(w.attribution).replace('_', ' ')}`)
      .join('; ');
    const what = behind ? 'behind the category median' : 'moved on its own (fund specific)';
    if (judged.length === 0) return { fired: false, reason: `${label}: no weekly snapshots with data yet.` };
    const short = judged.length < weeks ? ` Only ${judged.length} of ${weeks} weeks have data.` : '';
    return {
      fired: count >= threshold,
      reason: `${label}: ${what} in ${count} of the last ${judged.length} weeks (rule fires at ${threshold} of ${weeks}). Weeks: ${list}.${short}`,
    };
  }

  if (rule.kind === 'ytd_gap_below') {
    const { points } = params;
    if (typeof points !== 'number' || !Number.isFinite(points))
      return { fired: false, reason: `${label}: settings are not valid (points ${show(points)}).` };
    const s = own.find((x) => x.ytd != null && x.cat_ytd != null);
    if (!s)
      return {
        fired: false,
        reason: `${label}: no year to date figures for both the fund and its category yet.`,
      };
    const ytd = Number(s.ytd);
    const catYtd = Number(s.cat_ytd);
    const gap = round2(ytd - catYtd) ?? 0;
    return {
      fired: gap <= points,
      reason: `${label}: year to date ${ytd.toFixed(2)}% against category median ${catYtd.toFixed(2)}%, a gap of ${fmt(gap)} points on ${s.week_ending ?? 'undefined'} (rule fires at ${fmt(points)} or lower).`,
    };
  }

  return { fired: false, reason: `${label}: unknown rule kind ${rule.kind}.` };
}

/** evaluateRules(rules, snapshotsNewestFirst) -> [{ rule, fired, reason }] in the order given. */
export function evaluateRules<R extends RuleLike>(
  rules: readonly R[] | null | undefined,
  snapshotsNewestFirst: readonly (RuleSnapshot | null | undefined)[] | null | undefined,
): RuleResult<R>[] {
  const snaps = (snapshotsNewestFirst ?? []).filter((s): s is RuleSnapshot => s != null);
  return (rules ?? []).map((rule) => ({ rule, ...evalRule(rule, snaps) }));
}

/** Namespace default export for the JavaScript app, which imports this module as a default. */
const rulesModule = { evaluateRules, selectionOf, DEFAULTS };
export default rulesModule;
