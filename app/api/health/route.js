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
  'OPENROUTER_API_KEY',
  'OPENROUTER_MODEL',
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
    // The "neon" backend is plain Postgres; say which host family without revealing the address.
    if (out.backend === 'neon') {
      const host = (() => {
        try {
          return new URL(process.env.DATABASE_URL || '').hostname;
        } catch {
          return '';
        }
      })();
      out.database = /supabase\.(com|co)$/.test(host) ? 'supabase (postgres)' : 'postgres';
    }
    const [runs, report] = await Promise.all([store.listRuns(50), store.getLatestReport()]);
    const r = runs && runs[0];
    // Freshness: a silent cron failure should be visible here, not discovered weeks later.
    const lastOk = (kind) => {
      const x = runs.find((y) => y.kind === kind && (y.status === 'ok' || y.status === 'partial'));
      return x ? x.finished_at || x.started_at : null;
    };
    const hoursSince = (t) => (t ? (Date.now() - Date.parse(t)) / 36e5 : null);
    const daily = lastOk('daily');
    const weekly = lastOk('weekly');
    const dh = hoursSince(daily);
    const wh = hoursSince(weekly);
    out.freshness = {
      lastGoodDaily: daily,
      lastGoodWeekly: weekly,
      dailyStale: dh == null || dh > 36,
      weeklyStale: wh == null || wh > 8 * 24,
    };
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
