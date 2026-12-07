// Point-to-point returns (spec 3.1). Windows are anchored on the fund's as-of date and reused unchanged for
// the benchmark and every peer, so all three numbers cover the same [base, asOf] span.

import { navOnOrBefore, shiftDays, sameDayPrevMonth, prevYearEnd, daysBetween } from './dates';
import type { NavSeries, ReturnWindow, ReturnsResult, WindowDates } from './types';

export const WINDOWS: readonly ReturnWindow[] = ['wow', 'mom', 'ytd'];

/**
 * Longest allowed gap, in days, between a window's target base date and the NAV actually used as the
 * base. Indian markets close for at most a long weekend plus one or two holidays, so a wider gap means
 * history is missing and the number would silently cover a longer period than its label (QA-01).
 */
export const BASE_GAP_DAYS: Readonly<Record<ReturnWindow, number>> = { wow: 5, mom: 7, ytd: 7 };

export function round2(x: number | null | undefined): number | null {
  return x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100;
}

/** Target base dates for WoW, MoM, YTD. */
export function windowsFor(asOf: string): WindowDates {
  return { wow: shiftDays(asOf, -7), mom: sameDayPrevMonth(asOf), ytd: prevYearEnd(asOf) };
}

/**
 * Returns in percent, rounded to 2 decimals (the same numbers are shown, attributed and checked).
 * A window is null when the series has no NAV on or before its base date (history too short).
 * lagDays = days between asOf and the series' own last NAV on or before asOf.
 */
export function returnsFor(seriesAsc: NavSeries, asOf: string): ReturnsResult {
  const out: ReturnsResult = {
    wow: null,
    mom: null,
    ytd: null,
    lagDays: null,
    nav: null,
    navDate: null,
    bases: {},
  };
  const end = navOnOrBefore(seriesAsc, asOf);
  if (!end) return out;
  out.nav = end.nav;
  out.navDate = end.d;
  out.lagDays = daysBetween(end.d, asOf);
  const targets = windowsFor(asOf);
  for (const w of WINDOWS) {
    const base = navOnOrBefore(seriesAsc, targets[w]);
    out.bases[w] = { target: targets[w], d: base ? base.d : null, nav: base ? base.nav : null };
    // The base must be strictly before the end point and close to its target date, otherwise the window
    // is empty (null) rather than a number that covers a different period than its label.
    if (
      base &&
      base.d < end.d &&
      daysBetween(base.d, targets[w]) <= BASE_GAP_DAYS[w] &&
      base.nav > 0 &&
      end.nav > 0
    )
      out[w] = round2((end.nav / base.nav - 1) * 100);
  }
  return out;
}

// ---------------------------------------------------------------- longer windows (Mutual Feeling)

/** Longest gap allowed between a window's requested base date and the NAV actually used. A wider gap
 * means history is missing around the base date, so the window is reported as insufficient data. */
export const MAX_BASE_GAP_DAYS = 7;

export type LongWindow = 'm3' | 'm6' | 'y1' | 'y3';
export const LONG_WINDOWS: readonly LongWindow[] = ['m3', 'm6', 'y1', 'y3'];
const MONTHS: Readonly<Record<LongWindow, number>> = { m3: 3, m6: 6, y1: 12, y3: 36 };

/** The same calendar day `months` earlier, clamped to the month end (31 May − 3 months = 28/29 Feb). */
export function monthsBack(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) - months;
  const ty = Math.floor(idx / 12);
  const tm = idx % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export interface LongReturns {
  /** Point-to-point percent for 3m, 6m, 1y; annualised (CAGR) percent for 3y. null = insufficient data. */
  values: Record<LongWindow, number | null>;
  bases: Record<LongWindow, { target: string; d: string | null; nav: number | null }>;
}

/** 3-month, 6-month and 1-year returns and the 3-year CAGR, with the requested and actual base dates. */
export function longReturnsFor(seriesAsc: NavSeries, asOf: string): LongReturns {
  const values = { m3: null, m6: null, y1: null, y3: null } as Record<LongWindow, number | null>;
  const bases = {} as LongReturns['bases'];
  const end = navOnOrBefore(seriesAsc, asOf);
  for (const w of LONG_WINDOWS) {
    const target = monthsBack(asOf, MONTHS[w]);
    const base = navOnOrBefore(seriesAsc, target);
    bases[w] = { target, d: base ? base.d : null, nav: base ? base.nav : null };
    if (!end || !base || base.d >= end.d || daysBetween(base.d, target) > MAX_BASE_GAP_DAYS) continue;
    if (!(base.nav > 0) || !(end.nav > 0)) continue;
    if (w === 'y3') {
      const years = daysBetween(base.d, end.d) / 365;
      values[w] = round2((Math.pow(end.nav / base.nav, 1 / years) - 1) * 100);
    } else values[w] = round2((end.nav / base.nav - 1) * 100);
  }
  return { values, bases };
}
