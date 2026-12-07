// Smoke test for the web app: starts the production Next.js server on the sample data (DEMO_FIXTURE=1, memory
// store, no network) and checks every page and API route once: auth, validation 400s and the cron secret.
// Builds first if there is no .next build yet.
import test from 'node:test';
import assert from 'node:assert';
import { spawn, execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { ChildProcess } from 'child_process';
import { dig, json, must } from './helpers';
import { parseJson } from '../lib/schemas';
import { z } from 'zod';
import { text } from '../lib/guards';

// Response bodies, typed only as far as these checks read them.
const fundList = z.looseObject({ funds: z.array(z.looseObject({ code: z.unknown() })) });
const healthBody = z.looseObject({
  backend: z.unknown(),
  latestReport: z.looseObject({ weekEnding: z.unknown() }),
  env: z.record(z.string(), z.unknown()),
});
const swpBody = z.looseObject({
  cases: z.array(z.looseObject({ annualReturnPct: z.number(), months_lasted: z.number().nullable() })),
  illustration: z.unknown(),
});

const PORT = 3600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const CRON = 'smoke-cron-456';
let server: ChildProcess | undefined;

// Everything that could reach a real service is blanked, not deleted: Next.js would otherwise load .env.
const BLANK = [
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
  'NEWS_API_KEY',
  'NEWS_API_PROVIDER',
  'GOOGLE_GEMINI_KEY',
  'GOOGLE_GEMINI_KEY_2',
  'GOOGLE_GEMINI_KEY_3',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'APP_PASSCODE',
];

async function waitUp(): Promise<void> {
  for (let i = 0; i < 300; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.status < 500) return;
    } catch (_) {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

test.before(async () => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(PORT),
    DEMO_FIXTURE: '1',
    CRON_SECRET: CRON,
  };
  for (const k of BLANK) env[k] = '';
  const root = path.join(__dirname, '..');
  if (!fs.existsSync(path.join(root, '.next', 'BUILD_ID')))
    execFileSync('npx', ['next', 'build'], { cwd: root, env, stdio: 'ignore' });
  server = spawn('npx', ['next', 'start', '-p', String(PORT)], { cwd: root, env, stdio: 'ignore' });
  await waitUp();
});
test.after(() => {
  server?.kill();
});

const get = (p: string, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(BASE + p, { headers, redirect: 'manual' });
const send = (
  method: string,
  p: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> =>
  fetch(BASE + p, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    redirect: 'manual',
  });

test('report page renders on the server with five fund cards and the footer', async () => {
  const r = await get('/');
  const html = await r.text();
  assert.strictEqual(r.status, 200);
  assert.match(html, /data-testid="what-changed"/);
  assert.strictEqual((html.match(/data-testid="what-changed-item"/g) ?? []).length, 2);
  assert.match(html, /data-testid="report-label"[^>]*>One fund worth watching</);
  assert.strictEqual((html.match(/data-testid="fund-card"/g) ?? []).length, 5);
  assert.strictEqual((html.match(/data-testid="fund-sentence"/g) ?? []).length, 15);
  assert.match(html, /This is a plain-language summary of public data, not investment advice\./);
  assert.match(html, /data-testid="caveat-item"/);
  assert.ok(!html.includes(CRON), 'no secret in the page');
});

test('report page: pointer links, two headlines under the market line, short headings', async () => {
  const html = await (await get('/')).text();
  assert.match(
    html,
    /data-testid="report-pointer-text"[^>]*>Open the report to check what this data cannot see: exposure, blind spots, your own signals\.</,
  );
  for (const key of ['exposure', 'signals', 'decide'])
    assert.match(
      html,
      new RegExp(
        `href="/${key}"[^>]*data-testid="pointer-link-${key}"|data-testid="pointer-link-${key}"[^>]*href="/${key}"`,
      ),
    );
  // Two headlines at most, labelled, after the market strip and before the funds.
  assert.strictEqual((html.match(/data-testid="market-headline-item"/g) ?? []).length, 2);
  const at = (needle: string): number => html.indexOf(needle);
  assert.ok(at('data-testid="market-strip"') < at('Headlines this week'));
  assert.ok(at('Headlines this week') < at('data-testid="fund-cards"'));
  assert.ok(
    at('Headlines this week') > 0 &&
      !/caused by|because of/.test(html.slice(at('Headlines this week'), at('data-testid="fund-cards"'))),
  );
  // The pointer is never inside a fund's three sentences.
  const sentences = [...html.matchAll(/data-testid="fund-sentence"[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.strictEqual(sentences.length, 15);
  assert.ok(!sentences.some((x) => x?.includes('Open the report')));
  const headings = [...html.matchAll(/data-testid="fund-name"[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.strictEqual(headings.length, 5);
  for (const h of headings) assert.ok(must(h).length <= 40, String(h));
});

test('history, about and not-found pages render', async () => {
  const h = await (await get('/history')).text();
  assert.strictEqual((h.match(/data-testid="history-table"/g) ?? []).length, 5);
  assert.strictEqual((h.match(/data-testid="history-row"/g) ?? []).length, 60);
  assert.match(h, /data-testid="history-sparkline"/);
  assert.match(await (await get('/about')).text(), /Market, segment or this fund/);
  const nf = await get('/no-such-page');
  assert.strictEqual(nf.status, 404);
});

// Sample-data mode (DEMO_FIXTURE=1, no APP_PASSCODE) runs with sign-in off; production requires APP_PASSCODE.
test('funds page opens in sample mode and lists the five funds', async () => {
  const html = await (await get('/funds')).text();
  assert.ok(!html.includes('passcode'), 'no passcode form');
  assert.strictEqual((html.match(/data-testid="funds-row"/g) ?? []).length, 5);
  // In sample mode the sign-in route just redirects home without setting a cookie.
  const login = await send('POST', '/api/login', {});
  assert.strictEqual(login.status, 303, 'sign-in redirects in sample mode');
  assert.ok(!login.headers.get('set-cookie'), 'sign-in sets no cookie when sign-in is off');
});

test('/api/funds: reads and writes are open, bad input is a 400', async () => {
  const list = fundList.parse(await json(await get('/api/funds')));
  assert.strictEqual(list.funds.length, 5);

  assert.strictEqual((await send('POST', '/api/funds', { code: '12ab' })).status, 400);
  assert.strictEqual((await send('POST', '/api/funds', '{not json')).status, 400);
  assert.strictEqual((await send('POST', '/api/funds', { code: '120716', monthlySip: 'lots' })).status, 400);
  assert.strictEqual((await send('POST', '/api/funds', { code: '120716' })).status, 409);
  assert.strictEqual((await send('DELETE', '/api/funds?code=x', undefined)).status, 400);
  assert.strictEqual((await send('DELETE', '/api/funds?code=999999', undefined)).status, 404);
  const bm = await send('POST', '/api/funds', { code: '120716', update: true, benchmarkLabel: 'Nifty 50' });
  assert.strictEqual(bm.status, 400, 'a benchmark override needs an index fund code');

  const idcw = await send('POST', '/api/funds', { code: '199999' });
  assert.strictEqual(idcw.status, 400);
  assert.match(text(dig(await json(idcw), 'error')), /IDCW/);
});

test('/api/funds add, update and remove round trip', async () => {
  const add = await send('POST', '/api/funds', { code: '122639', monthlySip: '4000' });
  assert.strictEqual(add.status, 201);
  assert.strictEqual(dig(await json(add), 'fund', 'monthlySip'), 4000);
  const upd = await send('POST', '/api/funds', {
    code: '122639',
    update: true,
    monthlySip: 6000,
    benchmarkLabel: 'Nifty 500',
    benchmarkRef: '147625',
  });
  const fund = dig(await json(upd), 'fund');
  assert.strictEqual(dig(fund, 'monthlySip'), 6000);
  assert.strictEqual(dig(fund, 'benchmarkOverride'), true);
  const del = await send('DELETE', '/api/funds?code=122639', undefined);
  assert.strictEqual(del.status, 200);
  const list = fundList.parse(await json(await get('/api/funds')));
  assert.ok(!list.funds.some((f) => f.code === '122639'));
});

test('/api/preview: validation and the IDCW message', async () => {
  assert.strictEqual((await get('/api/preview?code=abc')).status, 400);
  const good = await json(await get('/api/preview?code=120716'));
  assert.strictEqual(dig(good, 'ok'), true);
  assert.match(text(dig(good, 'preview', 'name')), /UTI Nifty 50/);
  const bad = await json(await get('/api/preview?code=199999'));
  assert.strictEqual(dig(bad, 'ok'), false);
  assert.match(text(dig(bad, 'message')), /Growth version/);
});

test('cron routes need the bearer secret', async () => {
  for (const p of ['/api/cron/daily', '/api/cron/weekly']) {
    assert.strictEqual((await get(p)).status, 401, p);
    assert.strictEqual((await get(p, { authorization: 'Bearer wrong' })).status, 401, p);
    const ok = await get(p, { authorization: `Bearer ${CRON}` });
    assert.strictEqual(ok.status, 200, p);
    assert.strictEqual(dig(await json(ok), 'result', 'demo'), true);
  }
});

test('/api/run: kind validated', async () => {
  assert.strictEqual((await send('POST', '/api/run', { kind: 'monthly' })).status, 400);
  assert.strictEqual((await send('POST', '/api/run', 'nope')).status, 400);
  const ok = await send('POST', '/api/run', { kind: 'backfill' });
  assert.strictEqual(ok.status, 200);
});

test('/api/health reports env presence as booleans only', async () => {
  const r = await get('/api/health');
  const text = await r.text();
  const h = healthBody.parse(parseJson(text));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(h.backend, 'memory');
  assert.strictEqual(h.latestReport.weekEnding, '2026-10-10');
  assert.ok(!('ADMIN_PASSCODE' in h.env));
  assert.strictEqual(h.env.DATABASE_URL, false);
  for (const v of Object.values(h.env)) assert.strictEqual(typeof v, 'boolean');
  assert.ok(!text.includes(CRON));
});

// ---------------------------------------------------------------- decision support

const NEW_PAGES = ['/exposure', '/signals', '/decide', '/decide/120716', '/swp'];

test('decision pages render with the not-advice banner, nav links and no buy or sell wording', async () => {
  for (const p of NEW_PAGES) {
    const r = await get(p);
    const html = await r.text();
    assert.strictEqual(r.status, 200, p);
    assert.match(html, /data-testid="advice-banner"/, p);
    assert.match(html, /data-testid="nav-exposure"/, p);
    assert.match(html, /data-testid="nav-swp"/, p);
    const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
    assert.ok(!/\b(buy|sell|buying|selling)\b/i.test(text), `${p} says buy or sell`);
    assert.ok(!/[—–]/.test(text.replace(/&[a-z]+;/g, '')), `${p} has a dash character`);
    assert.ok(!html.includes(CRON), `${p} leaks a secret`);
  }
  // The loading skeleton streams first, so the status is already 200; the body carries Next's not-found
  // marker (NEXT_HTTP_ERROR_FALLBACK;404 since Next 15).
  for (const p of ['/decide/999999', '/decide/abc']) {
    const nf = await (await get(p)).text();
    assert.match(nf, /NEXT_HTTP_ERROR_FALLBACK;404/, p);
    assert.ok(!nf.includes('data-testid="fund-decision-page"'), p);
  }
});

test('exposure page starts empty, never invents figures', async () => {
  const html = await (await get('/exposure')).text();
  assert.match(html, /data-testid="exposure-empty"/);
  assert.match(html, /No exposure loaded/);
  assert.ok(!html.includes('data-testid="exposure-sector-row"'));
});

test('decide index lists the five funds', async () => {
  const html = await (await get('/decide')).text();
  assert.strictEqual((html.match(/data-testid="decide-row"/g) ?? []).length, 5);
  assert.match(html, /No rules written yet/);
  assert.match(html, /No decision recorded yet/);
});

test('/api/signals: validation, then a site entry shows in the feed and on the fund page', async () => {
  const day = new Date().toISOString().slice(0, 10);
  const ok = {
    scheme_code: '120716',
    direction: 'down',
    note: 'Manager spoke of cash calls',
    signal_date: day,
  };
  const bad = async (patch: Record<string, unknown>, re: RegExp): Promise<void> => {
    const r = await send('POST', '/api/signals', { ...ok, ...patch });
    assert.strictEqual(r.status, 400, JSON.stringify(patch));
    assert.match(text(dig(await json(r), 'error')), re);
  };
  await bad({ note: '   ' }, /note/i);
  await bad({ direction: 'sideways' }, /direction/i);
  await bad({ signal_date: '12-10-2026' }, /date/i);
  await bad({ scheme_code: '', sector: '' }, /fund or type a sector/i);
  await bad({ scheme_code: '555555' }, /not on the list/i);
  await bad({ confidence: 'certain' }, /confidence/i);
  await bad({ source_url: 'javascript:alert(1)' }, /http/i);
  assert.strictEqual((await send('POST', '/api/signals', '{nope')).status, 400);

  const add = await send('POST', '/api/signals', { ...ok, source_url: 'https://example.com/n' });
  assert.strictEqual(add.status, 201);
  const sig = dig(await json(add), 'signal');
  assert.strictEqual(dig(sig, 'author'), 'meera');
  const sigId = text(dig(sig, 'id'));
  const feed = await (await get('/signals')).text();
  assert.match(feed, /data-testid="signal-label"[^>]*>Added on the site</);
  assert.match(feed, /Manager spoke of cash calls/);
  const filtered = await (await get('/signals?fund=127042')).text();
  assert.match(filtered, /data-testid="signal-empty"/);
  const fundPage = await (await get('/decide/120716')).text();
  assert.match(fundPage, /data-testid="fund-signal"/);

  assert.strictEqual((await send('PATCH', `/api/signals/${sigId}`, { confirmed: false })).status, 400);
  assert.strictEqual((await send('PATCH', '/api/signals/99999', { confirmed: true })).status, 404);
  assert.strictEqual((await send('PATCH', `/api/signals/${sigId}`, { confirmed: true })).status, 200);
});

test('/api/decisions: a reason is required; the last decision shows on the fund page', async () => {
  const ok = { scheme_code: '120716', action: 'watch', reason: 'Gap to similar funds is widening' };
  const no = async (patch: Record<string, unknown>, re: RegExp): Promise<void> => {
    const r = await send('POST', '/api/decisions', { ...ok, ...patch });
    assert.strictEqual(r.status, 400, JSON.stringify(patch));
    assert.match(text(dig(await json(r), 'error')), re);
  };
  await no({ reason: '' }, /reason/i);
  await no({ reason: '   ' }, /reason/i);
  await no({ action: 'buy' }, /continue, watch, reduce, exit/);
  await no({ scheme_code: 'x' }, /scheme code/i);
  await no({ scheme_code: '555555' }, /not on the list/i);
  await no({ check_back_date: 'next week' }, /check-back/i);
  const saved = await send('POST', '/api/decisions', { ...ok, check_back_date: '2027-01-15' });
  assert.strictEqual(saved.status, 201);
  const html = await (await get('/decide/120716')).text();
  assert.match(html, /data-testid="last-decision"/);
  assert.match(html, /Gap to similar funds is widening/);
  assert.match(html, /data-testid="decision-outcome"/);
  const idx = await (await get('/decide')).text();
  assert.match(idx, /Last decision: Keep watching/);
});

test('/api/rules: validation, add, fires or not with reasons, remove', async () => {
  const no = async (b: Record<string, unknown>, re: RegExp): Promise<void> => {
    const r = await send('POST', '/api/rules', b);
    assert.strictEqual(r.status, 400, JSON.stringify(b));
    assert.match(text(dig(await json(r), 'error')), re);
  };
  await no({ kind: 'sell_when_down' }, /rule/i);
  await no({ kind: 'behind_peers_weeks', params: { weeks: 4, threshold: 9 } }, /threshold/);
  await no({ kind: 'ytd_gap_below', params: { points: 5 } }, /points/);
  await no({ kind: 'ytd_gap_below', scheme_code: '555555' }, /not on the list/i);
  const add = await send('POST', '/api/rules', {
    kind: 'behind_peers_weeks',
    scheme_code: '120716',
    params: { weeks: 4, threshold: 1 },
  });
  assert.strictEqual(add.status, 201);
  const rule = dig(await json(add), 'rule');
  const html = await (await get('/decide/120716')).text();
  assert.match(html, /data-testid="rule-item"/);
  assert.match(html, /data-testid="rule-reason"/);
  assert.strictEqual((await send('DELETE', '/api/rules/99999', undefined)).status, 404);
  assert.strictEqual((await send('DELETE', `/api/rules/${text(dig(rule, 'id'))}`, undefined)).status, 200);
  assert.ok(!(await (await get('/decide/120716')).text()).includes('data-testid="rule-item"'));
});

test('/api/exposure/import: bad files are rejected whole, good CSV shows dated, badged figures', async () => {
  const day = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
  const head = 'scheme_code,as_of,kind,name,sector,weight,source_url\n';
  const imp = (csv: string): Promise<Response> => send('POST', '/api/exposure/import', { csv });
  assert.strictEqual((await imp('')).status, 400);
  const nodate = await imp(head + '120716,,sector,Financials,,30,https://example.com/a\n');
  assert.strictEqual(nodate.status, 400);
  assert.match(JSON.stringify(await json(nodate)), /as_of/);
  assert.strictEqual((await imp(head + `120716,${day},sector,Financials,,,\n`)).status, 400);
  assert.strictEqual((await imp(head + `555555,${day},sector,Financials,,30,\n`)).status, 400);
  assert.ok(
    !(await (await get('/exposure')).text()).includes('exposure-sector-row'),
    'nothing saved on a bad file',
  );

  const csv =
    head +
    `120716,${day},sector,Financials,,35,https://example.com/uti\n` +
    `127042,${day},sector,Financials,,20,https://example.com/mo\n` +
    `120716,${day},holding,HDFC Bank,Financials,9,https://example.com/uti\n` +
    `127042,${day},holding,HDFC Bank,Financials,6,https://example.com/mo\n`;
  const ok = await imp(csv);
  assert.strictEqual(ok.status, 201);
  const html = await (await get('/exposure')).text();
  assert.ok(!html.includes('data-testid="exposure-empty"'));
  assert.match(html, /data-testid="exposure-sector-row"/);
  assert.match(html, /data-testid="staleness-badge" data-level="fresh"/);
  assert.match(html, /data-testid="exposure-overlap-row"/);
  assert.match(html, /HDFC Bank/);
  assert.strictEqual((await get('/api/signals')).status, 200);
  const fund = await (await get('/decide/120716')).text();
  assert.match(fund, /data-testid="fund-exposure"/);
});

test('/api/swp: validation and three cases from typed numbers', async () => {
  const input = { corpus: 5000000, monthly: 30000, years: 20, returns: [4, 8, 12] };
  for (const patch of [
    { corpus: 0 },
    { corpus: 'lots' },
    { monthly: -1 },
    { years: 0 },
    { returns: [4, 8] },
    { returns: [4, 8, 'x'] },
  ]) {
    const r = await send('POST', '/api/swp', { ...input, ...patch });
    assert.strictEqual(r.status, 400, JSON.stringify(patch));
  }
  assert.strictEqual((await send('POST', '/api/swp', 'nope')).status, 400);
  const r = await send('POST', '/api/swp', input);
  assert.strictEqual(r.status, 200);
  const d = swpBody.parse(await json(r));
  assert.strictEqual(d.cases.length, 3);
  assert.deepStrictEqual(
    d.cases.map((c) => c.annualReturnPct),
    [4, 8, 12],
  );
  assert.strictEqual(d.illustration, true);
  assert.ok(
    (must(d.cases[0]).months_lasted ?? 0) < (must(d.cases[1]).months_lasted ?? 0) ||
      must(d.cases[1]).months_lasted === null,
  );
});
