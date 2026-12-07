#!/usr/bin/env node
// Builds the committed synthetic fixtures. Run only when the fixture design changes:
//   npx tsx test/fixtures/build-fixtures.ts           writes synthetic.json
//   npx tsx test/fixtures/build-fixtures.ts --golden  also rewrites golden-weekly.json from the current code
// The NAV histories are synthetic (seeded random walks with a drift per scheme), not market data.

import fs from 'fs';
import path from 'path';
import { goldenRun } from './mockFetch';

const START = '2025-12-01';
const END = '2026-10-09';
export const HOLIDAYS: readonly string[] = ['2026-01-26', '2026-10-02']; // a Monday and a Friday, to exercise on-or-before

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function businessDays(): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${START}T00:00:00Z`); t <= Date.parse(`${END}T00:00:00Z`); t += 86400000) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6 || HOLIDAYS.includes(iso)) continue;
    out.push(iso);
  }
  return out;
}

// [code, name (as mfapi shows it), AMFI header, plan, option, start NAV, daily drift %, vol %, market beta]
type SchemeSpec = readonly [number, string, string, string, string, number, number, number, number];

const SCHEMES: readonly SchemeSpec[] = [
  // Meera's five
  [
    120716,
    'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth',
    150,
    0.0,
    0.0,
    1,
  ],
  [
    118989,
    'HDFC Mid Cap Fund - Direct Plan - Growth Option',
    'Equity Scheme - Mid Cap Fund',
    'Direct Plan',
    'Growth Option',
    200,
    0.02,
    0.3,
    1.1,
  ],
  [
    118778,
    'Nippon India Small Cap Fund - Direct Plan - Growth Option',
    'Equity Scheme - Small Cap Fund',
    'Direct Plan',
    'Growth Option',
    180,
    -0.05,
    0.4,
    1.3,
  ],
  [
    119016,
    'HDFC Short Term Fund - Direct Plan - Growth Option',
    'Income/Debt Oriented Schemes - Short Term Fund',
    'Direct Plan',
    'Growth Option',
    33,
    0.028,
    0.02,
    0,
  ],
  [
    118551,
    'Franklin U. S. Opportunities Equity Active Fund of Funds - Direct Plan - Growth',
    'Other Scheme - FoF Overseas',
    'Direct Plan',
    'Growth',
    90,
    0.08,
    0.6,
    0.2,
  ],
  // Benchmark proxies (index funds)
  [
    119063,
    'HDFC Nifty 50 Index Fund - Direct Plan - Growth Option',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth Option',
    210,
    0.0,
    0.0,
    1,
  ],
  [
    147622,
    'Motilal Oswal Nifty Midcap 150 Index Fund - Direct Plan - Growth',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth',
    38,
    0.01,
    0.05,
    1.1,
  ],
  [
    147623,
    'Motilal Oswal Nifty Smallcap 250 Index Fund - Direct Plan - Growth',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth',
    37,
    0.02,
    0.05,
    1.3,
  ],
  [
    148381,
    'Motilal Oswal S&P 500 Index Fund - Direct Plan - GROWTH',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'GROWTH',
    30,
    0.07,
    0.5,
    0.2,
  ],
  // Peers: index funds (Nifty 50), plus a momentum variant that must not count as a Nifty 50 peer
  [
    146376,
    'DSP Nifty 50 Index Fund - Direct Plan - Growth',
    'Index Funds - Equity Funds',
    'Direct Plan',
    'Growth',
    22,
    0.0,
    0.01,
    1,
  ],
  [
    148978,
    'Kotak Nifty 50 Index Fund - Direct Plan - Growth',
    'Index Funds - Equity Funds',
    'Direct Plan',
    'Growth',
    15,
    0.0,
    0.01,
    1,
  ],
  [
    149373,
    'Axis Nifty 50 Index Fund - Direct Plan - Growth',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth',
    13,
    0.0,
    0.01,
    1,
  ],
  [
    147794,
    'Motilal Oswal Nifty 50 Index Fund - Direct Plan - Growth',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth',
    19,
    0.0,
    0.01,
    1,
  ],
  [
    149039,
    'Navi Nifty 50 Index Fund - Direct Plan - Growth',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth',
    14,
    0.0,
    0.01,
    1,
  ],
  [
    152916,
    'Kotak Nifty 50 Momentum Index Fund - Direct Plan - Growth',
    'Other Scheme - Index Funds',
    'Direct Plan',
    'Growth',
    9,
    0.3,
    0.5,
    1,
  ],
  // Peers: mid cap (both header spellings), one regular plan and one IDCW that must be excluded
  [
    900101,
    'Alpha Mid Cap Fund - Direct Plan - Growth',
    'Equity Schemes - Mid Cap Fund',
    'Direct Plan',
    'Growth',
    50,
    0.06,
    0.2,
    1.1,
  ],
  [
    900102,
    'Beta Mid Cap Fund - Direct Plan - Growth',
    'Equity Scheme - Mid Cap Fund',
    'Direct Plan',
    'Growth',
    60,
    0.07,
    0.2,
    1.1,
  ],
  [
    900103,
    'Gamma Mid Cap Fund - Direct Plan - Growth',
    'Equity Schemes - Mid Cap Fund',
    'direct plan',
    'growth',
    70,
    0.05,
    0.2,
    1.1,
  ],
  [
    900104,
    'Delta Mid Cap Fund - Direct Plan - Growth',
    'Equity Scheme - Mid Cap Fund',
    'DIRECT PLAN',
    'GROWTH OPTION',
    80,
    0.08,
    0.2,
    1.1,
  ],
  [
    900105,
    'Epsilon Mid Cap Fund - Direct Plan - Growth',
    'Equity Scheme - Mid Cap Fund',
    'Direct Plan',
    'Growth',
    90,
    0.06,
    0.2,
    1.1,
  ],
  [
    900106,
    'Zeta Mid Cap Fund - Regular Plan - Growth',
    'Equity Scheme - Mid Cap Fund',
    'Regular Plan',
    'Growth',
    40,
    0.01,
    0.2,
    1.1,
  ],
  [
    900107,
    'Eta Mid Cap Fund - Direct Plan - IDCW',
    'Equity Scheme - Mid Cap Fund',
    'Direct Plan',
    'IDCW',
    30,
    -0.2,
    0.2,
    1.1,
  ],
  // Peers: small cap, only four usable, so the small cap fund has limited peer data
  [
    900201,
    'Alpha Small Cap Fund - Direct Plan - Growth',
    'Equity Scheme - Small Cap Fund',
    'Direct Plan',
    'Growth',
    40,
    0.04,
    0.3,
    1.3,
  ],
  [
    900202,
    'Beta Small Cap Fund - Direct Plan - Growth',
    'Equity Schemes - Small Cap Fund',
    'Direct Plan',
    'Growth',
    45,
    0.05,
    0.3,
    1.3,
  ],
  [
    900203,
    'Gamma Small Cap Fund - Direct Plan - Growth',
    'Equity Scheme - Small Cap Fund',
    'Direct Plan',
    'Growth',
    50,
    0.03,
    0.3,
    1.3,
  ],
  [
    900204,
    'Delta Small Cap Fund - Direct Plan - Growth',
    'Equity Schemes - Small Cap Fund',
    'Direct Plan',
    'Growth',
    55,
    0.04,
    0.3,
    1.3,
  ],
  // Peers: short duration under the old and new names
  [
    900301,
    'Alpha Short Term Fund - Direct Plan - Growth',
    'Income/Debt Oriented Schemes - Short Term Fund',
    'Direct Plan',
    'Growth',
    20,
    0.03,
    0.02,
    0,
  ],
  [
    900302,
    'Beta Short Duration Fund - Direct Plan - Growth',
    'Debt Scheme - Short Duration Fund',
    'Direct Plan',
    'Growth',
    21,
    0.031,
    0.02,
    0,
  ],
  [
    900303,
    'Gamma Short Term Fund - Direct Plan - Growth',
    'Income/Debt Oriented Schemes - Short Term Fund',
    'Direct Plan',
    'Growth',
    22,
    0.029,
    0.02,
    0,
  ],
  [
    900304,
    'Delta Short Term Fund - Direct Plan - Growth',
    'Income/Debt Oriented Schemes - Short Term Fund',
    'Direct Plan',
    'Growth',
    23,
    0.032,
    0.02,
    0,
  ],
  [
    900305,
    'Epsilon Short Term Fund - Direct Plan - Growth',
    'Income/Debt Oriented Schemes - Short Term Fund',
    'Direct Plan',
    'Growth',
    24,
    0.03,
    0.02,
    0,
  ],
  // Peers: overseas FoFs under both headers
  [
    900401,
    'Alpha US Equity FoF - Direct Plan - Growth',
    'Other Scheme - FoF Overseas',
    'Direct Plan',
    'Growth',
    20,
    0.06,
    0.5,
    0.2,
  ],
  [
    900402,
    'Beta Global Equity FoF - Direct Plan - Growth',
    'Overseas Fund of Funds - Fund of Funds investing overseas',
    'Direct Plan',
    'Growth',
    21,
    0.05,
    0.5,
    0.2,
  ],
  [
    900403,
    'Gamma US Tech FoF - Direct Plan - Growth',
    'Overseas Fund of Funds - Fund of Funds investing overseas',
    'Direct Plan',
    'Growth',
    22,
    0.09,
    0.5,
    0.2,
  ],
  [
    900404,
    'Delta Europe FoF - Direct Plan - Growth',
    'Other Scheme - FoF Overseas',
    'Direct Plan',
    'Growth',
    23,
    0.02,
    0.5,
    0.2,
  ],
  [
    900405,
    'Epsilon Asia FoF - Direct Plan - Growth',
    'Overseas Fund of Funds - Fund of Funds investing overseas',
    'Direct Plan',
    'Growth',
    24,
    0.04,
    0.5,
    0.2,
  ],
];

export interface SyntheticScheme {
  name: string;
  header: string;
  plan: string;
  option: string;
  fundHouse: string;
  navs: number[];
}

export interface Synthetic {
  start: string;
  end: string;
  holidays: readonly string[];
  days: string[];
  schemes: Record<string, SyntheticScheme>;
}

export function build(): Synthetic {
  const days = businessDays();
  const mkt = rng(42);
  const market = days.map(() => (mkt() - 0.5) * 1.2); // daily market move in %
  const schemes: Record<string, SyntheticScheme> = {};
  for (const [code, name, header, plan, option, start, drift, vol, beta] of SCHEMES) {
    const r = rng(code);
    let nav = start;
    const navs = days.map((_, i) => {
      if (i > 0) nav *= 1 + (drift + beta * (market[i] ?? 0) + (r() - 0.5) * vol) / 100;
      return Math.round(nav * 10000) / 10000;
    });
    schemes[String(code)] = { name, header, plan, option, fundHouse: `${name.split(' ')[0] ?? ''} Mutual Fund`, navs };
  }
  return { start: START, end: END, holidays: HOLIDAYS, days, schemes };
}

// Run only when executed directly, not when the mock fetch imports businessDays().
if (require.main === module) {
  const dir = __dirname;
  const data = build();
  const compact = { ...data, days: undefined };
  fs.writeFileSync(path.join(dir, 'synthetic.json'), JSON.stringify(compact));
  console.log(`synthetic.json: ${Object.keys(data.schemes).length} schemes x ${data.days.length} days`);
  if (process.argv.includes('--golden')) {
    void goldenRun().then((g) => {
      fs.writeFileSync(path.join(dir, 'golden-weekly.json'), `${JSON.stringify(g, null, 1)}\n`);
      console.log(`golden-weekly.json: ${g.snapshots.length} snapshots`);
    });
  }
}
