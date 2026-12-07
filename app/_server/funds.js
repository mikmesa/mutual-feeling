// Fund form rules shared by /api/preview and /api/funds.
import { getStore, normFund } from './engine';

export const IDCW_MESSAGE =
  'This is the IDCW (dividend) version of the fund. Its NAV drops every time it pays out, which would look ' +
  'like a loss in the report. Please add the Growth version of the same fund instead.';

export function cleanCode(raw) {
  const code = String(raw == null ? '' : raw).trim();
  return /^\d{3,7}$/.test(code) ? code : null;
}

export const CODE_MESSAGE = 'A scheme code is a number of 3 to 7 digits, for example 120716.';

// Turns a preview (see normPreview) into { ok, message, warning } in plain words for the form.
export function judgePreview(p) {
  if (!p || !p.name) {
    return {
      ok: false,
      message: 'No fund was found with this scheme code on mfapi.in. Check the number and try again.',
    };
  }
  if (p.isIdcw) return { ok: false, message: IDCW_MESSAGE };
  const why = (p.problems || []).filter(Boolean).join(' ');
  if (!p.isGrowth) {
    return {
      ok: false,
      message:
        'Only the Growth option of a fund can be tracked. Please add the Growth version instead.' +
        (why ? ` (${why})` : ''),
    };
  }
  if (!p.valid) return { ok: false, message: why || 'This fund cannot be tracked.' };
  return { ok: true, message: null, warning: why || null };
}

// Active funds for the Funds page, with the benchmark the latest report actually used for each one.
export async function listFundsView() {
  const store = getStore();
  const [rows, report] = await Promise.all([store.listFunds({ activeOnly: true }), store.getLatestReport()]);
  const used = new Map();
  for (const f of (report && report.body && report.body.funds) || []) {
    if (f.benchmark && f.benchmark.label) used.set(String(f.schemeCode), f.benchmark.label);
  }
  return rows
    .map(normFund)
    .map((f) => ({ ...f, lastBenchmark: used.get(f.code) || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function sipFrom(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(String(raw).replace(/[,\s₹]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 10000000) return null;
  return Math.round(n);
}
