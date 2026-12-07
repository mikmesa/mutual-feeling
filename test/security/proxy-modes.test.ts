// QA-18: the proxy's three access modes, exercised on real NextRequest objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { proxy } from '../../proxy.js';

const req = (method: string, path: string, origin?: string): NextRequest =>
  new NextRequest(`https://mf.test${path}`, {
    method,
    headers: origin ? { origin } : {},
  });

async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved = { APP_PASSCODE: process.env.APP_PASSCODE, PUBLIC_READS: process.env.PUBLIC_READS };
  Object.assign(process.env, env);
  for (const [k, v] of Object.entries(env)) if (v === undefined) Reflect.deleteProperty(process.env, k);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) Reflect.deleteProperty(process.env, k);
      else process.env[k] = v;
  }
}

test('open mode: reads and same-site writes pass, cross-site writes are refused', async () => {
  await withEnv({ APP_PASSCODE: undefined, PUBLIC_READS: undefined }, async () => {
    assert.equal((await proxy(req('GET', '/'))).status, 200);
    assert.equal((await proxy(req('POST', '/api/funds', 'https://mf.test'))).status, 200);
    assert.equal((await proxy(req('POST', '/api/funds', 'https://evil.test'))).status, 403);
    // QA-19: the browser's host matches the Host header even when nextUrl was normalised.
    const r = new NextRequest('http://localhost:3777/api/funds', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:3777', host: '127.0.0.1:3777' },
    });
    assert.equal((await proxy(r)).status, 200);
    const spoof = new NextRequest('http://localhost:3777/api/funds', {
      method: 'POST',
      headers: { origin: 'http://evil.test', host: '127.0.0.1:3777' },
    });
    assert.equal((await proxy(spoof)).status, 403);
  });
});

test('writes mode: pages and GET APIs stay public; changes need the owner session', async () => {
  await withEnv({ APP_PASSCODE: 'secret', PUBLIC_READS: '1' }, async () => {
    assert.equal((await proxy(req('GET', '/'))).status, 200);
    assert.equal((await proxy(req('GET', '/api/funds'))).status, 200);
    assert.equal((await proxy(req('POST', '/api/funds', 'https://mf.test'))).status, 401);
    assert.equal((await proxy(req('DELETE', '/api/funds?code=1'))).status, 401);
    assert.equal((await proxy(req('POST', '/api/run'))).status, 401);
    assert.equal((await proxy(req('POST', '/api/login', 'https://mf.test'))).status, 200);
  });
});

test('on mode: pages redirect to sign-in', async () => {
  await withEnv({ APP_PASSCODE: 'secret', PUBLIC_READS: undefined }, async () => {
    assert.equal((await proxy(req('GET', '/history'))).status, 307);
  });
});
