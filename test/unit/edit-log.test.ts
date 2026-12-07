// Edit log (QA-22): helpers, the route wrapper and the store methods.
import test from 'node:test';
import assert from 'node:assert';
import { createStore } from '../../lib/store';
import {
  truncateAddress,
  deviceLabel,
  placeOf,
  summarise,
  withEditLog,
  publicEdit,
} from '../../app/_server/editLog';

function nth<T>(xs: T[], i: number): T {
  const v = xs[i];
  if (v === undefined) throw new Error(`no item ${i}`);
  return v;
}

test('truncateAddress keeps only the network part', () => {
  assert.equal(truncateAddress('203.0.113.57'), '203.0.113.0/24');
  assert.equal(truncateAddress('2001:db8:1:2::5'), '2001:db8:1::/48');
  assert.equal(truncateAddress(''), null);
  assert.equal(truncateAddress('not-an-ip'), null);
});

test('deviceLabel gives a short label, never the raw user agent', () => {
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  assert.equal(deviceLabel(iphone), 'iPhone · Safari');
  assert.equal(deviceLabel('curl/8.4.0'), 'Script');
  assert.equal(deviceLabel(''), null);
});

test('placeOf reads Vercel geolocation headers and decodes them', () => {
  const h = new Headers({
    'x-vercel-ip-city': 'Navi%20Mumbai',
    'x-vercel-ip-country-region': 'MH',
    'x-vercel-ip-country': 'IN',
  });
  assert.equal(placeOf(h), 'Navi Mumbai, MH, IN');
  assert.equal(placeOf(new Headers()), null);
});

test('summarise keeps whitelisted fields and only the length of free text', () => {
  const d = summarise(
    { code: '120716', note: 'my private thoughts', password: 'x' },
    new URL('http://h/api/x'),
    null,
  );
  assert.equal(d.code, '120716');
  assert.equal(d.note_length, 19);
  assert.equal('note' in d, false);
  assert.equal('password' in d, false);
});

test('withEditLog records success and refusal, returns the handler response unchanged', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  (globalThis as Record<string, unknown>).__mfStore = store;
  const ok = withEditLog(async () => Response.json({ ok: true }), 'Added a fund');
  const bad = withEditLog(
    async () => Response.json({ error: 'Not a scheme code.' }, { status: 400 }),
    'Added a fund',
  );
  const req = (body: unknown): Request =>
    new Request('http://h/api/funds', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '198.51.100.9', 'user-agent': 'curl/8' },
      body: JSON.stringify(body),
    });
  const r1 = await ok(req({ code: '120716' }), undefined);
  assert.equal(r1.status, 200);
  assert.deepEqual(await r1.json(), { ok: true });
  const r2 = await bad(req({ code: 'abc' }), undefined);
  assert.equal(r2.status, 400);
  const edits = await store.listEdits(10);
  assert.equal(edits.length, 2);
  assert.equal(nth(edits, 0).ok, false);
  assert.equal(nth(edits, 0).status, 400);
  assert.equal((nth(edits, 0).detail as Record<string, unknown>).error, 'Not a scheme code.');
  assert.equal(nth(edits, 1).ok, true);
  assert.equal(nth(edits, 1).client, '198.51.100.0/24');
  assert.equal(nth(edits, 1).device, 'Script');
  assert.equal('client' in publicEdit(nth(edits, 1)), false);
});

test('a failing log write never changes the response', async () => {
  (globalThis as Record<string, unknown>).__mfStore = {
    addEdit: async () => {
      throw new Error('db down');
    },
  };
  const origError = console.error;
  console.error = () => undefined;
  try {
    const h = withEditLog(async () => Response.json({ ok: true }, { status: 201 }), 'x');
    const r = await h(new Request('http://h/api/x', { method: 'POST' }), undefined);
    assert.equal(r.status, 201);
  } finally {
    console.error = origError;
    delete (globalThis as Record<string, unknown>).__mfStore;
  }
});

test('memory store keeps the newest entries first and caps retention', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  for (let i = 0; i < 2005; i++)
    await store.addEdit({
      action: `a${i}`,
      method: 'POST',
      path: '/api/x',
      status: 200,
      ok: true,
      detail: {},
    });
  const all = await store.listEdits(5000);
  assert.equal(all.length, 2000);
  assert.equal(nth(all, 0).action, 'a2004');
});
