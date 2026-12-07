import { getStore } from '../../_server/engine';
import { json, fail, readBody, errorText } from '../../_server/http';
import { fundCodeSet, validateDecision } from '../../_server/decision';
import { withEditLog } from '../../_server/editLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  const code = new URL(request.url).searchParams.get('scheme_code') || undefined;
  try {
    return json({ ok: true, decisions: await getStore().listDecisions({ scheme_code: code, limit: 100 }) });
  } catch (e) {
    return fail(500, errorText(e));
  }
}

// POST { scheme_code, action, reason, check_back_date? }. A decision always carries a reason.
async function handlePOST(request) {
  const body = await readBody(request);
  if (!body) return fail(400, 'The request body must be JSON.');
  const checked = validateDecision(body, await fundCodeSet());
  if (checked.error) return fail(400, checked.error);
  try {
    const saved = await getStore().addDecision(checked.value);
    return json({ ok: true, decision: saved }, 201);
  } catch (e) {
    return fail(502, 'The decision could not be saved just now: ' + errorText(e));
  }
}

// Every call is recorded in the edit log (QA-22).
export const POST = withEditLog(handlePOST, 'Recorded a decision');
