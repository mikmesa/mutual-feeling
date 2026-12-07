// Build once before the test suites so smoke and security tests never race to build .next in parallel.
// Rebuilds when any source file is newer than the last build. Usage: npx tsx scripts/ensure-build.ts

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const root = path.join(__dirname, '..');
const marker = path.join(root, '.next', 'BUILD_ID');
const SRC = ['app', 'components', 'lib', 'next.config.js', 'package.json', 'tsconfig.json'];

function newest(p: string): number {
  let t = 0;
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    for (const f of fs.readdirSync(p)) t = Math.max(t, newest(path.join(p, f)));
  } else t = st.mtimeMs;
  return t;
}

const built = fs.existsSync(marker) ? fs.statSync(marker).mtimeMs : 0;
const src = Math.max(...SRC.map((s) => newest(path.join(root, s))));
if (built === 0 || src > built) {
  console.log('[ensure-build] building .next');
  execSync('npx next build', { cwd: root, stdio: 'inherit' });
} else console.log('[ensure-build] .next is up to date');
