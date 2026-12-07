import { runJob } from '../../_server/engine';
import { json, fail, readBody, errorText } from '../../_server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const KINDS = ['daily', 'weekly', 'backfill'];

// Manual "run now" from the Funds page. POST { kind: 'daily' | 'weekly' | 'backfill' }.
export async function POST(request) {
  const body = await readBody(request);
  if (!body) return fail(400, 'The request body must be JSON.');
  if (!KINDS.includes(body.kind)) return fail(400, 'kind must be one of: daily, weekly, backfill.');
  try {
    // A manual weekly run does not message Telegram unless asked: Meera gets one message per Saturday.
    const result = await runJob(body.kind, { sendTelegram: body.sendTelegram === true });
    return json({ ok: !result.failed, kind: body.kind, result }, result.failed ? 502 : 200);
  } catch (e) {
    return fail(500, errorText(e));
  }
}
