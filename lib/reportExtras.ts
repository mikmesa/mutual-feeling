// Small, deterministic extras shown beside the three sentences per fund: the pointer to the other pages
// and up to two sourced headlines. Neither is ever part of a fund's sentences or the validated text.

import { arr, field, text } from './guards';
import type { Env, PickedHeadline } from './types';

export const POINTER_TEXT =
  'Open the report to check what this data cannot see: exposure, blind spots, your own signals.';

export interface PointerLink {
  readonly key: string;
  readonly href: string;
  readonly label: string;
}

export const POINTER_LINKS: readonly PointerLink[] = [
  { key: 'exposure', href: '/exposure', label: 'Exposure' },
  { key: 'signals', href: '/signals', label: 'Your signals' },
  { key: 'decide', href: '/decide', label: 'Decide' },
];
export const HEADLINES_LABEL = 'Headlines this week';
const MAX_TITLE = 110;
const MAX_HEADLINES = 2;

// Trailing separators left by a cut: spaces, comma, semicolon, colon, hyphen, en dash, em dash.
const TRAILING = new RegExp(`[\\s,;:\\-${String.fromCharCode(0x2013, 0x2014)}]+$`);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Titles pass through as given; over 110 characters they are cut on a word boundary, no ellipsis. */
export function truncateTitle(title: unknown, max: number = MAX_TITLE): string {
  const t = text(title).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max + 1);
  const at = head.lastIndexOf(' ');
  const cut = at > 0 ? head.slice(0, at) : t.slice(0, max);
  return cut.replace(TRAILING, '');
}

const words = (t: string): string[] =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

function sameStory(a: string, b: string): boolean {
  const ka = words(a).join(' ');
  const kb = words(b).join(' ');
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const shorter = ka.length <= kb.length ? ka : kb;
  const longer = ka.length <= kb.length ? kb : ka;
  if (shorter.length >= 25 && longer.startsWith(shorter)) return true;
  const sa = new Set(words(a));
  const sb = new Set(words(b));
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / (sa.size + sb.size - inter) >= 0.8;
}

/** Up to two headlines with a title and a source, in the order given, near-duplicates removed. */
export function pickHeadlines(list: unknown, max: number = MAX_HEADLINES): PickedHeadline[] {
  const out: PickedHeadline[] = [];
  for (const h of arr(list)) {
    const title = truncateTitle(field(h, 'title'));
    const source = text(field(h, 'source')).trim();
    if (!title || !source) continue;
    if (out.some((x) => sameStory(x.title, title))) continue;
    const date = text(field(h, 'date'));
    const url = text(field(h, 'url')) || text(field(h, 'link'));
    out.push({ title, source, date: date || null, url: url || null });
    if (out.length >= max) break;
  }
  return out;
}

/** "9 Oct" from YYYY-MM-DD, DD-MM-YYYY or an ISO timestamp; null when the date cannot be read. */
export function shortDateText(d: string | null | undefined): string | null {
  const s = d || '';
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? 'undefined'}`;
  m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s);
  if (m) return `${Number(m[1])} ${MONTHS[Number(m[2]) - 1] ?? 'undefined'}`;
  return null;
}

/** Plain-text lines: the label, then "title (source, 9 Oct)" per headline. Empty when there are none. */
export function headlineLines(list: unknown): string[] {
  const picked = pickHeadlines(list);
  if (picked.length === 0) return [];
  return [
    HEADLINES_LABEL,
    ...picked.map((h) => {
      const d = shortDateText(h.date);
      return `- ${h.title} (${h.source}${d ? `, ${d}` : ''})`;
    }),
  ];
}

/** The pointer line, with the app URL on its own line when APP_URL is set. */
export function pointerLines(env: Env | null | undefined = process.env): string[] {
  const url = (env?.APP_URL || '').trim().replace(/\/+$/, '');
  return url && /^https?:\/\//i.test(url) ? [POINTER_TEXT, url] : [POINTER_TEXT];
}
