import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createNeonStore, createStore } from '../../lib/store';
import { coreContract } from '../storeContract';
import { sendTelegram, splitMessage, formatReportText } from '../../lib/telegram';
import { response } from '../fixtures/mockFetch';
import { must } from '../helpers';
import { field } from '../../lib/guards';
import { localStateSchema, parseJson } from '../../lib/schemas';

test('memory store satisfies the contract', async () => {
  const store = createStore({ backend: 'memory', fresh: true });
  assert.equal(store.backend(), 'memory');
  await coreContract(store);
});

test('file store satisfies the contract and persists to disk', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'meera-')), 'store.json');
  const store = createStore({ backend: 'file', file });
  assert.equal(store.backend(), 'file');
  await coreContract(store);
  const disk = localStateSchema.parse(parseJson(fs.readFileSync(file, 'utf8')));
  assert.ok(must(disk.funds)['118778']);
});

test('createStore picks neon when DATABASE_URL is set, memory under NODE_ENV=test', () => {
  assert.equal(createStore({ env: { DATABASE_URL: 'postgresql://u:p@host.test/db' } }).backend(), 'neon');
  assert.equal(createStore({ env: { NODE_ENV: 'test' } }).backend(), 'memory');
  assert.throws(() => createStore({ env: {}, backend: 'neon' }), /DATABASE_URL/);
  assert.throws(
    () => createNeonStore({ query: async () => [], schema: 'x; drop table funds' }),
    /identifier/,
  );
});

test('telegram skips cleanly when unset', async () => {
  const r = await sendTelegram('hi', {}, { fetchImpl: async () => assert.fail('no call') });
  assert.equal(r.sent, false);
  assert.match(must(r.skipped), /not set/);
});

test('telegram splits long text below 4000 characters and sends every chunk', async () => {
  const text = Array.from({ length: 300 }, (_, i) => `Line ${i} `.padEnd(40, 'x')).join('\n');
  const chunks = splitMessage(text);
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((c) => c.length < 4000));
  assert.equal(chunks.join('\n'), text);
  assert.ok(splitMessage('y'.repeat(9000)).every((c) => c.length < 4000));
  const sent: unknown[] = [];
  const r = await sendTelegram(
    text,
    { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '42' },
    {
      fetchImpl: async (url, init) => {
        assert.equal(url, 'https://api.telegram.org/bott/sendMessage');
        sent.push(parseJson(must(init?.body)));
        return response(200, { ok: true });
      },
    },
  );
  assert.equal(r.sent, true);
  assert.equal(sent.length, chunks.length);
  assert.equal(field(sent[0], 'chat_id'), '42');
});

test('formatReportText puts the assessment first', () => {
  const t = formatReportText({
    week_ending: '2026-10-09',
    label: 'One fund worth watching',
    reason: 'Because.',
    body: { funds: [{ name: 'A', sentences: ['s1.', 's2.', 's3.'] }], footer: 'Footer.' },
    market: [{ label: 'Nifty 50', wow: -0.3 }],
  });
  const lines = t.split('\n');
  assert.equal(lines[2], 'One fund worth watching');
  assert.match(t, /Nifty 50 -0\.30%/);
  assert.match(t, /Footer\.$/);
});
