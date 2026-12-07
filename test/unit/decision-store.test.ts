import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createStore, createLocalStore } from '../../lib/store';
import { decisionContract } from '../storeContract';
import { must } from '../helpers';
import { localStateSchema, parseJson } from '../../lib/schemas';

test('memory store: decision support tables', async () => {
  await decisionContract(createStore({ backend: 'memory', fresh: true }));
});

test('file store: decision support tables round trip through disk and a reload', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'meera-ds-')), 'store.json');
  const store = createStore({ backend: 'file', file });
  await decisionContract(store);
  const disk = localStateSchema.parse(parseJson(fs.readFileSync(file, 'utf8')));
  assert.equal(must(disk.signals).length, 2);
  assert.equal(must(disk.rules).length, 2);
  const again = createLocalStore({ file });
  assert.equal((await again.listSignals()).length, 2);
  const next = await again.addSignal({
    scheme_code: 1,
    direction: 'up',
    note: 'n',
    signal_date: '2026-10-03',
  });
  assert.equal(next.id, 3); // ids continue after reload
});

test('file store reads an older file that has no decision support tables', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'meera-old-')), 'store.json');
  fs.writeFileSync(file, JSON.stringify({ funds: { 1: { scheme_code: 1, name: 'A', active: true } } }));
  const s = createLocalStore({ file });
  assert.deepEqual(await s.listSignals(), []);
  assert.equal((await s.listFunds()).length, 1);
});
