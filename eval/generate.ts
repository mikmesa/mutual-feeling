// promptfoo exec provider: runs the production report writer (lib/gemini.ts generateReport, the real
// system prompt, validator, retry and template fallback) on one fact set and prints the result as JSON.
// promptfoo passes the rendered prompt, the case file path, as the first argument.

import fs from 'fs';
import path from 'path';
import { loadEnv } from '../scripts/_env';
import { generateReport } from '../lib/gemini';
import { validateReport } from '../lib/reportValidator';
import { errorMessage } from '../lib/guards';
import type { ReportFacts } from '../lib/types';

loadEnv();

async function main(): Promise<void> {
  const file = (process.argv[2] ?? '').trim();
  if (!file) throw new Error('usage: tsx eval/generate.ts <case.json>');
  const facts = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) as ReportFacts;
  const gen = await generateReport(facts);
  const { ok, violations } = validateReport(gen, facts);
  process.stdout.write(
    JSON.stringify({
      generator: gen.generator,
      model: gen.model,
      firstTryOk: gen.attempts[0]?.ok === true,
      attempts: gen.attempts.length,
      error: gen.error ?? null,
      valid: ok,
      violations,
      // The text a reader sees, for the rubric grader.
      text: [
        `Overall: ${gen.assessment.label ?? ''}. ${gen.assessment.reason}`,
        ...gen.funds.map((f) => f.sentences.join(' ')),
      ].join('\n'),
    }),
  );
}

main().catch((e: unknown) => {
  process.stdout.write(JSON.stringify({ generator: 'error', error: errorMessage(e) }));
  process.exit(1);
});
