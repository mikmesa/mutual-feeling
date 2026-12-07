import { previewFund } from '../../_server/engine';
import { json, fail, errorText } from '../../_server/http';
import { cleanCode, CODE_MESSAGE, judgePreview } from '../../_server/funds';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// GET /api/preview?code=120716 -> what the fund is, its latest NAV and the benchmark it would be compared with.
export async function GET(request) {
  const code = cleanCode(new URL(request.url).searchParams.get('code'));
  if (!code) return fail(400, CODE_MESSAGE);
  try {
    const preview = await previewFund(code);
    const verdict = judgePreview(preview);
    return json({ ok: verdict.ok, message: verdict.message, warning: verdict.warning || null, preview });
  } catch (e) {
    return fail(502, 'The fund data could not be fetched just now: ' + errorText(e));
  }
}
