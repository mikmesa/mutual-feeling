// Date helpers. All dates are ISO strings 'YYYY-MM-DD' and all arithmetic is done in UTC so a server
// in any time zone gives the same answer. NAV series are arrays of { d, nav } sorted ascending by d.

import type { NavPoint } from './types';

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const pad = (n: number): string => String(n).padStart(2, '0');
const toIso = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;

function parts(iso: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`Bad ISO date: ${iso}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function toUtc(iso: string): number {
  const [y, m, d] = parts(iso);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  const dt = new Date(ms);
  return toIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** mfapi uses '14-10-2026'; AMFI NAVAll.txt uses '14-Oct-2026'. Both become '2026-10-14'. */
export function parseMfDate(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  let m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(t);
  if (m) return validYmd(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(t);
  const month = m ? MONTHS[(m[2] ?? '').toLowerCase()] : undefined;
  if (m && month !== undefined) return validYmd(Number(m[3]), month, Number(m[1]));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

/** A real calendar date as ISO, or null: rejects 31-02, month 13, day 0 (QA-04). */
function validYmd(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return toIso(y, m, d);
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function shiftDays(iso: string, n: number): string {
  return fromUtc(toUtc(iso) + n * 86400000);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / 86400000);
}

/** Same calendar day one month earlier, clamped to the month end (31 Mar -> 28/29 Feb). */
export function sameDayPrevMonth(iso: string): string {
  const [y0, m0, d] = parts(iso);
  let y = y0;
  let m = m0 - 1;
  if (m === 0) {
    m = 12;
    y -= 1;
  }
  return toIso(y, m, Math.min(d, daysInMonth(y, m)));
}

/** 31 December of the previous year (the YTD base). */
export function prevYearEnd(iso: string): string {
  return `${parts(iso)[0] - 1}-12-31`;
}

/** Day of week, 0 = Sunday. */
export function weekday(iso: string): number {
  return new Date(toUtc(iso)).getUTCDay();
}

function lastWeekdayOnOrBefore(iso: string, dow: number): string {
  return shiftDays(iso, -((weekday(iso) - dow + 7) % 7));
}

export function lastSaturdayOnOrBefore(iso: string): string {
  return lastWeekdayOnOrBefore(iso, 6);
}

export function lastFridayOnOrBefore(iso: string): string {
  return lastWeekdayOnOrBefore(iso, 5);
}

/**
 * Last point with d <= date (handles weekends and holidays). Binary search on an ascending series.
 * Returns the { d, nav } point or null when the series starts after the date.
 */
export function navOnOrBefore<P extends NavPoint>(seriesAsc: readonly P[], date: string): P | null {
  if (seriesAsc.length === 0) return null;
  let lo = 0;
  let hi = seriesAsc.length - 1;
  let best: P | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = seriesAsc[mid];
    if (p && p.d <= date) {
      best = p;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best;
}

export interface IstNow {
  date: string;
  hour: number;
  minute: number;
  weekday: number;
  iso: string;
}

/** Current wall-clock time in India (UTC+5:30, no DST). */
export function istNow(now: Date = new Date()): IstNow {
  const ist = new Date(now.getTime() + 330 * 60000);
  const date = toIso(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate());
  return {
    date,
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
    weekday: ist.getUTCDay(),
    iso: `${date}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:00+05:30`,
  };
}
