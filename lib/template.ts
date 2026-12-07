// Deterministic fallback report. Used when Gemini is not configured, fails, or fails validation twice,
// so a Saturday report is always produced. It uses only numbers from the facts and passes the validator.

import { FOOTER } from './config';
import { relationOfFact } from './attribution';
import type { FundFact, HeadlineFact, ReportDraft, ReportFacts } from './types';

const pct = (x: number): string => `${Math.abs(x).toFixed(2)}%`;
const pts = (x: number | null | undefined): string => Math.abs(x ?? 0).toFixed(2);
const move = (x: number | null | undefined): string =>
  x == null ? 'not available yet' : x === 0 ? `flat at ${pct(x)}` : x > 0 ? `up ${pct(x)}` : `down ${pct(x)}`;

type Comparison = 'higher' | 'lower' | 'level';

function compare(F: number | null | undefined, X: number | null | undefined): Comparison | null {
  if (F == null || X == null) return null;
  if (F > X) return 'higher';
  if (F < X) return 'lower';
  return 'level';
}

function caveatText(f: FundFact): string {
  const c = f.caveats.filter(Boolean);
  return c.length > 0 ? ` (data note: ${c.join('; ')})` : '';
}

// Which of the week's headlines is relevant to a fund, by the kind of market it invests in. A match is
// quoted as what was in the news that week; it is never presented as the cause of the move.
const TOPICS: Readonly<Record<string, RegExp>> = {
  overseas: /\b(US|U\.S\.|Fed|Federal Reserve|Wall Street|Nasdaq|S&P|Dow|dollar|Treasury|global|tariffs?)\b/i,
  debt: /\b(RBI|repo|bonds?|yields?|interest rates?|rate cut|rate hike|inflation|liquidity|G-?secs?|MPC)\b/i,
  equity:
    /\b(Sensex|Nifty|stocks?|equit(y|ies)|share market|stock market|markets?|FIIs?|FPIs?|RBI|rupee|GDP|inflation)\b/i,
};
// Headlines that would read as advice or use banned words are never quoted.
const UNQUOTABLE =
  /\b(buy|sell|selling|redeem|switch|exit|recommend|should|alpha|beta|expense ratio|TER|CAGR|draw-?downs?|invest more)\b/i;

/** The most recent quotable headline relevant to this fund's kind of market, or null. */
export function relevantHeadline(f: FundFact, headlines: readonly HeadlineFact[] = []): HeadlineFact | null {
  const re =
    TOPICS[f.kind === 'overseas' ? 'overseas' : f.kind === 'debt' ? 'debt' : 'equity'] ?? TOPICS.equity;
  const ok = headlines.filter(
    (h) =>
      h.title.length > 10 &&
      h.title.length < 160 &&
      re?.test(h.title) &&
      !UNQUOTABLE.test(h.title) &&
      !/[“”"]/.test(h.title),
  );
  ok.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return ok[0] ?? null;
}

/** The three sentences for one fund, built only from numbers in the fact (and, in S3, one quoted headline). */
export function fundSentences(
  f: FundFact,
  headlines: readonly HeadlineFact[] = [],
): [string, string, string] {
  const r = f.returns;
  const name = f.shortName || f.name;
  const s1 = `${name} was ${move(r.wow)} this week, ${move(r.mom)} over the past month and ${move(r.ytd)} so far this year.`;

  const b = f.benchmark;
  const cat = f.category;
  const med = cat.median.wow;
  const limited = cat.limited === true;
  const bits: string[] = [];
  if (b.wow != null) bits.push(`its benchmark ${b.label} was ${move(b.wow)}`);
  if (!limited && med != null)
    bits.push(`similar funds were ${move(med)} (middle value of ${cat.peerCount})`);
  let s2: string;
  if (bits.length === 0)
    s2 = 'There was not enough benchmark or peer data this week to compare the fund fairly.';
  else {
    const vsB = compare(r.wow, b.wow);
    const vsC = limited ? null : compare(r.wow, med);
    const verdict = [
      vsB && `${vsB === 'level' ? 'level with' : vsB + ' than'} the benchmark`,
      vsC && `${vsC === 'level' ? 'level with' : vsC + ' than'} similar funds`,
    ]
      .filter(Boolean)
      .join(' and ');
    s2 = `Over the same week ${bits.join(' and ')}, so the fund's return was ${verdict || 'hard to compare'}${limited ? ', with limited peer data' : ''}.`;
  }

  const a = f.attribution;
  const relation = relationOfFact(f);
  let s3: string;
  if (relation === 'beat' || relation === 'lagged') {
    // A clear gap to both comparators is said plainly; it is never described as a broad market pattern.
    const better = relation === 'beat';
    const vsB = typeof a.vsBenchmark === 'number' && better === a.vsBenchmark > 0 ? a.vsBenchmark : null;
    const vsC = typeof a.selection === 'number' && better === a.selection > 0 ? a.selection : null;
    const way = better ? 'ahead of' : 'behind';
    const gaps = [
      vsB != null && `${pts(vsB)} points ${way} the benchmark`,
      vsC != null && `${pts(vsC)} points ${way} similar funds`,
    ].filter(Boolean);
    s3 = `The fund did ${better ? 'better' : 'worse'} than its benchmark and similar funds this week${gaps.length > 0 ? `, ${gaps.join(' and ')}` : ''}`;
  } else if (a.class === 'fund_specific')
    s3 = `This looks specific to the fund, since it was ${pts(a.selection)} points ${(a.selection ?? 0) > 0 ? 'ahead of' : 'behind'} similar funds this week`;
  else if (a.class === 'segment_wide')
    s3 = `This looks like a move across this part of the market rather than the fund alone, as similar funds were ${pts(a.segment)} points ${(a.segment ?? 0) > 0 ? 'ahead of' : 'behind'} the benchmark`;
  else if (a.class === 'broad_market')
    s3 = `This looks like a market-wide move, with the fund staying close to similar funds and the benchmark`;
  else s3 = "There is not enough peer data to tell what drove this week's move";
  const h = relevantHeadline(f, headlines);
  const news = h ? `; the week's news included “${h.title}” (${h.source})` : '';
  return [s1, s2, `${s3}${caveatText(f)}${news}.`];
}

export function buildTemplate(facts: ReportFacts): ReportDraft & { footer: string } {
  const funds = facts.funds.map((f) => ({
    schemeCode: f.schemeCode,
    sentences: fundSentences(f, facts.headlines ?? []),
  }));
  const a = facts.assessment;
  return {
    funds,
    assessment: { label: a.label, reason: a.reason },
    headline: `${a.label}: weekly summary for the week ending ${facts.weekEnding}.`,
    footer: FOOTER,
  };
}
