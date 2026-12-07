import { getStore, isDemo } from '../../_server/engine';
import { json, errorText } from '../../_server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ENV_NAMES = [
  'DATABASE_URL',
  'CRON_SECRET',
  'GOOGLE_GEMINI_KEY',
  'GOOGLE_GEMINI_KEY_2',
  'GOOGLE_GEMINI_KEY_3',
  'GEMINI_MODEL',
  'NEWS_API_KEY',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
];

// Store backend, last run and latest report date. Env vars are reported as present or not, never their values.
export async function GET() {
  const env = Object.fromEntries(ENV_NAMES.map((k) => [k, Boolean(process.env[k])]));
  const out = { ok: true, demo: isDemo(), backend: null, lastRun: null, latestReport: null, env };
  try {
    const store = getStore();
    out.backend = store.backend();
    const [runs, report] = await Promise.all([store.listRuns(1), store.getLatestReport()]);
    const r = runs && runs[0];
    out.lastRun = r
      ? { kind: r.kind, status: r.status, startedAt: r.started_at || null, finishedAt: r.finished_at || null }
      : null;
    out.latestReport = report ? { weekEnding: report.week_ending, label: report.label } : null;
  } catch (e) {
    out.ok = false;
    out.error = errorText(e);
  }
  return json(out, out.ok ? 200 : 503);
}
