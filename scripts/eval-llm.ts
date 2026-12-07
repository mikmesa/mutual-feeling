// Runs the promptfoo LLM eval (eval/promptfooconfig.yaml) against live Gemini. The grader uses the same
// key: promptfoo's Google provider reads GOOGLE_API_KEY, so it is set from GOOGLE_GEMINI_KEY here.
// Usage: npm run eval:llm [-- extra promptfoo flags]

import { spawnSync } from 'child_process';
import path from 'path';
import { loadEnv } from './_env';

loadEnv();
const key = process.env.GOOGLE_GEMINI_KEY;
if (!key) {
  console.error('GOOGLE_GEMINI_KEY is not set; the LLM eval needs live Gemini.');
  process.exit(1);
}
const root = path.join(__dirname, '..');
const res = spawnSync(
  'npx',
  [
    '--yes',
    'promptfoo@0.124.1',
    'eval',
    '-c',
    'eval/promptfooconfig.yaml',
    '--no-cache',
    ...process.argv.slice(2),
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, GOOGLE_API_KEY: key, PROMPTFOO_DISABLE_TELEMETRY: '1' },
  },
);
process.exit(res.status ?? 1);
