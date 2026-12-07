// Three-way attribution (spec 3.5). For one window with fund F, benchmark B and category median C:
//   market = B, segment = C - B, selection = F - C.
// Classes, checked in this order with tol from config:
//   fund_specific  |selection| > tol                      (outperformed or lagged peers)
//   segment_wide   |selection| <= tol and |segment| > tol (this part of the market beat or lagged the index)
//   broad_market   otherwise: the fund moved with its peers and the peers moved with the index, so the
//                  market move is the larger part of the story.
// When C is missing (limited peer data) nothing is attributed: class is null and only F - B is reported.

import { THRESHOLDS } from './config';
import type { WINDOWS } from './returns';
import { round2 } from './returns';
import type {
  Attribution,
  FundFact,
  FundKind,
  Relation,
  WindowAttribution,
  WindowFacts,
  WindowValues,
} from './types';

type Num = number | null | undefined;

export interface Triple {
  F: Num;
  B: Num;
  C: Num;
  kind?: FundKind;
}

const has = (x: Num): x is number => x != null && Number.isFinite(x);

export function tolFor(kind: FundKind): number {
  return THRESHOLDS.tol[kind];
}

/**
 * How the fund's week compares with BOTH its benchmark and its category median, computed by code so the
 * wording never has to guess. Uses the attribution noise band (tolFor) for the fund's kind:
 *   beat    ahead of both by more than the band, or up while both comparators were down
 *   lagged  behind both by more than the band, or down while both comparators were up
 *   in_line anything else
 * null when the benchmark or the category median is missing (limited peer data).
 */
export function relationOf({ F, B, C, kind = 'equity' }: Triple): Relation | null {
  if (!has(F) || !has(B) || !has(C)) return null;
  const tol = tolFor(kind);
  const gaps = [round2(F - B) ?? 0, round2(F - C) ?? 0];
  const lo = Math.min(...gaps);
  const hi = Math.max(...gaps);
  if (lo > tol || (F > 0 && B < 0 && C < 0 && lo > 0)) return 'beat';
  if (hi < -tol || (F < 0 && B > 0 && C > 0 && hi < 0)) return 'lagged';
  return 'in_line';
}

/** The fact fields relationOfFact reads; facts written before the relation field existed lack it. */
export type RelationFact = Pick<FundFact, 'returns' | 'benchmark' | 'category' | 'kind' | 'attribution'>;

/** Relation for a report fact (the object given to Gemini); works on facts that predate the field. */
export function relationOfFact(f: RelationFact | null | undefined): Relation | null {
  if (!f) return null;
  const a = f.attribution;
  if (a.relation !== undefined) return a.relation;
  if (f.category.limited) return null;
  return relationOf({
    F: f.returns.wow,
    B: f.benchmark.wow,
    C: f.category.median.wow,
    kind: f.kind ?? 'equity',
  });
}

export function attribute({ F, B, C, kind = 'equity' }: Triple): Attribution {
  const tol = tolFor(kind);
  const out: Attribution = {
    market: has(B) ? round2(B) : null,
    segment: has(B) && has(C) ? round2(C - B) : null,
    selection: has(F) && has(C) ? round2(F - C) : null,
    vsBenchmark: has(F) && has(B) ? round2(F - B) : null,
    relation: relationOf({ F, B, C, kind }),
    class: null,
    direction: null,
    tol,
  };
  if (out.selection == null) return out;
  if (Math.abs(out.selection) > tol) {
    out.class = 'fund_specific';
    out.direction = out.selection > 0 ? 'outperformed_peers' : 'lagged_peers';
  } else if (out.segment != null && Math.abs(out.segment) > tol) {
    out.class = 'segment_wide';
    out.direction = out.segment > 0 ? 'segment_beat_index' : 'segment_lagged_index';
  } else if (out.market != null) {
    out.class = 'broad_market';
    out.direction = out.market >= 0 ? 'market_up' : 'market_down';
  } else {
    // No benchmark: the fund moved with its peers, which is all we can say.
    out.class = 'broad_market';
    out.direction = 'with_peers';
  }
  return out;
}

/**
 * Attribution for every window. fund/bm are returnsFor() outputs; cat is { wow, mom, ytd } medians or null
 * when peer data is limited. Returns { wow: {F,B,C,...attribute}, mom: ..., ytd: ... }.
 */
export function windowFacts({
  fund,
  bm,
  cat,
  kind,
}: {
  fund: Partial<WindowValues> | null;
  bm: Partial<WindowValues> | null;
  cat: Partial<WindowValues> | null;
  kind: FundKind;
}): WindowFacts {
  const one = (w: (typeof WINDOWS)[number]): WindowAttribution => {
    const F = fund?.[w] ?? null;
    const B = bm?.[w] ?? null;
    const C = cat?.[w] ?? null;
    return { F, B, C, ...attribute({ F, B, C, kind }) };
  };
  return { wow: one('wow'), mom: one('mom'), ytd: one('ytd') };
}
