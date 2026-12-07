// Category normalisation and scheme validity.
// AMFI and mfapi spell the same SEBI category several ways ("Equity Scheme - Large Cap Fund" and
// "Equity Schemes - Large Cap Fund"; overseas FoFs under two headers; short duration funds now mostly
// under "Income/Debt Oriented Schemes - Short Term Fund"). Without a canonical key the peer group is
// silently halved, so every category label goes through canonicalCategory().

import type { FundKind, Plan } from './types';

// Renamed categories seen in the live NAVAll.txt (2026-10-15). Example: "Sundaram Short Term Fund
// (Formerly Known as Sundaram Short Duration Fund)" sits under "Short Term Fund".
const SYNONYMS: Readonly<Record<string, string>> = {
  'short term fund': 'short duration fund',
  'ultra short term fund': 'ultra short duration fund',
  'banking and psu debt fund': 'banking and psu fund',
  'elss- tax saver fund': 'elss',
  'elss tax saver fund': 'elss',
};

type Text = string | null | undefined;

function clean(s: Text): string {
  return (s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

/** 'Equity Schemes - Large Cap Fund' -> 'large cap fund'. Accepts a full AMFI header too. */
export function canonicalCategory(label: Text): string {
  let s = clean(label);
  if (!s) return '';
  // Full AMFI header: "Open Ended Schemes(Equity Scheme - Large Cap Fund)".
  const hdr = /schemes?\s*\((.+)\)\s*$/.exec(s);
  if (hdr?.[1] !== undefined) s = hdr[1].trim();
  if (s.includes('index fund')) return 'index funds';
  if (/fof overseas|investing overseas|overseas fund of funds/.test(s)) return 'fof overseas';
  if (/fof domestic|fund of funds scheme \(domestic\)/.test(s)) return 'fof domestic';
  const i = s.indexOf(' - ');
  if (i >= 0) s = s.slice(i + 3).trim();
  else s = s.replace(/\bschemes\b/g, 'scheme');
  return SYNONYMS[s] || s;
}

const DEBT_RE =
  /duration|liquid|overnight|money market|gilt|credit risk|corporate bond|banking and psu|dynamic bond|floater|short term|debt/;

/** 'equity' | 'debt' | 'overseas' | 'index' */
export function kindOf(canonical: Text): FundKind {
  const c = clean(canonical);
  if (c === 'fof overseas') return 'overseas';
  if (c === 'index funds') return 'index';
  if (DEBT_RE.test(c)) return 'debt';
  return 'equity';
}

const IDCW_RE = /idcw|dividend|payout|bonus|re-?investment|income distribution/i;

/** True for options whose NAV drops on a payout (IDCW, dividend, payout, bonus, reinvestment). */
export function isIdcw(name: Text): boolean {
  return IDCW_RE.test(name || '');
}

/** 'direct' | 'regular' | null. The Plan field wins; otherwise read it from the scheme name. */
export function planOf(name: Text, planField?: Text): Plan | null {
  for (const s of [planField, name]) {
    const t = clean(s);
    if (/\bdirect\b/.test(t)) return 'direct';
    if (/\bregular\b|\bretail\b/.test(t)) return 'regular';
  }
  return null;
}

/** Growth option, not IDCW and not a segregated portfolio. Works with the name alone (mfapi) or name + option (AMFI). */
export function isGrowth(name: Text, option?: Text): boolean {
  const text = `${name || ''} ${option || ''}`;
  if (isIdcw(text)) return false;
  if (/segregated portfolio\s*\d|\bsg\d\b/i.test(option || '')) return false;
  return /growth/i.test(text);
}

export function isGrowthDirect(name: Text, plan: Text, option?: Text): boolean {
  return planOf(name, plan) === 'direct' && isGrowth(name, option);
}

export interface SchemeValidity {
  ok: boolean;
  reason: string | null;
}

/** Plain-language validation used by the add-fund form and previewFund. */
export function validateScheme(name: Text, option?: Text): SchemeValidity {
  if (isIdcw(`${name || ''} ${option || ''}`))
    return {
      ok: false,
      reason:
        'This is an IDCW (dividend) option. Its NAV drops on every payout, which would look like a loss. Please add the Growth option of the same fund.',
    };
  if (!isGrowth(name, option))
    return {
      ok: false,
      reason: 'Only Growth options can be tracked. Please add the Growth option of this fund.',
    };
  return { ok: true, reason: null };
}
