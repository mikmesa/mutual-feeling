// Number and date formatting shared by server and client components.

export function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

// +1.23% / -0.40% / an en dash when the number is missing.
export function pct(v, { sign = true } = {}) {
  if (!isNum(v)) return '–';
  const s = Math.abs(v).toFixed(2);
  if (!sign) return `${v < 0 ? '-' : ''}${s}%`;
  if (Number(s) === 0) return '0.00%';
  return `${v < 0 ? '−' : '+'}${s}%`;
}

// Percentage points, for gaps between two returns.
export function pp(v) {
  if (!isNum(v)) return '–';
  const s = Math.abs(v).toFixed(2);
  if (Number(s) === 0) return '0.00 pp';
  return `${v < 0 ? '−' : '+'}${s} pp`;
}

export function rupees(v) {
  if (!isNum(v) || v <= 0) return '–';
  return '₹' + Math.round(v).toLocaleString('en-IN');
}

export function nav(v) {
  if (!isNum(v)) return '–';
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Accepts YYYY-MM-DD, DD-MM-YYYY or an ISO timestamp. Dates are shown as written, never shifted by time zone.
function parts(d) {
  if (!d) return null;
  const s = String(d);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return { y: +m[1], mo: +m[2], d: +m[3] };
  m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s);
  if (m) return { y: +m[3], mo: +m[2], d: +m[1] };
  return null;
}

export function date(d, { weekday = false } = {}) {
  const p = parts(d);
  if (!p) return '–';
  const wd = DAYS[new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()];
  return `${weekday ? wd + ' ' : ''}${p.d} ${MONTHS[p.mo - 1]} ${p.y}`;
}

export function shortDate(d) {
  const p = parts(d);
  return p ? `${p.d} ${MONTHS[p.mo - 1]}` : '–';
}

// ISO timestamp in Indian time, for "generated at".
export function dateTimeIst(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '–';
  const ist = new Date(t + 330 * 60000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${hh}:${mm} IST`;
}

export const ATTRIBUTION = {
  broad_market: {
    word: 'Market-wide',
    tone: 'market',
    help: 'The whole market moved; the fund moved with it.',
  },
  segment_wide: {
    word: 'Segment-wide',
    tone: 'segment',
    help: 'Its part of the market (for example small companies) moved differently from the index.',
  },
  fund_specific: { word: 'This fund', tone: 'fund', help: 'The fund moved differently from similar funds.' },
};

export const BENCHMARK_KIND = {
  index_fund_nav: 'an index fund that tracks it (after costs, dividends reinvested)',
  price_index: 'the index level itself (price only, so it leaves out dividends)',
  category_median: 'the middle return of similar funds, because no public index series is available',
};

export const LABELS = ['No action needed', 'One fund worth watching', 'Consider reviewing your allocation'];

export function labelTone(label) {
  if (label === 'No action needed') return 'calm';
  if (label === 'One fund worth watching') return 'watch';
  if (label === 'Consider reviewing your allocation') return 'review';
  return 'calm';
}
