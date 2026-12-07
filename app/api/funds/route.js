import { getStore, normFund, previewFund } from '../../_server/engine';
import { json, fail, readBody, errorText } from '../../_server/http';
import { cleanCode, CODE_MESSAGE, judgePreview, listFundsView, sipFrom } from '../../_server/funds';
import { withEditLog } from '../../_server/editLog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    return json({ ok: true, funds: await listFundsView() });
  } catch (e) {
    return fail(500, errorText(e));
  }
}

// Benchmark override from the form: a name plus the scheme code of an index fund that tracks it.
// Convention shared with the engine: benchmark_label/kind/ref are set on a fund row only when Meera chose
// the benchmark by hand. Left empty, the engine picks the benchmark from the fund's category each week.
function benchmarkFields(body) {
  if (body.clearBenchmark === true || body.clearBenchmark === '1') {
    return { benchmark_label: null, benchmark_kind: null, benchmark_ref: null };
  }
  const label = typeof body.benchmarkLabel === 'string' ? body.benchmarkLabel.trim() : '';
  const ref = typeof body.benchmarkRef === 'string' ? body.benchmarkRef.trim() : '';
  if (!label && !ref) return {};
  if (label.length > 80) return { error: 'The benchmark name is too long (80 characters at most).' };
  if (!label) return { error: 'Give the benchmark a name, for example Nifty 50.' };
  if (!ref || !cleanCode(ref)) {
    return {
      error:
        'Also give the scheme code of an index fund that tracks this benchmark (Direct, Growth), so its returns can be measured.',
    };
  }
  return { benchmark_label: label, benchmark_kind: 'index_fund_nav', benchmark_ref: ref };
}

// POST { code, monthlySip?, benchmarkLabel?, benchmarkRef?, clearBenchmark?, update? }
// Without `update` it adds a fund: the code is checked live (Growth option only) before it is saved.
// With `update: true` it changes the SIP amount or benchmark of a fund already on the list.
async function handlePOST(request) {
  const body = await readBody(request);
  if (!body) return fail(400, 'The request body must be JSON.');
  const code = cleanCode(body.code);
  if (!code) return fail(400, CODE_MESSAGE);
  const sip = sipFrom(body.monthlySip);
  if (sip === null) return fail(400, 'The monthly SIP must be an amount in rupees, for example 5000.');
  const bm = benchmarkFields(body);
  if (bm.error) return fail(400, bm.error);

  try {
    const store = getStore();
    const existing = await store.getFund(code);
    const isUpdate = body.update === true || body.update === '1';
    if (isUpdate) {
      if (!existing) return fail(404, 'This fund is not on the list.');
      const next = { ...existing, ...bm, scheme_code: code };
      if (sip !== undefined) next.monthly_sip = sip;
      const saved = await store.upsertFund(next);
      return json({ ok: true, fund: normFund(saved || next) });
    }
    if (existing && existing.active !== false) return fail(409, 'This fund is already on the list.');

    const preview = await previewFund(code);
    const verdict = judgePreview(preview);
    if (!verdict.ok) return fail(400, verdict.message, { preview });

    const fund = {
      scheme_code: code,
      name: preview.name,
      category: preview.category,
      canonical_category: preview.canonicalCategory,
      plan: preview.plan,
      benchmark_label: null,
      benchmark_kind: null,
      benchmark_ref: null,
      ...bm,
      monthly_sip: sip === undefined ? null : sip,
      amc: preview.amc || preview.fundHouse || null,
      option: preview.option || 'Growth',
      active: true,
      removed_at: null,
      // A removed fund that is added again keeps its original added date and all its history.
      added_at: existing?.added_at || new Date().toISOString(),
    };
    const saved = await store.upsertFund(fund);
    return json({ ok: true, reactivated: Boolean(existing), fund: normFund(saved || fund) }, 201);
  } catch (e) {
    return fail(502, 'The fund could not be saved just now: ' + errorText(e));
  }
}

async function handleDELETE(request) {
  const url = new URL(request.url);
  let raw = url.searchParams.get('code');
  if (!raw) {
    const body = await readBody(request);
    raw = body && body.code;
  }
  const code = cleanCode(raw);
  if (!code) return fail(400, CODE_MESSAGE);
  try {
    const store = getStore();
    if (!(await store.getFund(code))) return fail(404, 'This fund is not on the list.');
    await store.removeFund(code);
    return json({ ok: true, removed: code });
  } catch (e) {
    return fail(502, 'The fund could not be removed just now: ' + errorText(e));
  }
}

// Every call is recorded in the edit log (QA-22).
export const POST = withEditLog(handlePOST, (b) => (b.update ? 'Changed fund settings' : 'Added a fund'));

// Every call is recorded in the edit log (QA-22).
export const DELETE = withEditLog(handleDELETE, 'Removed a fund');
