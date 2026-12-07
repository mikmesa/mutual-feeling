// Verify the five seed funds live on mfapi.in and write them into the store (Neon when DATABASE_URL is set,
// otherwise .data/store.json). Add --backfill to also build 12 weeks of snapshots from NAV history.
// Usage: npx tsx scripts/seed.ts [--backfill] [--weeks 12]

import { loadEnv } from './_env';
import { createStore } from '../lib/store';
import { previewFund, backfill } from '../lib/pipeline';
import SEED from '../lib/seedFunds';

loadEnv();

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const store = createStore();
  console.log(`Store backend: ${store.backend()}`);
  let failed = 0;
  for (const s of SEED) {
    const p = await previewFund(s.scheme_code);
    if (!('name' in p) || !p.ok) {
      failed++;
      console.log(`FAIL ${s.scheme_code} (${s.type}): ${p.reason ?? 'not valid'}`);
      continue;
    }
    console.log(
      `${p.code}  ${p.name}\n        category: ${p.category} -> ${p.canonicalCategory} (${p.kind}, ${p.plan ?? 'no plan'})\n` +
        `        latest NAV ${p.latestNav} on ${p.latestDate}; benchmark ${p.benchmark.label} [${p.benchmark.kind}]; peers ${p.peerCount}`,
    );
    await store.upsertFund({
      scheme_code: p.code,
      name: p.name,
      category: p.category,
      canonical_category: p.canonicalCategory,
      plan: p.plan,
      active: true,
    });
  }
  if (failed > 0) {
    console.error(`${failed} seed fund(s) failed verification; replace the code in lib/seedFunds.ts.`);
    process.exitCode = 1;
  }
  if (args.includes('--backfill')) {
    const i = args.indexOf('--weeks');
    const weeks = i >= 0 ? Number(args[i + 1]) : 12;
    const r = await backfill({ store, weeks });
    console.log(
      `Backfill ${r.status}: ${r.snapshots} snapshots for weeks ${r.weeks[0] ?? ''} .. ${r.weeks[r.weeks.length - 1] ?? ''}`,
    );
    for (const e of r.errors) console.log(`  error ${e.code} ${e.weekEnding}: ${e.error}`);
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
