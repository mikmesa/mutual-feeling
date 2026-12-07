import test from 'node:test';
import assert from 'node:assert/strict';
import { relationOf, attribute } from '../../lib/attribution';
import { buildTemplate, fundSentences } from '../../lib/template';
import { validateReport, relationClash } from '../../lib/reportValidator';
import { SYSTEM_PROMPT } from '../../lib/gemini';
import { compactName, MAX_HEADING } from '../../lib/names';
import { formatReportText } from '../../lib/telegram';
import { LABELS, FOOTER } from '../../lib/config';
import type { FundFact, ReportDraft, ReportFacts, ReportRow } from '../../lib/types';
import { must } from '../helpers';

// The real 9 Oct 2026 week for HDFC Mid Cap: fund up 0.17 while the benchmark and category were down.
function hdfcFact(over: Partial<FundFact> = {}): FundFact {
  const a = attribute({ F: 0.17, B: -0.18, C: -0.21, kind: 'equity' });
  return {
    schemeCode: '118989',
    name: 'HDFC Mid Cap Fund - Direct Plan - Growth Option',
    shortName: 'HDFC Mid Cap Fund',
    kind: 'equity',
    returns: { wow: 0.17, mom: -5.36, ytd: -2.19 },
    benchmark: { label: 'Nifty Midcap 150', kind: 'index_fund_nav', wow: -0.18, mom: -6.03, ytd: -2.64 },
    category: { median: { wow: -0.21, mom: -5.61, ytd: 1.48 }, peerCount: 32, limited: false },
    attribution: {
      class: a.class,
      market: a.market,
      segment: a.segment,
      selection: a.selection,
      vsBenchmark: a.vsBenchmark,
      relation: a.relation,
    },
    caveats: [],
    ...over,
  };
}
const factsFor = (funds: FundFact[]): ReportFacts => ({
  weekEnding: '2026-10-09',
  funds,
  market: [],
  headlines: [],
  assessment: { label: LABELS.none, reason: 'Nothing stands out this week.' },
});

test('relationOf: clear beat, clear lag, in line, and missing comparators', () => {
  assert.equal(relationOf({ F: 3, B: 1, C: 1.2 }), 'beat');
  assert.equal(relationOf({ F: -2, B: -0.5, C: -0.6 }), 'lagged');
  assert.equal(relationOf({ F: 1.9, B: 2.33, C: 1.52 }), 'in_line');
  assert.equal(relationOf({ F: 1.75, B: 1, C: 1 }), 'in_line'); // exactly the band: not clear
  assert.equal(relationOf({ F: 2, B: 1, C: null }), null);
  // Up while both comparators were down, and the mirror.
  assert.equal(relationOf({ F: 0.17, B: -0.18, C: -0.21 }), 'beat');
  assert.equal(relationOf({ F: -0.17, B: 0.18, C: 0.21 }), 'lagged');
  // Same direction inside the band stays in line.
  assert.equal(relationOf({ F: 0.5, B: 0.3, C: 0.2 }), 'in_line');
});

test('regression 9 Oct HDFC Mid Cap (0.17 vs -0.18 vs -0.21): says it did better, not broad market-wide', () => {
  const f = hdfcFact();
  assert.equal(f.attribution.class, 'broad_market'); // the old wording came from this class
  assert.equal(f.attribution.relation, 'beat');
  const [s1, s2, s3] = fundSentences(f);
  assert.match(s3, /did better than its benchmark and similar funds this week/);
  assert.ok(!/market-wide|broad market|in line|level with/i.test(`${s2} ${s3}`), `${s2} ${s3}`);
  assert.equal(s1.split('. ').length, 1);
  const facts = factsFor([f]);
  const { ok, violations } = validateReport(buildTemplate(facts), facts);
  assert.deepEqual(violations, []);
  assert.ok(ok);
});

test('mirror: a clear underperformance says worse than both', () => {
  const a = attribute({ F: -1.25, B: -0.18, C: -0.21, kind: 'equity' });
  const f = hdfcFact({
    returns: { wow: -1.25, mom: -5.36, ytd: -2.19 },
    attribution: { ...a },
  });
  assert.equal(f.attribution.relation, 'lagged');
  const s3 = fundSentences(f)[2];
  assert.match(s3, /did worse than its benchmark and similar funds this week/);
  assert.ok(!/market-wide|broad market/i.test(s3));
  const facts = factsFor([f]);
  assert.ok(validateReport(buildTemplate(facts), facts).ok);
});

test('in line keeps the class wording (no clear gap claimed)', () => {
  const a = attribute({ F: 1.9, B: 2.33, C: 1.52, kind: 'equity' });
  const f = hdfcFact({
    returns: { wow: 1.9, mom: 6.56, ytd: 20.48 },
    benchmark: { label: 'S&P 500', kind: 'index_fund_nav', wow: 2.33, mom: 4.06, ytd: 23.07 },
    category: { median: { wow: 1.52, mom: 0.21, ytd: 19.74 }, peerCount: 40, limited: false },
    attribution: { ...a },
  });
  assert.equal(f.attribution.relation, 'in_line');
  assert.match(fundSentences(f)[2], /move across this part of the market/);
});

test('validator rejects in line or broad market wording when the relation is beat', () => {
  const f = hdfcFact();
  const facts = factsFor([f]);
  const s1 = 'HDFC Mid Cap Fund was up 0.17% this week, down 5.36% over the month and down 2.19% this year.';
  const s2 = 'That was higher than the Nifty Midcap 150 at down 0.18% and similar funds at down 0.21%.';
  const mk = (s3: string, second = s2): ReportDraft => ({
    funds: [{ schemeCode: '118989', sentences: [s1, second, s3] }],
    assessment: { label: LABELS.none, reason: 'Nothing stands out this week.' },
    headline: 'A quiet week.',
  });
  const bad = [
    'This looks like a market-wide move, with the fund close to the benchmark.',
    'The fund was in line with its benchmark and similar funds this week.',
    'This was a broad market pattern across funds.',
  ];
  for (const s3 of bad) {
    const r = validateReport(mk(s3), facts);
    assert.equal(r.ok, false, s3);
    assert.match(r.violations.join(' '), /sentence 3/);
  }
  // S2 saying level with when the fund clearly beat both is also a contradiction.
  const r2 = validateReport(
    mk(
      'The fund did better than its benchmark and similar funds this week.',
      'It was level with the benchmark.',
    ),
    facts,
  );
  assert.equal(r2.ok, false);
  const good = mk(
    'The fund did better than its benchmark and similar funds this week, 0.35 points ahead of the benchmark.',
  );
  assert.deepEqual(validateReport(good, facts).violations, []);
  // Mirror and the in_line direction of the check.
  assert.match(
    must(relationClash('lagged', s2, 'This looks like a market-wide move.')),
    /in line or a market-wide/,
  );
  assert.match(must(relationClash('lagged', s2, 'The fund held up well.')), /worse/);
  assert.match(
    must(relationClash('in_line', s2, 'The fund did better than its benchmark and similar funds.')),
    /in_line/,
  );
  assert.equal(relationClash(null, s2, 'This looks like a market-wide move.'), null);
});

test('prompt gives the model the relation and forbids contradicting it', () => {
  assert.match(SYSTEM_PROMPT, /attribution\.relation/);
  assert.match(SYSTEM_PROMPT, /"beat"/);
  assert.match(SYSTEM_PROMPT, /"lagged"/);
  assert.match(SYSTEM_PROMPT, /"in_line"/);
});

test('short names: Franklin FoF is compacted and no heading is longer than 40 characters', () => {
  const full = 'Franklin U. S. Opportunities Equity Active Fund of Funds - Direct Plan - Growth';
  const short = compactName(full);
  assert.equal(short, 'Franklin U. S. Opportunities FoF');
  assert.ok(short.length <= MAX_HEADING);
  assert.equal(compactName('HDFC Mid Cap Fund - Direct Plan - Growth Option'), 'HDFC Mid Cap Fund');
  assert.equal(compactName('UTI Nifty 50 Index Fund - Direct Plan - Growth'), 'UTI Nifty 50 Index Fund');
  assert.ok(
    compactName('A Very Long Fund Name That Never Ends Because It Keeps On Going Forever').length <= 40,
  );
  const names = [
    full,
    'Nippon India Small Cap Fund - Direct Plan - Growth Option',
    'HDFC Short Term Fund - Direct Plan - Growth Option',
  ];
  const report = {
    week_ending: '2026-10-09',
    label: LABELS.none,
    reason: 'Calm.',
    body: {
      funds: names.map((n) => ({ name: n, shortName: compactName(n), sentences: ['a.', 'b.', 'c.'] })),
      footer: FOOTER,
    },
  };
  const text = formatReportText(report);
  const headings = text
    .split('\n\n')
    .filter((b) => /^\S[^\n]*\na\. b\. c\./.test(b))
    .map((b) => b.split('\n')[0] ?? '');
  assert.equal(headings.length, 3);
  for (const h of headings) assert.ok(h.length <= 40, h);
  assert.ok(!text.includes('Equity Active Fund of Funds'));
});

test('validator asks for the short name when a sentence uses the full fund name', () => {
  const f = hdfcFact({
    name: 'Franklin U. S. Opportunities Equity Active Fund of Funds - Direct Plan - Growth',
    shortName: 'Franklin U. S. Opportunities FoF',
  });
  const facts = factsFor([f]);
  const s = (n: string): string[] => [
    `${n} was up 0.17% this week, down 5.36% over the month and down 2.19% this year.`,
    'That was higher than the Nifty Midcap 150 at down 0.18% and similar funds at down 0.21%.',
    'The fund did better than its benchmark and similar funds this week.',
  ];
  const mk = (n: string): ReportDraft => ({
    funds: [{ schemeCode: '118989', sentences: s(n) }],
    assessment: { label: LABELS.none, reason: 'Nothing stands out this week.' },
    headline: 'A quiet week.',
  });
  const bad = validateReport(mk('Franklin U. S. Opportunities Equity Active Fund of Funds'), facts);
  assert.match(bad.violations.join(' '), /short name/);
  assert.deepEqual(validateReport(mk('Franklin U. S. Opportunities FoF'), facts).violations, []);
});

// Pointer line and headlines (items 3 and 4)
import {
  POINTER_TEXT,
  truncateTitle,
  pickHeadlines,
  headlineLines,
  pointerLines,
} from '../../lib/reportExtras';

const POINTER =
  'Open the report to check what this data cannot see: exposure, blind spots, your own signals.';

function row(over: Partial<ReportRow> = {}): ReportRow {
  return {
    week_ending: '2026-10-09',
    label: LABELS.none,
    reason: 'Calm.',
    body: {
      funds: [
        {
          name: 'HDFC Mid Cap Fund - Direct Plan - Growth Option',
          shortName: 'HDFC Mid Cap Fund',
          sentences: ['One.', 'Two.', 'Three.'],
        },
      ],
      footer: FOOTER,
    },
    market: [{ label: 'Nifty 50', wow: 0.43 }],
    headlines: [],
    ...over,
  };
}

test('pointer text is the exact sentence and is not inside the fund sentences', () => {
  assert.equal(POINTER_TEXT, POINTER);
  const t = formatReportText(row(), {});
  const lines = t.split('\n');
  assert.equal(lines.filter((l) => l === POINTER).length, 1);
  const i = lines.indexOf(POINTER);
  assert.equal(lines[i + 1], '');
  assert.equal(lines[i + 2], FOOTER, 'pointer sits directly before the footer');
  assert.ok(!must(lines[lines.indexOf('One. Two. Three.')]).includes('Open the report'));
});

test('Telegram pointer carries APP_URL only when it is set and valid', () => {
  assert.ok(!/https?:\/\//.test(formatReportText(row(), {})));
  const t = formatReportText(row(), { APP_URL: 'https://meera.example.app/' });
  const lines = t.split('\n');
  assert.equal(lines[lines.indexOf(POINTER) + 1], 'https://meera.example.app');
  assert.deepEqual(pointerLines({ APP_URL: 'not a url' }), [POINTER]);
});

test('headlines: at most two, de-duplicated, labelled, title as given, no cause wording', () => {
  const headlines = [
    { title: 'Sensex surges 1,534 points as crude eases', source: 'Wire A', date: '2026-10-09' },
    { title: 'Sensex surges 1,534 points as crude eases!', source: 'Wire B', date: '2026-10-09' },
    { title: 'RBI keeps policy rate unchanged', source: 'Daily C', date: '2026-10-07' },
    { title: 'Small caps slip for a second week', source: 'Wire A', date: '2026-10-08' },
  ];
  const picked = pickHeadlines(headlines);
  assert.deepEqual(
    picked.map((h) => h.title),
    ['Sensex surges 1,534 points as crude eases', 'RBI keeps policy rate unchanged'],
  );
  const t = formatReportText(row({ headlines }), {});
  assert.match(
    t,
    /\nHeadlines this week\n- Sensex surges 1,534 points as crude eases \(Wire A, 9 Oct\)\n- RBI keeps policy rate unchanged \(Daily C, 7 Oct\)\n/,
  );
  assert.ok(t.indexOf('Market this week') < t.indexOf('Headlines this week'));
  assert.ok(t.indexOf('Headlines this week') < t.indexOf(POINTER));
  assert.ok(!/because of|caused|due to|driven by/i.test(headlineLines(headlines).join(' ')));
});

test('headlines block is omitted when there are none or none have a title and source', () => {
  assert.ok(!formatReportText(row({ headlines: [] }), {}).includes('Headlines this week'));
  assert.ok(!formatReportText(row({ headlines: [{ title: 'No source here' }] }), {}).includes('Headlines'));
  assert.deepEqual(headlineLines(undefined), []);
});

test('long titles are cut on a word boundary with no ellipsis', () => {
  const long =
    'Indian benchmark indices ended the week higher as banks and information technology stocks led gains across the broader market';
  const t = truncateTitle(long);
  assert.ok(t.length <= 110);
  assert.ok(long.startsWith(t));
  assert.equal(long[t.length], ' ');
  assert.ok(!/[.…]$/.test(t) && !t.includes('…'));
  const exact = 'x'.repeat(50) + ' ' + 'y'.repeat(59);
  assert.equal(truncateTitle(exact), exact);
  assert.equal(truncateTitle('Short title, as given'), 'Short title, as given');
});
