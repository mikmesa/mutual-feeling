import { getStore } from '../../_server/engine';
import { json, fail, readBody, errorText } from '../../_server/http';
import { fundCodeSet, validateSignal } from '../../_server/decision';
import { withEditLog } from '../../_server/editLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('scheme_code') || undefined;
  const sector = url.searchParams.get('sector') || undefined;
  try {
    return json({
      ok: true,
      signals: await getStore().listSignals({ scheme_code: code, sector, limit: 200 }),
    });
  } catch (e) {
    return fail(500, errorText(e));
  }
}

// POST { scheme_code?, sector?, direction, note, signal_date, source_url?, confidence? }
// Entries made here are Meera's own: author is always "meera". AI items come only from the tagger.
async function handlePOST(request) {
  const body = await readBody(request);
  if (!body) return fail(400, 'The request body must be JSON.');
  const checked = validateSignal(body, await fundCodeSet());
  if (checked.error) return fail(400, checked.error);
  try {
    const saved = await getStore().addSignal(checked.value);
    return json({ ok: true, signal: saved }, 201);
  } catch (e) {
    return fail(502, 'The signal could not be saved just now: ' + errorText(e));
  }
}

// Every call is recorded in the edit log (QA-22).
export const POST = withEditLog(handlePOST, 'Added a signal');
