import { getStore } from '../../../_server/engine';
import { json, fail, errorText } from '../../../_server/http';
import { withEditLog } from '../../../_server/editLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function handleDELETE(request, context) {
  const params = await context.params;
  const id = String(params.id || '').trim();
  if (!/^[\w-]{1,64}$/.test(id)) return fail(400, 'The rule id is not valid.');
  try {
    const store = getStore();
    const found = (await store.listRules({ activeOnly: true })).find((r) => String(r.id) === id);
    if (!found) return fail(404, 'This rule was not found, or it was already removed.');
    await store.removeRule(found.id);
    return json({ ok: true, removed: id });
  } catch (e) {
    return fail(502, 'The rule could not be removed just now: ' + errorText(e));
  }
}

// Every call is recorded in the edit log (QA-22).
export const DELETE = withEditLog(handleDELETE, 'Removed an alert rule');
