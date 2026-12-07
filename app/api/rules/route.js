import { getStore } from '../../_server/engine';
import { json, fail, readBody, errorText } from '../../_server/http';
import { fundCodeSet, validateRule } from '../../_server/decision';
import { withEditLog } from '../../_server/editLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  const code = new URL(request.url).searchParams.get('scheme_code') || undefined;
  try {
    return json({ ok: true, rules: await getStore().listRules({ scheme_code: code, activeOnly: true }) });
  } catch (e) {
    return fail(500, errorText(e));
  }
}

// POST { scheme_code?, kind, params?, label? }. Without scheme_code the rule applies to every fund.
async function handlePOST(request) {
  const body = await readBody(request);
  if (!body) return fail(400, 'The request body must be JSON.');
  const checked = validateRule(body, await fundCodeSet());
  if (checked.error) return fail(400, checked.error);
  try {
    const saved = await getStore().addRule(checked.value);
    return json({ ok: true, rule: saved }, 201);
  } catch (e) {
    return fail(502, 'The rule could not be saved just now: ' + errorText(e));
  }
}

// Every call is recorded in the edit log (QA-22).
export const POST = withEditLog(handlePOST, 'Added an alert rule');
