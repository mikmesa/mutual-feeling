import { getStore } from '../../../_server/engine';
import { json, fail, readBody, errorText } from '../../../_server/http';
import { withEditLog } from '../../../_server/editLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// PATCH { confirmed: true } confirms an AI-read item. Nothing else can be changed from here.
async function handlePATCH(request, context) {
  const params = await context.params;
  const id = String(params.id || '').trim();
  if (!/^[\w-]{1,64}$/.test(id)) return fail(400, 'The signal id is not valid.');
  const body = await readBody(request);
  if (!body) return fail(400, 'The request body must be JSON.');
  if (body.confirmed !== true) return fail(400, 'Send { "confirmed": true } to confirm this item.');
  try {
    const store = getStore();
    const found = (await store.listSignals({ limit: 1000 })).find((s) => String(s.id) === id);
    if (!found) return fail(404, 'This signal was not found.');
    const saved = await store.updateSignal(found.id, { confirmed: true });
    return json({ ok: true, signal: saved || { ...found, confirmed: true } });
  } catch (e) {
    return fail(502, 'The signal could not be updated just now: ' + errorText(e));
  }
}

// Every call is recorded in the edit log (QA-22).
export const PATCH = withEditLog(handlePATCH, (b) =>
  b.confirmed === true ? 'Confirmed a signal' : 'Changed a signal',
);
