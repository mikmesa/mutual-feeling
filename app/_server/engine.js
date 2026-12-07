// The one place the web app touches the engine in lib/. Everything else imports from here.
import storeLib from '../../lib/store/index';
import pipeline from '../../lib/pipeline';
import { createFixtureStore, fixturePreview } from './fixtureStore';
import { geminiKeys } from '../../lib/gemini';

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
  // QA-15: a finished job can still have quietly degraded. Say so instead of a plain success message.
  const warnings = [];
  if (r.telegram && r.telegram.error) warnings.push('The Telegram message could not be sent.');
  if (r.report && r.report.generator === 'template' && geminiKeys(process.env).length > 0)
    warnings.push('The AI writer was unavailable, so the plain template wrote the report.');
  if (Array.isArray(r.saved) && r.saved.length === 0 && !out.failed)
    warnings.push('No new prices were saved.');
  if (Array.isArray(r.saved)) {
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    const old = r.saved.filter((s) => (Date.parse(today) - Date.parse(s.date)) / 864e5 > 4);
    if (old.length > 0) warnings.push(`${old.length} fund(s) have no price newer than 4 days.`);
  }
  if (warnings.length > 0) out.warnings = warnings;
  return out;
}

/** Minutes a manual run of the same kind must wait after the last one started (QA-16). */
/** A run of the same kind still in progress and younger than this blocks a new one (two writers race). */
export const RUN_BUSY_MIN = 10;
/** At most this many manual-or-scheduled runs of one kind per hour (protects Gemini and news quota). */
export const RUN_MAX_PER_HOUR = 4;

/**
 * Refuses a manual run only when it would do harm: one of the same kind is still running, or the hourly
 * budget is spent. A finished or failed run does not block a retry, so Meera can always try again after
 * an error. Stored in the database, so it holds across serverless instances. Returns a message or null.
 */
export async function manualRunBlocked(kind, now = Date.now(), store = getStore()) {
  if (isDemo()) return null;
  try {
    const runs = (await store.listRuns(50)).filter((r) => r.kind === kind && r.started_at);
    const age = (r) => (now - Date.parse(r.started_at)) / 60000;
    const busy = runs.find((r) => r.status === 'running' && age(r) < RUN_BUSY_MIN);
    if (busy)
      return `A ${kind} run is already in progress (started ${Math.max(0, Math.floor(age(busy)))} minute(s) ago). Wait for it to finish.`;
    const lastHour = runs.filter((r) => age(r) < 60);
    if (lastHour.length >= RUN_MAX_PER_HOUR) {
      const oldest = Math.max(...lastHour.map(age));
      return `${RUN_MAX_PER_HOUR} ${kind} runs in the last hour already. Try again in ${Math.max(1, Math.ceil(60 - oldest))} minute(s).`;
    }
  } catch {
    return null;
  }
  return null;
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
