// Route security: every file under app/api is discovered from the filesystem. Each exported HTTP method must
// be in exactly one of PUBLIC, OPEN_WRITES or CRON_ROUTES below. A new route or method fails this test until someone
// classifies it. The app has no login, so reads and writes are public; CRON must answer 401 without the
// secret. Boots the production server on sample data with every outbound credential blanked.
import test from 'node:test';
import assert from 'node:assert';
import { spawn, execFileSync } from 'child_process';
import type { ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const API = path.join(ROOT, 'app', 'api');
const PORT = 4100 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const CRON = 'sec-cron-456';

// Public reads. The fund list and notes are not secret.
const PUBLIC = new Set([
  'GET /api/health',
  'GET /api/funds',
  'GET /api/signals',
  'GET /api/decisions',
  'GET /api/rules',
  'GET /api/edits',
]);
// Public writes: open to anyone with the link, by the owner's decision (no login in this app). Listed so a
// new write route still has to be classified on purpose.
const OPEN_WRITES = new Set([
  'POST /api/swp',
  'POST /api/funds',
  'DELETE /api/funds',
  'GET /api/preview',
  'POST /api/run',
  'POST /api/signals',
  'PATCH /api/signals/[id]',
  'POST /api/decisions',
  'POST /api/rules',
  'DELETE /api/rules/[id]',
  'POST /api/exposure/import',
  // Sign-in and sign-out (Mutual Feeling). Open by design; they set or clear the owner session cookie.
  'POST /api/login',
  'POST /api/logout',
]);
// Authenticated by the CRON_SECRET bearer token.
const CRON_ROUTES = new Set([
  'GET /api/cron/daily',
  'POST /api/cron/daily',
  'GET /api/cron/weekly',
  'POST /api/cron/weekly',
]);

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/^route\.(js|ts|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

function discover(): string[] {
  const found: string[] = [];
  for (const file of walk(API)) {
    const src = fs.readFileSync(file, 'utf8');
    const route = path.posix.join('/api', path.dirname(path.relative(API, file)).split(path.sep).join('/'));
    const methods = new Set<string>();
    for (const m of METHODS) {
      const fn = new RegExp(`export\\s+(async\\s+)?function\\s+${m}\\b`);
      const cn = new RegExp(`export\\s+const\\s+${m}\\b`);
      const re = new RegExp(`export\\s*\\{[^}]*\\b${m}\\b[^}]*\\}`);
      if (fn.test(src) || cn.test(src) || re.test(src)) methods.add(m);
    }
    for (const m of methods) found.push(`${m} ${route}`);
  }
  return found.sort();
}

const concrete = (r: string): string => r.replace(/\[[^\]]+\]/g, '1');

test('route inventory: every API route and method is classified', () => {
  const found = discover();
  assert.ok(found.length >= 15, 'discovery found the routes');
  const known = new Set([...PUBLIC, ...OPEN_WRITES, ...CRON_ROUTES]);
  const unclassified = found.filter((r) => !known.has(r));
  assert.deepStrictEqual(
    unclassified,
    [],
    `Unclassified route(s): decide public, open write or cron in test/security/routes.test.ts`,
  );
  const stale = [...known].filter((r) => !found.includes(r));
  assert.deepStrictEqual(stale, [], 'Allowlist entries for routes that no longer exist');
  const all = [...PUBLIC, ...OPEN_WRITES, ...CRON_ROUTES];
  assert.strictEqual(new Set(all).size, all.length, 'a route is in more than one list');
  assert.deepStrictEqual(
    [...PUBLIC].filter((r) => !r.startsWith('GET ')),
    [],
    'PUBLIC holds reads only; writes go in OPEN_WRITES',
  );
});

let server: ChildProcess | undefined;
test.before(async () => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(PORT),
    DEMO_FIXTURE: '1',
    CRON_SECRET: CRON,
  };
  for (const k of [
    'DATABASE_URL',
    'DATABASE_URL_UNPOOLED',
    'NEWS_API_KEY',
    'NEWS_API_PROVIDER',
    'FINLIGHT_API_KEY',
    'GOOGLE_GEMINI_KEY',
    'GOOGLE_GEMINI_KEY_2',
    'GOOGLE_GEMINI_KEY_3',
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_CHAT_ID',
    'APP_PASSCODE',
  ])
    env[k] = '';
  if (!fs.existsSync(path.join(ROOT, '.next', 'BUILD_ID')))
    execFileSync('npx', ['next', 'build'], { cwd: ROOT, env, stdio: 'ignore' });
  server = spawn('npx', ['next', 'start', '-p', String(PORT)], { cwd: ROOT, env, stdio: 'ignore' });
  for (let i = 0; i < 300; i++) {
    try {
      if ((await fetch(BASE + '/api/health')).status < 500) return;
    } catch (_) {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
test.after(() => {
  server?.kill();
});

const call = (
  method: string,
  route: string,
  headers: Record<string, string> = {},
  body = '{}',
): Promise<Response> =>
  fetch(BASE + concrete(route), {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
    redirect: 'manual',
  });

test('cron routes answer 401 without the secret or with a wrong one', async () => {
  for (const r of CRON_ROUTES) {
    const [m = '', route = ''] = r.split(' ');
    const variants: Record<string, string>[] = [
      {},
      { authorization: 'Bearer wrong' },
      { authorization: CRON },
    ];
    for (const headers of variants)
      assert.strictEqual(
        (await call(m, route, headers)).status,
        401,
        `${r} ${Object.keys(headers).join(',')}`,
      );
  }
});

test('public routes stay open, no route sets a cookie, and health leaks no secret', async () => {
  assert.strictEqual((await call('GET', '/api/health')).status, 200);
  assert.strictEqual((await call('GET', '/api/funds')).status, 200);
  // Only the sign-in and sign-out routes may touch the session cookie (sign-out clears it).
  const SESSION_ROUTES = new Set(['POST /api/login', 'POST /api/logout']);
  for (const r of discover().filter((x) => !CRON_ROUTES.has(x) && !SESSION_ROUTES.has(x))) {
    const [m = '', route = ''] = r.split(' ');
    assert.ok(!(await call(m, route)).headers.get('set-cookie'), `${r} sets a cookie`);
  }
  const text = await (await call('GET', '/api/health')).text();
  assert.ok(!text.includes(CRON), 'health leaks no secret');
});

// Fail closed: a production start with no cron secret must not leave the cron routes open.
test('production start without CRON_SECRET refuses cron calls', async () => {
  const port = PORT + 400;
  const drop = ['CRON_SECRET', 'DEMO_FIXTURE', 'DATABASE_URL', 'DATABASE_URL_UNPOOLED'];
  const kept = Object.entries(process.env).filter(([k]) => !drop.includes(k));
  const env: NodeJS.ProcessEnv = { ...Object.fromEntries(kept), PORT: String(port), NODE_ENV: 'production' };
  const srv = spawn('npx', ['next', 'start', '-p', String(port)], { cwd: ROOT, env, stdio: 'ignore' });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`${base}/api/health`);
        if (r.ok) break;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    const cron = await fetch(`${base}/api/cron/weekly`);
    assert.equal(cron.status, 401);
  } finally {
    srv.kill('SIGTERM');
  }
});
