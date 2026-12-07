import { getStore } from '../../../_server/engine';
import { json, fail, errorText } from '../../../_server/http';
import { fundCodeSet, parseExposureCsv } from '../../../_server/decision';
import { withEditLog } from '../../../_server/editLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BYTES = 500000;
const MAX_ROWS = 5000;

// POST { csv: "..." } as JSON, or the CSV itself with content-type text/csv.
// Columns: scheme_code,as_of,kind,name,sector,weight,source_url. All or nothing: one bad line rejects the file,
// so a missing date or weight is never guessed.
async function handlePOST(request) {
  const type = request.headers.get('content-type') || '';
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return fail(400, 'The file is too large (500 KB at most).');
  let csv = raw;
  if (type.includes('json')) {
    try {
      const b = JSON.parse(raw || '{}');
      csv = b && typeof b.csv === 'string' ? b.csv : '';
    } catch (_) {
      return fail(400, 'The request body must be JSON with a "csv" field, or plain CSV text.');
    }
  }
  if (!csv.trim()) return fail(400, 'Paste the CSV text first. It needs a header row and at least one line.');

  let parsed;
  try {
    parsed = parseExposureCsv(csv);
  } catch (e) {
    return fail(400, 'The CSV could not be read: ' + errorText(e));
  }
  const rows = (parsed && parsed.rows) || [];
  const errors = ((parsed && parsed.errors) || []).map((e) =>
    typeof e === 'string' ? e : `${e.line ? `Line ${e.line}: ` : ''}${e.message || String(e)}`,
  );
  const codes = await fundCodeSet();
  for (const r of rows) {
    if (!codes.has(String(r.scheme_code)))
      errors.push(`Scheme ${r.scheme_code} is not on your fund list (name: ${r.name}).`);
  }
  if (errors.length)
    return fail(400, `Nothing was imported. ${errors.length} problem(s) in the file.`, {
      errors: errors.slice(0, 20),
    });
  if (!rows.length) return fail(400, 'The CSV has no data lines.');
  if (rows.length > MAX_ROWS) return fail(400, `Too many lines (${MAX_ROWS} at most).`);
  try {
    await getStore().upsertExposure(rows);
    return json({ ok: true, imported: rows.length }, 201);
  } catch (e) {
    return fail(400, 'The exposure could not be saved: ' + errorText(e));
  }
}

// Every call is recorded in the edit log (QA-22).
export const POST = withEditLog(handlePOST, 'Imported exposure data');
