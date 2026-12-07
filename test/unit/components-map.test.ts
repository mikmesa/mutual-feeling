// The Components Map (docs/COMPONENTS_MAP.svg, spec section 9) follows the course format and must match the
// build: actors, the six components in order as a workflow, tools chosen last, the System / AI / Human
// split with the human boundary, and the "why each choice" box. Every file named on it must exist, and
// Gemini must sit under the AI step. Regenerate with scripts/components-map when this fails.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const svg = fs.readFileSync(path.join(ROOT, 'docs', 'COMPONENTS_MAP.svg'), 'utf8');
const texts = [...svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map((m) => ({
  x: Number(/\bx="([\d.]+)"/.exec(m[1] ?? '')?.[1]),
  t: (m[2] ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&'),
}));
const all = texts.map((x) => x.t);
const STEPS = ['1 · TRIGGER', '2 · INPUT', '3 · CONTEXT', '4 · PROCESSING', '5 · AI', '6 · OUTPUT'];

test('the map has the course format: actors, six steps in order, tools last, the split and the boundary', () => {
  for (const h of [
    'ACTORS',
    ...STEPS,
    'TOOLS',
    'WHAT THE SYSTEM DOES',
    'WHERE AI ADDS VALUE',
    'WHAT STAYS HUMAN',
    'HUMAN BOUNDARY (THE CUT)',
    'WHY EACH CHOICE',
  ])
    assert.ok(all.includes(h), `missing "${h}"`);
  const xs = STEPS.map((s) => texts.find((x) => x.t === s)?.x ?? NaN);
  assert.deepEqual(
    [...xs].sort((a, b) => a - b),
    xs,
    'the six steps run left to right in order',
  );
  for (const a of ['Meera', 'Vercel Cron', 'Builder', 'Publishers']) assert.ok(all.includes(a), `actor ${a}`);
  for (const f of ['Flow A', 'Flow B', 'Flow C']) assert.ok(all.includes(f), f);
});

test('every file named on the map exists in the repo', () => {
  const named = all
    .map((t) => t.trim())
    .filter((t) => /^(lib|app|scripts|db|eval|docs)\/[\w./[\]-]+$|^vercel\.json$/.test(t));
  assert.ok(named.length >= 8, `only ${named.length} paths found on the map`);
  const missing = named.filter((p) => !fs.existsSync(path.join(ROOT, p)));
  assert.deepEqual(missing, [], `the map names files that no longer exist: ${missing.join(', ')}`);
});

test('Gemini sits under the AI step, and the flows name the real schedule', () => {
  const stepX = STEPS.map((s) => texts.find((x) => x.t === s)?.x ?? 0);
  const ai = texts.find((x) => x.t.startsWith('Gemini Flash rewrites'));
  assert.ok(ai, 'Gemini line on Flow A');
  // Each step heading is centred in its box; the AI step is the one whose centre is nearest.
  const nearest = stepX.reduce(
    (best, x, i) => (Math.abs(x - ai.x - 110) < Math.abs((stepX[best] ?? 0) - ai.x - 110) ? i : best),
    0,
  );
  assert.equal(STEPS[nearest], '5 · AI');
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as {
    crons: { path: string; schedule: string }[];
  };
  assert.deepEqual(
    vercel.crons.map((c) => c.schedule),
    ['30 19 * * *', '30 2 * * 6'],
    'the map says daily 01:00 IST and Saturday 08:00 IST',
  );
  assert.ok(all.some((t) => t.includes('Saturday 08:00 IST')));
  assert.ok(all.some((t) => t.includes('daily 01:00 IST')));
  assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'COMPONENTS_MAP.png')), 'PNG is missing');
});
