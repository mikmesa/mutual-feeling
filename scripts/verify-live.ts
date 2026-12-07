// LIVE verification (not part of `node --test`). Uses the real mfapi.in, AMFI, Yahoo / index-fund fallback,
// Google News RSS (or the news API) and Gemini, with an in-memory store so nothing is written anywhere and
// no Telegram message is sent. Prints, per seed fund: WoW/MoM/YTD, benchmark, category median, peer count,
// attribution, and then the portfolio assessment.
// Usage: npx tsx scripts/verify-live.ts [--weeks 4]

import { loadEnv } from './_env';
import { createStore } from '../lib/store';
import { previewFund, backfill, runWeekly } from '../lib/pipeline';
import SEED from '../lib/seedFunds';

loadEnv();

const f2 = (x: number | null | undefined): string =>
  x == null ? '  n/a' : `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const wi = args.indexOf('--weeks');
  const weeks = wi >= 0 ? Number(args[wi + 1]) : 4;
  const store = createStore({ backend: 'memory', fresh: true });
  const t0 = Date.now();

  for (const s of SEED) {
    const p = await previewFund(s.scheme_code);
    if (!('name' in p) || !p.ok) throw new Error(`Seed ${s.scheme_code} failed: ${p.reason ?? 'not valid'}`);
    console.log(
      `seed ${p.code} ${p.shortName} | ${p.category} -> ${p.canonicalCategory} | ${p.plan ?? 'no plan'} | NAV ${p.latestNav} @ ${p.latestDate}`,
    );
    await store.upsertFund({
      scheme_code: p.code,
      name: p.name,
      category: p.category,
      canonical_category: p.canonicalCategory,
      plan: p.plan,
    });
  }

  const bf = await backfill({ store, weeks });
  console.log(
    `\nbackfill ${bf.status}: ${bf.snapshots} snapshots, weeks ${bf.weeks[0] ?? ''}..${bf.weeks[bf.weeks.length - 1] ?? ''}`,
  );
  for (const e of bf.errors) console.log(`  backfill error ${e.code} ${e.weekEnding}: ${e.error}`);

  const r = await runWeekly({ store, notify: false });
  const rep = r.report;
  console.log(
    `\nWEEK ENDING ${rep.week_ending}  (all returns in %, windows anchored on each fund's as-of date)\n`,
  );
  for (const s of r.snapshots) {
    const n = s.notes;
    console.log(`${s.scheme_code} ${n.name}`);
    console.log(
      `  as of ${s.as_of}  NAV ${s.nav}  | fund      WoW ${f2(s.wow)}  MoM ${f2(s.mom)}  YTD ${f2(s.ytd)}`,
    );
    console.log(
      `  benchmark ${n.benchmarkLabel} [${n.benchmarkKind}]  WoW ${f2(s.bm_wow)}  MoM ${f2(s.bm_mom)}  YTD ${f2(s.bm_ytd)}  lag ${String(s.lag_days)}d`,
    );
    console.log(
      `  category median (${s.peer_count} peers)  WoW ${f2(s.cat_wow)}  MoM ${f2(s.cat_mom)}  YTD ${f2(s.cat_ytd)}`,
    );
    const a = n.attribution;
    console.log(
      `  attribution WoW: market ${f2(a.wow.market)} segment ${f2(a.wow.segment)} selection ${f2(a.wow.selection)} -> ${String(a.wow.class)}`,
    );
    console.log(
      `  attribution YTD: market ${f2(a.ytd.market)} segment ${f2(a.ytd.segment)} selection ${f2(a.ytd.selection)} -> ${String(a.ytd.class)}`,
    );
    console.log(
      `  note: ${n.benchmarkNote}${n.caveats.length > 0 ? ` | caveats: ${n.caveats.join('; ')}` : ''}`,
    );
  }
  console.log('\nMARKET');
  for (const m of r.market)
    console.log(`  ${m.label}: WoW ${f2(m.wow)} YTD ${f2(m.ytd)} [${String(m.kind)}] ${m.note}`);
  console.log(`\nHEADLINES (${r.headlines.length})`);
  for (const h of r.headlines) console.log(`  ${String(h.date)} ${h.source}: ${h.title}`);
  console.log('\nASSESSMENT (rules)');
  console.log(`  ${r.assessment.label}`);
  console.log(`  ${r.assessment.reason}`);
  for (const f of r.assessment.details.funds)
    console.log(
      `  ${f.code} watch=${String(f.watch)} lagging ${f.weeksLagging}/${f.weeksConsidered} weeks, YTD vs peers ${f2(f.ytdSelection)}`,
    );
  console.log(
    `  portfolio YTD ${f2(r.assessment.details.portfolioYtd)} vs benchmark mix ${f2(r.assessment.details.benchmarkMixYtd)}`,
  );
  const attempts = (rep.body?.attempts ?? []).map((a) => ({
    ok: a.ok,
    n: (a.violations ?? []).length,
    err: a.error,
  }));
  console.log(
    `\nREPORT generator=${rep.generator ?? '-'} model=${rep.model || '-'} attempts=${JSON.stringify(attempts)}`,
  );
  console.log(`  headline: ${rep.headline ?? ''}`);
  console.log(`  reason: ${rep.reason ?? ''}`);
  for (const f of rep.body?.funds ?? [])
    console.log(`  ${f.shortName ?? ''}:\n    ${(f.sentences ?? []).join('\n    ')}`);
  console.log(`\ndone in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
