// Minimal .env loader for local scripts (no dependency). Existing environment variables win.
// Values are never printed.

import fs from 'fs';
import path from 'path';

export function loadEnv(file: string = path.join(__dirname, '..', '.env')): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    const key = m?.[1];
    let v = m?.[2];
    if (key === undefined || v === undefined || line.trim().startsWith('#')) continue;
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[key] === undefined || process.env[key] === '') process.env[key] = v;
  }
}
