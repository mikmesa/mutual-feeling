import { json, fail, readBody } from '../../_server/http';
import { swpCases, validateSwp } from '../../_server/decision';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// POST { corpus, monthly, years, returns?: [a, b, c] } -> three illustrations. Nothing is stored,
// Every number comes from the request.
export async function POST(request) {
  const body = await readBody(request);
  if (!body) return fail(400, 'The request body must be JSON.');
  const checked = validateSwp(body);
  if (checked.error) return fail(400, checked.error);
  try {
    const cases = swpCases(checked.value.input, checked.value.returns);
    return json({
      ok: true,
      illustration: true,
      note: 'An illustration from the numbers you typed. It is not a forecast and returns are never guaranteed.',
      input: checked.value.input,
      cases,
    });
  } catch (e) {
    return fail(400, 'The numbers could not be worked out: ' + ((e && e.message) || String(e)));
  }
}
