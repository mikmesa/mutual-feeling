// Local run of the Saturday job against the configured store.
// Telegram is sent only when --telegram is passed (so a local test never messages the real chat by accident).
// Usage: npx tsx scripts/run-weekly.ts [--telegram] [--week 2026-10-09]

import { loadEnv } from './_env';
import { createStore } from '../lib/store';
import { runWeekly } from '../lib/pipeline';

loadEnv();

const args = process.argv.slice(2);
const wi = args.indexOf('--week');

runWeekly({
  store: createStore(),
  notify: args.includes('--telegram'),
  weekEnding: wi >= 0 ? args[wi + 1] : undefined,
})
  .then((r) => {
    const rep = r.report;
    console.log(
      `Weekly run ${r.status} for week ending ${rep.week_ending} (generator: ${rep.generator ?? 'none'}${rep.model ? `, ${rep.model}` : ''})`,
    );
    console.log(`\n${rep.label ?? ''}\n${rep.reason ?? ''}\n`);
    for (const f of rep.body?.funds ?? [])
      console.log(`${f.shortName ?? ''}\n  ${(f.sentences ?? []).join('\n  ')}\n`);
    console.log(`Telegram: ${JSON.stringify(r.telegram)}`);
  })
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
