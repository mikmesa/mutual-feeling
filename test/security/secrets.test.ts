// Secret hygiene: tracked files and git history are scanned for secret-like strings. Matched values are
// never printed, only file and line. .env and .data must be ignored and never have been committed.
import test from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { must } from '../helpers';

const ROOT = path.join(__dirname, '..', '..');
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const PATTERNS: readonly (readonly [string, RegExp])[] = [
  ['stripe-style sk_ key', /\bsk_(live|test)_[A-Za-z0-9]{16,}/],
  ['sk- API key', /\bsk-[A-Za-z0-9_-]{24,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Telegram bot token', /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['service_role value', /service_role\w*["']?\s*[:=]\s*["'][A-Za-z0-9._-]{20,}["']/i],
  ['32-hex value next to key/token/api', /(key|token|api)[^\n]{0,40}["'=:\s]([a-f0-9]{32})\b/i],
];

// Documented exceptions: files that legitimately contain secret-shaped text. Keep this list short.
const ALLOW_FILES = new Set([
  // Holds the pattern definitions above, not secrets.
  'test/security/secrets.test.ts',
  // Lockfiles carry integrity hashes, not credentials.
  'package-lock.json',
]);

function scanText(text: string, file: string): string[] {
  const hits: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (line.length > 4000) return; // minified or data blob
    for (const [name, re] of PATTERNS) if (re.test(line)) hits.push(`${file}:${i + 1} (${name})`);
  });
  return hits;
}

test('no tracked file contains a secret-like string', () => {
  // Tracked files plus untracked-but-not-ignored ones, so a new recorded fixture is checked before commit.
  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter(Boolean);
  const hits = [];
  for (const f of files) {
    if (ALLOW_FILES.has(f)) continue;
    const full = path.join(ROOT, f);
    if (!fs.existsSync(full)) continue; // deleted in the working tree
    const st = fs.statSync(full);
    if (!st.isFile() || st.size > 2 * 1024 * 1024) continue;
    const buf = fs.readFileSync(full);
    if (buf.includes(0)) continue; // binary
    hits.push(...scanText(buf.toString('utf8'), f));
  }
  assert.deepStrictEqual(hits, [], `Secret-like strings at (values withheld): ${hits.join(', ')}`);
});

test('git history never added a secret-like string', () => {
  const log = git('log', '--all', '-p', '--no-color', '--pretty=format:commit %h', '-U0');
  const hits = new Set();
  let commit = '';
  let file = '';
  for (const line of log.split('\n')) {
    if (line.startsWith('commit ')) commit = line.slice(7);
    else if (line.startsWith('+++ b/')) file = line.slice(6);
    else if (line.startsWith('+') && !line.startsWith('+++') && line.length < 4000 && !ALLOW_FILES.has(file))
      for (const [name, re] of PATTERNS) if (re.test(line)) hits.add(`${commit}:${file} (${name})`);
  }
  assert.deepStrictEqual(
    [...hits],
    [],
    `Secret-like strings in history (values withheld): ${[...hits].join(', ')}`,
  );
});

test('.env and .data are git-ignored, untracked and absent from all history', () => {
  for (const p of ['.env', '.env.local', '.env.production', '.data/store.json']) {
    assert.doesNotThrow(() => git('check-ignore', '-q', p), `${p} must be git-ignored`);
  }
  assert.strictEqual(git('ls-files', '.env', '.env.local', '.data').trim(), '', 'nothing tracked');
  const names = git('log', '--all', '--name-only', '--pretty=format:').split('\n');
  const bad = names.filter((n) => /(^|\/)\.env($|\.(?!example$))/.test(n) || /(^|\/)\.data\//.test(n));
  assert.deepStrictEqual([...new Set(bad)], [], 'secrets files appear in history');
});

test('.env.example holds names only, no values', () => {
  const f = path.join(ROOT, '.env.example');
  if (!fs.existsSync(f)) return;
  for (const [i, line] of fs.readFileSync(f, 'utf8').split('\n').entries()) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m) continue;
    // Model names are public, not credentials.
    if (m[1] === 'GEMINI_MODEL' || m[1] === 'OPENROUTER_MODEL') continue;
    assert.strictEqual(must(m[2]).trim(), '', `.env.example:${i + 1} must be empty`);
  }
});
