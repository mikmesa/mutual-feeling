import { getStore } from '../../_server/engine';
import { publicEdit } from '../../_server/editLog';
import { json, fail, errorText } from '../../_server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/edits?n=100 -> the newest changes made through the site, without the truncated address.
export async function GET(request) {
  const n = Math.min(500, Math.max(1, Number(new URL(request.url).searchParams.get('n')) || 100));
  try {
    const edits = await getStore().listEdits(n);
    return json({ ok: true, edits: edits.map(publicEdit) });
  } catch (e) {
    return fail(502, 'The edit log could not be read just now: ' + errorText(e));
  }
}
