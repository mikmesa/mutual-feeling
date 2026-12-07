// Local run of the daily NAV job against the configured store. Usage: npx tsx scripts/run-daily.ts

import { loadEnv } from './_env';
import { createStore } from '../lib/store';
import { runDaily } from '../lib/pipeline';

loadEnv();

runDaily({ store: createStore() })
  .then((r) => {
    console.log(`Daily run ${r.status}: ${r.saved.length}/${r.funds} funds saved`);
    for (const s of r.saved) console.log(`  ${s.code}  NAV ${s.nav} on ${s.date}`);
    for (const e of r.errors) console.log(`  error ${e.code}: ${e.error}`);
  })
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
