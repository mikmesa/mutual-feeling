import { runJob } from '../../../_server/engine';
import { requestIsCron } from '../../../_server/auth';
import { json, fail, errorText } from '../../../_server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

// Vercel Cron, 02:30 UTC Saturday (08:00 IST): weekly snapshots, the Saturday report and the Telegram message.
async function handle(request) {
  if (!requestIsCron(request)) return fail(401, 'Missing or wrong cron secret.');
  try {
    const result = await runJob('weekly', { sendTelegram: true });
    // A failed run answers 500 so it shows as an error in the Vercel cron log.
    return json({ ok: !result.failed, result }, result.failed ? 500 : 200);
  } catch (e) {
    return fail(500, errorText(e));
  }
}

export const GET = handle;
export const POST = handle;
