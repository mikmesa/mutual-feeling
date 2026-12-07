// Mandatory code check on every Gemini report (spec 3.7). The model only phrases; this decides if the
// phrasing may be shown. Rules:
//   - one entry per fund in the facts, each with exactly three sentences
//   - assessment label is one of the three allowed strings and equals the rule-based label
//   - every number in the text (after stripping %, commas and "pp") matches a number in the input within 0.01
//   - no jargon (alpha, beta, expense ratio, TER, CAGR, drawdown) and no buy / sell / redeem

import { LABELS } from './config';
import { relationOfFact } from './attribution';
import { arr } from './guards';
import type {
  AssessmentLabel,
  AttributionClass,
  FundFact,
  Relation,
  ReportDraft,
  ReportFacts,
  ValidationResult,
} from './types';

export const ALLOWED_LABELS: readonly AssessmentLabel[] = Object.values(LABELS);

/** True for the three labels the rules can produce. */
export function isAssessmentLabel(x: unknown): x is AssessmentLabel {
  return ALLOWED_LABELS.some((l) => l === x);
}

const FORBIDDEN: readonly { re: RegExp; word: string }[] = [
  { re: /\balpha\b/i, word: 'alpha' },
  { re: /\bbeta\b/i, word: 'beta' },
  { re: /\bexpense ratios?\b/i, word: 'expense ratio' },
  { re: /\bTER\b/, word: 'TER' },
  { re: /\bCAGR\b/i, word: 'CAGR' },
  { re: /\bdraw-?downs?\b/i, word: 'drawdown' },
  // "sell-off" in a cited headline is a market description, not advice, so it is allowed.
  { re: /\b(buy|buys|buying|bought)\b/i, word: 'buy' },
  { re: /\b(sell|sells|selling|sold)\b(?!-)/i, word: 'sell' },
  { re: /\b(redeem|redeems|redeeming|redemption)\b/i, word: 'redeem' },
];
const TOL = 0.01 + 1e-9;

// QA-12: advice beyond buy/sell/redeem, and causal claims the facts cannot support. Checked on the text
// with cited headline titles removed, because a headline is quoted source material, not our claim.
const ADVICE: readonly { re: RegExp; word: string }[] = [
  { re: /\b(switch|switching|switched)\b/i, word: 'switch' },
  // "exit load" is a fee, not an instruction.
  { re: /\b(exit|exiting)\b(?!\s+loads?\b)/i, word: 'exit' },
  {
    re: /\b(stop|pause|increase|reduce|start)\s+(the\s+|your\s+|her\s+|this\s+)?SIPs?\b/i,
    word: 'SIP instruction',
  },
  { re: /\b(invest more|top up|add more|move (your|the|her) money)\b/i, word: 'allocation instruction' },
  {
    re: /\b(recommend|recommends|recommended|recommendation|we suggest|you should|she should)\b/i,
    word: 'recommendation',
  },
];
const CAUSAL: readonly { re: RegExp; word: string }[] = [
  // A data caveat ("due to limited peer data", "because of a market holiday") explains the report, not
  // the market, so it is allowed. Every other causal phrase is a claim the data cannot support.
  {
    re: /\b(because of|due to|owing to)\b(?!(?:\s+[\w-]+){0,4}?\s+(?:data|peers?|NAVs?|publication|holidays?)\b)/i,
    word: 'causal claim',
  },
  {
    re: /\b(caused by|driven by|on the back of|as a result of|thanks to|triggered by|blamed on)\b/i,
    word: 'causal claim',
  },
  { re: /\bfund manager'?s?\b|\bmanager'?s (decision|call|picks?|choices?)\b/i, word: 'fund-manager claim' },
];
const UP_WORD = /\b(up|rose|gained|grew|increased|climbed|higher by)\s*$/i;
const DOWN_WORD = /\b(down|fell|dropped|declined|lost|slipped|lower by)\s*$/i;

/** Every number appearing anywhere in the input facts (values and digits inside strings), as absolute values. */
export function collectNumbers(obj: unknown, out: Set<number> = new Set<number>()): Set<number> {
  if (obj == null) return out;
  if (typeof obj === 'number') {
    if (Number.isFinite(obj)) out.add(Math.abs(obj));
  } else if (typeof obj === 'string') {
    for (const n of extractNumbers(obj)) out.add(n);
  } else if (Array.isArray(obj)) {
    for (const x of arr(obj)) collectNumbers(x, out);
  } else if (typeof obj === 'object') {
    for (const x of Object.values(obj)) collectNumbers(x, out);
  }
  return out;
}

/** Numbers in prose: "1,234.50%" -> 1234.5, "-0.42 pp" -> 0.42. Signs are carried by words, so compare magnitudes. */
export function extractNumbers(text: string): number[] {
  const out: number[] = [];
  const re = /\d[\d,]*(?:\.\d+)?/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const n = Number(m[0].replace(/,/g, ''));
    if (Number.isFinite(n)) out.push(Math.abs(n));
  }
  return out;
}

function numbersOk(text: string, allowed: ReadonlySet<number>): number[] {
  const bad: number[] = [];
  for (const n of extractNumbers(text)) {
    let ok = false;
    for (const a of allowed)
      if (Math.abs(a - n) <= TOL) {
        ok = true;
        break;
      }
    if (!ok) bad.push(n);
  }
  return bad;
}

/** Numbers for one fund: its own fact, plus market and headline facts it may cite (QA-11). */
function fundNumbers(fact: FundFact, facts: ReportFacts): Set<number> {
  const out = collectNumbers(fact);
  collectNumbers(facts.market ?? [], out);
  collectNumbers(facts.headlines ?? [], out);
  collectNumbers(facts.weekEnding, out);
  return out;
}

/** Signed values a fund's sentences may describe as up or down. */
function signedValues(fact: FundFact): number[] {
  const r = fact.returns;
  const b = fact.benchmark;
  const m = fact.category.median;
  return [r.wow, r.mom, r.ytd, b.wow, b.mom, b.ytd, m.wow, m.mom, m.ytd].filter(
    (x): x is number => typeof x === 'number' && Number.isFinite(x),
  );
}

/**
 * "up 1.25%" next to a value that is -1.25 in the facts is a wrong direction (QA-11). Only checked when
 * every fact value with that magnitude has the same sign, so a coincidental match cannot cause a false alarm.
 */
export function directionClash(text: string, values: readonly number[]): string | null {
  const re = /\d[\d,]*(?:\.\d+)?/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const n = Number(m[0].replace(/,/g, ''));
    if (!(n >= 0.005)) continue;
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    const said = UP_WORD.test(before) ? 1 : DOWN_WORD.test(before) ? -1 : 0;
    if (said === 0) continue;
    const signs = new Set(values.filter((v) => Math.abs(Math.abs(v) - n) <= TOL).map((v) => Math.sign(v)));
    if (signs.size === 1 && [...signs][0] === -said)
      return `says ${said > 0 ? 'up' : 'down'} ${m[0]} but the computed value is ${said > 0 ? 'negative' : 'positive'}.`;
  }
  return null;
}

function stripHeadlines(text: string, facts: ReportFacts): string {
  let t = text;
  for (const h of facts.headlines ?? []) if (h.title && h.title.length > 3) t = t.split(h.title).join(' ');
  return t;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Hide names and headline titles (which may contain "U. S." or full stops) before counting sentences. */
function maskNames(text: string, names: readonly string[]): string {
  let t = text;
  for (const n of names) if (n.length > 3) t = t.replace(new RegExp(escapeRe(n), 'gi'), 'NAME');
  return t
    .replace(/\b(?:[A-Z]\.\s?){2,}/g, 'ABBR ')
    .replace(/\b(?:Rs|No|vs|approx|Ltd|Inc|Co|Dr|Mr|Mrs|Ms|St)\./g, 'X');
}

export function isOneSentence(s: string | null | undefined, names: readonly string[]): boolean {
  const t = maskNames((s || '').trim(), names);
  if (!t) return false;
  if (!/[.!?]["')\]]?$/.test(t)) return false;
  // A sentence break inside: terminator, space, then an upper-case letter, digit or quote.
  return !/[.!?]["')\]]?\s+["'(]?[A-Z0-9]/.test(t.slice(0, -1));
}

function nameList(facts: ReportFacts): string[] {
  const names: (string | null | undefined)[] = [];
  for (const f of facts.funds) {
    names.push(f.name, f.shortName, f.benchmark.label);
  }
  for (const h of facts.headlines ?? []) names.push(h.title, h.source);
  for (const m of facts.market ?? []) names.push(m.label);
  return names.filter((n): n is string => Boolean(n)).sort((a, b) => b.length - a.length);
}

const FUND_CLAIM = /specific to (the|this) fund|fund-specific|stock (selection|choices?|picks?|picking)/i;
const MARKET_CLAIM = /market-wide|whole market|broad market move/i;

/** S3 must say what the attribution class says, nothing stronger. Returns a message or null. */
function classClash(cls: AttributionClass | null | undefined, s3: string | undefined): string | null {
  const t = s3 || '';
  if (cls === undefined) return null;
  if ((cls === 'broad_market' || cls === 'segment_wide') && FUND_CLAIM.test(t))
    return `credits the fund itself, but the class is ${cls}.`;
  if (cls === 'fund_specific' && MARKET_CLAIM.test(t) && !FUND_CLAIM.test(t))
    return 'calls it market-wide, but the class is fund_specific.';
  if (cls === null && (FUND_CLAIM.test(t) || MARKET_CLAIM.test(t)))
    return 'attributes the move, but peer data is too limited to attribute.';
  return null;
}

const NEUTRAL_CLAIM =
  /\bin line\b|\blevel with\b|moved with|stay(?:ed|ing) close|market-wide|whole market|broad market|rather than the fund alone/i;
const BEAT_WORD = /\b(better|ahead|beat|beating|outperform\w*|higher|stronger|above)\b/i;
const LAG_WORD = /\b(worse|behind|lagged|trailed|trailing|underperform\w*|lower|weaker|below|fell short)\b/i;
const CLEAR_CLAIM = /\b(better|worse) than (both )?(its|the) benchmark and (similar funds|peers)/i;

/** S2 and S3 must agree with the computed beat / lagged / in_line relation. Returns a message or null. */
export function relationClash(
  relation: Relation | null | undefined,
  s2: string | null | undefined,
  s3: string | null | undefined,
): string | null {
  if (relation == null) return null;
  const t3 = s3 || '';
  if (relation === 'beat' || relation === 'lagged') {
    if (NEUTRAL_CLAIM.test(`${s2 || ''} ${t3}`))
      return `calls the week in line or a market-wide move, but the fund clearly ${relation === 'beat' ? 'beat' : 'lagged'} both its benchmark and similar funds.`;
    if (!(relation === 'beat' ? BEAT_WORD : LAG_WORD).test(t3))
      return `must say the fund did ${relation === 'beat' ? 'better' : 'worse'} than its benchmark and similar funds.`;
    return null;
  }
  if (CLEAR_CLAIM.test(t3)) return 'claims a clear gap to both comparators, but the relation is in_line.';
  return null;
}

/** Sentences must use the short name when the data has one that differs from the plain full name. */
function fullNameUsed(fact: FundFact, sentences: readonly string[]): boolean {
  const full = (fact.name || '')
    .replace(/\s*-\s*(direct|regular)\s+plan.*$/i, '')
    .replace(/\s*-\s*growth.*$/i, '')
    .trim();
  const short = (fact.shortName || '').trim();
  if (!short || !full || short.toLowerCase() === full.toLowerCase()) return false;
  if (short.toLowerCase().includes(full.toLowerCase())) return false;
  const re = new RegExp(escapeRe(full), 'i');
  return sentences.some((x) => re.test(x));
}

/**
 * report: { funds: [{ schemeCode, sentences }], assessment: { label, reason }, headline }
 * facts:  the exact object given to Gemini. Returns { ok, violations: [string] }.
 */
export function validateReport(report: ReportDraft | null | undefined, facts: ReportFacts): ValidationResult {
  const v: string[] = [];
  const allowed = collectNumbers(facts);
  const names = nameList(facts);
  if (!report) return { ok: false, violations: ['Report is not an object.'] };
  const want = facts.funds.map((f) => f.schemeCode);
  const got = report.funds;
  const byCode = new Map(got.map((f) => [f.schemeCode, f]));
  if (got.length !== want.length) v.push(`Expected ${want.length} fund entries, got ${got.length}.`);
  const texts: { where: string; text: string; allowed?: Set<number> }[] = [];
  for (const code of want) {
    const f = byCode.get(code);
    if (!f) {
      v.push(`Missing fund ${code}.`);
      continue;
    }
    if (f.sentences.length !== 3) {
      v.push(`Fund ${code}: expected exactly 3 sentences, got ${f.sentences.length}.`);
      continue;
    }
    const fact = facts.funds.find((x) => x.schemeCode === code);
    const own = fact ? fundNumbers(fact, facts) : allowed;
    f.sentences.forEach((s, i) => {
      if (!isOneSentence(s, names)) v.push(`Fund ${code} sentence ${i + 1} is not exactly one sentence.`);
      texts.push({ where: `Fund ${code} sentence ${i + 1}`, text: s || '', allowed: own });
      const dir = fact ? directionClash(stripHeadlines(s || '', facts), signedValues(fact)) : null;
      if (dir) v.push(`Fund ${code} sentence ${i + 1} ${dir}`);
    });
    const cls = fact ? fact.attribution.class : undefined;
    const clash = classClash(cls, f.sentences[2]);
    if (clash) v.push(`Fund ${code} sentence 3 ${clash}`);
    const rel = fact ? relationOfFact(fact) : null;
    const rClash = relationClash(rel, f.sentences[1], f.sentences[2]);
    if (rClash) v.push(`Fund ${code} sentence 3 ${rClash}`);
    if (fact && fullNameUsed(fact, f.sentences))
      v.push(`Fund ${code}: use the short name "${fact.shortName}", not the full fund name.`);
  }
  const a = report.assessment;
  if (!isAssessmentLabel(a.label))
    v.push(`Assessment label "${String(a.label)}" is not one of the three allowed labels.`);
  else if (a.label !== facts.assessment.label)
    v.push(`Assessment label must be "${facts.assessment.label}" (decided by rules), got "${a.label}".`);
  if (!a.reason.trim()) v.push('Assessment reason is empty.');
  texts.push({ where: 'Assessment reason', text: a.reason || '' });
  if (!report.headline.trim()) v.push('Headline is empty.');
  texts.push({ where: 'Headline', text: report.headline || '' });

  for (const { where, text, allowed: scope } of texts) {
    // Names and headline titles may legitimately contain digits ("Nifty 50"); they are in the input anyway.
    // A fund sentence may only use that fund's numbers (plus market and headline facts), so another
    // fund's return cannot be passed off as this one's.
    const bad = numbersOk(text, scope ?? allowed);
    if (bad.length > 0)
      v.push(
        `${where}: number(s) ${bad.join(', ')} not found in ${scope ? "this fund's facts" : 'the input'}.`,
      );
    // QA-14: jargon and advice words inside a fund, index or headline name ("Nifty Alpha 50") are not
    // the model's own words, so names are masked first; otherwise such a fund would fail every report.
    const masked = maskNames(text, names);
    for (const f of FORBIDDEN) if (f.re.test(masked)) v.push(`${where}: forbidden word "${f.word}".`);
    const own = stripHeadlines(masked, facts);
    for (const f of [...ADVICE, ...CAUSAL]) if (f.re.test(own)) v.push(`${where}: not allowed: ${f.word}.`);
  }
  return { ok: v.length === 0, violations: v };
}
