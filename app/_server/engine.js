// The one place the web app touches the engine in lib/. Everything else imports from here.
import storeLib from '../../lib/store/index';
import pipeline from '../../lib/pipeline';
import { createFixtureStore, fixturePreview } from './fixtureStore';

export function isDemo() {
  return process.env.DEMO_FIXTURE === '1';
}

// One store per server process: the memory backend must survive between requests.
export function getStore() {
  const g = globalThis;
  const key = isDemo() ? '__mfStoreDemo' : '__mfStore';
  if (!g[key]) g[key] = isDemo() ? createFixtureStore() : storeLib.createStore({ env: process.env });
  return g[key];
}

// The engine's preview names its flags ok/growth/idcw/reason; the web contract says valid/isGrowth/isIdcw/
// problems. Accept either and hand the pages one shape.
export function normPreview(p) {
  if (!p) return null;
  const isIdcw = Boolean(p.isIdcw ?? p.idcw);
  const isGrowth = Boolean(p.isGrowth ?? p.growth);
  const problems = Array.isArray(p.problems) ? p.problems : p.reason ? [p.reason] : [];
  return {
    ...p,
    code: String(p.code),
    isIdcw,
    isGrowth,
    valid: Boolean(p.valid ?? p.ok),
    option: p.option || (isGrowth ? 'Growth' : isIdcw ? 'IDCW' : null),
    problems,
  };
}

export async function previewFund(code) {
  if (isDemo()) {
    const p = fixturePreview(code);
    if (p) return normPreview(p);
  }
  return normPreview(await pipeline.previewFund(code));
}

// A job result small enough to send back to the browser or the cron log.
export function summarizeRun(r) {
  if (!r || typeof r !== 'object') return r;
  const out = {};
  for (const k of ['status', 'ok', 'demo', 'note', 'error', 'runId', 'funds', 'weeks', 'generator']) {
    if (r[k] !== undefined) out[k] = r[k];
  }
  if (Array.isArray(r.errors)) out.errors = r.errors.slice(0, 10);
  if (Array.isArray(r.saved)) out.saved = r.saved.length;
  if (r.report && r.report.week_ending)
    out.report = { weekEnding: r.report.week_ending, label: r.report.label };
  out.failed = r.ok === false || r.status === 'error';
  return out;
}

// Scheduled and manual jobs. In demo mode nothing is fetched: the fixture data stays as it is.
export async function runJob(kind, { sendTelegram = true } = {}) {
  const store = getStore();
  const now = new Date();
  let r;
  if (isDemo()) r = { ok: true, demo: true, note: 'Sample data: jobs are not run, nothing was fetched.' };
  else if (kind === 'daily') r = await pipeline.runDaily({ store, now });
  else if (kind === 'weekly') r = await pipeline.runWeekly({ store, now, sendTelegram });
  else if (kind === 'backfill') r = await pipeline.backfill({ store, weeks: 12, now });
  else throw new Error('unknown job ' + kind);
  return summarizeRun(r);
}

// Funds come back from the store with snake_case columns (database rows); accept camelCase too.
export function normFund(f) {
  if (!f) return null;
  const pick = (a, b) => (f[a] !== undefined ? f[a] : f[b]);
  return {
    code: String(pick('scheme_code', 'schemeCode')),
    name: pick('name', 'name') || '',
    category: pick('category', 'category') || '',
    canonicalCategory: pick('canonical_category', 'canonicalCategory') || '',
    plan: pick('plan', 'plan') || '',
    benchmarkLabel: pick('benchmark_label', 'benchmarkLabel') || '',
    benchmarkKind: pick('benchmark_kind', 'benchmarkKind') || '',
    benchmarkRef: String(pick('benchmark_ref', 'benchmarkRef') || ''),
    // Benchmark fields on a fund row exist only when Meera set them by hand (see /api/funds).
    benchmarkOverride: Boolean(
      pick('benchmark_label', 'benchmarkLabel') && pick('benchmark_kind', 'benchmarkKind'),
    ),
    monthlySip: Number(pick('monthly_sip', 'monthlySip')) || 0,
    active: pick('active', 'active') !== false,
    addedAt: pick('added_at', 'addedAt') || null,
  };
}
