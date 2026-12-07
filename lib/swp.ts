// Systematic withdrawal planner. Pure arithmetic on numbers Meera types in; not a forecast.
// Monthly compounding: balance = balance * (1 + r/12) - monthly, withdrawal at month end.

import type { SwpCase, SwpInput, SwpResult } from './types';

export const MAX_MONTHS = 1200; // 100 years

const round2 = (x: number): number => Math.round(x * 100) / 100;

// Form fields arrive as strings; a numeric string is accepted, anything else non-numeric is rejected.
function check(name: string, v: unknown): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0)
    throw new Error(`${name} must be a finite number that is zero or more`);
  return n;
}

/**
 * swp({ corpus, monthly, annualReturnPct, years }) ->
 *   { months_lasted, end_balance, years_target }
 * months_lasted: full withdrawals that could be paid (null when the money outlives 100 years).
 * end_balance: what is left after years * 12 months, 0 when it ran out sooner.
 */
export function swp(input: SwpInput = {}): SwpResult {
  const corpus = check('corpus', input.corpus);
  const monthly = check('monthly', input.monthly);
  const annualReturnPct = check('annualReturnPct', input.annualReturnPct);
  const years = check('years', input.years);
  const r = annualReturnPct / 100 / 12;
  const target = Math.round(years * 12);
  let bal = corpus;
  let lasted: number | null = null;
  let atTarget: number | null = target === 0 ? corpus : null;
  for (let m = 1; m <= MAX_MONTHS; m++) {
    bal = bal * (1 + r);
    if (bal < monthly - 1e-9) {
      lasted = m - 1;
      bal = 0;
      atTarget ??= 0;
      break;
    }
    bal -= monthly;
    if (m === target) atTarget = bal;
  }
  atTarget ??= bal; // target beyond 100 years of horizon
  return { months_lasted: lasted, end_balance: round2(Math.max(0, atTarget)), years_target: years };
}

/** The same plan at several yearly returns (default 4, 8, 12 percent). */
export function swpCases(input: SwpInput, returns: readonly number[] = [4, 8, 12]): SwpCase[] {
  return returns.map((annualReturnPct) => ({
    ...swp({ ...input, annualReturnPct }),
    annualReturnPct,
  }));
}

/** Namespace default export for the JavaScript app, which imports this module as a default. */
const swpModule = { swp, swpCases, MAX_MONTHS };
export default swpModule;
