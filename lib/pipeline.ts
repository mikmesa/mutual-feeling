// Orchestration: daily NAV refresh, weekly snapshot + report, 12-week backfill and the add-fund preview.
// Processing is deterministic code; Gemini only phrases the weekly report. Every network call goes through
// an injectable fetch so tests run on fixtures.

import * as mfapi from './sources/mfapi';
import * as amfi from './sources/amfi';
import { getIndexSeries } from './sources/indices';
import { getHeadlinesDetailed, googleNewsSearch } from './sources/news';
import { identityFindings, newsFindings, newsQueryFor } from './sentinel';
import type { Finding } from './sentinel';
import { canonicalCategory, kindOf, planOf, validateScheme } from './categories';
import { resolveBenchmark } from './benchmarks';
import type { BenchmarkOverride } from './benchmarks';
import { longReturnsFor, returnsFor, windowsFor } from './returns';
import { categoryAverage, selectPeers } from './peers';
import { windowFacts } from './attribution';
import { assess } from './assessment';
import { evaluateRules } from './rules';
import { weekDiff } from './weekDiff';
import type { FiredRule } from './weekDiff';
import { generateReport } from './gemini';
import { sendTelegram as defaultSendTelegram, formatReportText } from './telegram';
import type { TelegramResult } from './telegram';
import { compactName } from './names';
import { navOnOrBefore, lastFridayOnOrBefore, istNow, shiftDays, daysBetween } from './dates';
import { THRESHOLDS, INDEX_SYMBOLS, MARKET_KEYS, FOOTER, CALC_VERSION, RULES_VERSION } from './config';
import { errorMessage } from './guards';
import type {
  Assessment,
  AssessmentLabel,
  BenchmarkDef,
  BenchmarkKind,
  Env,
  FetchLike,
  Fund,
  FundError,
  FundFact,
  FundRow,
  Headline,
  HeadlineCoverage,
  MarketItem,
  PeerCache,
  PeerReturns,
  ReportFacts,
  ReportFund,
  ReportRow,
  RunKind,
  RunRow,
  RunStatus,
  Scheme,
  SchemeMeta,
  SnapshotRow,
  StoredMarketItem,
  Store,
  UniverseRow,
  WeeklyReport,
  WeekChange,
  WeeklySnapshot,
  WindowValues,
} from './types';

const UNIVERSE_TTL_MS = 6 * 3600 * 1000;
let universeCache: { at: number; rows: UniverseRow[] } | null = null;

export interface Universe {
  rows: readonly UniverseRow[];
  note: string | null;
}

export async function getUniverse({
  fetchImpl,
  universe,
}: {
  fetchImpl?: FetchLike | undefined;
  universe?: readonly UniverseRow[] | undefined;
} = {}): Promise<Universe> {
  if (universe) return { rows: universe, note: null };
  if (universeCache && Date.now() - universeCache.at < UNIVERSE_TTL_MS)
    return { rows: universeCache.rows, note: null };
  try {
    const rows = await amfi.loadUniverse({ fetchImpl });
    universeCache = { at: Date.now(), rows };
    return { rows, note: null };
  } catch (e) {
    if (universeCache)
      return {
        rows: universeCache.rows,
        note: `AMFI list unavailable (${errorMessage(e)}); using the copy loaded earlier.`,
      };
    return {
      rows: [],
      note: `AMFI list unavailable (${errorMessage(e)}); category averages could not be computed.`,
    };
  }
}

export type SchemeLoader = (code: number | string) => Promise<Scheme>;

/** Per-run memo of mfapi histories so a fund, its proxy and its peers are fetched once per run. */
export function makeSchemeLoader(fetchImpl: FetchLike | undefined): SchemeLoader {
  const memo = new Map<number, Promise<Scheme>>();
  return (code) => {
    const k = Number(code);
    let p = memo.get(k);
    if (!p) {
      p = mfapi.getScheme(k, { fetchImpl });
      p.catch(() => memo.delete(k));
      memo.set(k, p);
    }
    return p;
  };
}

/** Peer cache: in-memory first, then the store's peer_returns table (keyed by scheme code and as-of date). */
function makePeerCache(store: Store | null, { useStore = true }: { useStore?: boolean } = {}): PeerCache {
  const mem = new Map<string, PeerReturns>();
  return {
    async get(key) {
      const hit = mem.get(key);
      if (hit) return hit;
      if (!useStore || !store) return null;
      try {
        const v = await store.getPeerReturns(key);
        if (v) mem.set(key, v);
        return v;
      } catch {
        return null;
      }
    },
    async set(key, value) {
      mem.set(key, value);
      if (!useStore || !store) return;
      try {
        await store.savePeerReturns(key, value);
      } catch {
        /* cache only */
      }
    },
  };
}

const BENCHMARK_KINDS: readonly BenchmarkKind[] = ['index_fund_nav', 'price_index', 'category_median'];
const isBenchmarkKind = (k: unknown): k is BenchmarkKind => BENCHMARK_KINDS.some((x) => x === k);

/** A hand-set benchmark on the fund row; an unknown kind (not allowed by the schema) counts as none. */
function overrideOf(row: FundRow | null | undefined): BenchmarkOverride | null {
  if (!row?.benchmark_kind || !row.benchmark_label || !isBenchmarkKind(row.benchmark_kind)) return null;
  const ref = row.benchmark_ref == null || row.benchmark_ref === '' ? null : String(row.benchmark_ref);
  return {
    label: row.benchmark_label,
    kind: row.benchmark_kind,
    ref: ref == null ? null : /^\d+$/.test(ref) ? { schemeCode: Number(ref) } : { symbol: ref },
    note: `Benchmark set on the funds page: ${row.benchmark_label}.`,
  };
}

const shortName = compactName;

function describeFund(
  code: number | string,
  meta: SchemeMeta | undefined,
  row: Partial<FundRow> & { monthly_sip?: number | null } = {},
): Fund {
  const name = meta?.name || row.name || String(code);
  const category = meta?.category || row.category || '';
  const canonical = canonicalCategory(category);
  return {
    code: Number(code),
    name,
    shortName: shortName(name),
    category,
    canonicalCategory: canonical,
    plan: planOf(name, row.plan),
    kind: kindOf(canonical),
    monthlySip: row.monthly_sip ?? null,
  };
}

type BenchmarkReturns = WindowValues & { lagDays: number | null };

async function benchmarkReturns(
  def: BenchmarkDef,
  asOf: string,
  { loadScheme, fetchImpl }: { loadScheme: SchemeLoader; fetchImpl: FetchLike | undefined },
): Promise<BenchmarkReturns | null> {
  const ref = def.ref;
  if (def.kind === 'index_fund_nav' && ref && 'schemeCode' in ref && Boolean(ref.schemeCode)) {
    const { series } = await loadScheme(ref.schemeCode);
    return returnsFor(series, asOf);
  }
  if (def.kind === 'price_index' && ref && 'symbol' in ref && ref.symbol) {
    const key = MARKET_KEYS.find((k) => INDEX_SYMBOLS[k].yahoo.includes(ref.symbol));
    if (!key) throw new Error(`No series source for symbol ${ref.symbol}`);
    const { series } = await getIndexSeries(key, { fetchImpl });
    return returnsFor(series, asOf);
  }
  return null; // category_median is filled in from the peers
}

export interface FundWeek {
  snapshot: WeeklySnapshot;
  fact: FundFact;
  fund: Fund;
}

/**
 * Everything for one fund and one week. Returns { snapshot, fact }.
 * snapshot = a weekly_snapshots row; fact = the per-fund object handed to Gemini.
 */
export async function computeFundWeek({
  row,
  weekEnding,
  loadScheme,
  universe,
  peerCache,
  fetchImpl,
  universeNote,
}: {
  row: FundRow;
  weekEnding: string;
  loadScheme: SchemeLoader;
  universe: readonly UniverseRow[];
  peerCache: PeerCache | null;
  fetchImpl: FetchLike | undefined;
  universeNote: string | null;
}): Promise<FundWeek> {
  const code = row.scheme_code;
  const { meta, series } = await loadScheme(code);
  const fund = describeFund(code, meta, row);
  const end = navOnOrBefore(series, weekEnding);
  if (!end) throw new Error(`No NAV on or before ${weekEnding}`);
  const asOf = end.d;
  const fr = returnsFor(series, asOf);
  const caveats: string[] = [];
  const fundLag = daysBetween(asOf, weekEnding);
  if (fundLag > THRESHOLDS.staleLagDays) caveats.push(`latest NAV is from ${asOf}`);

  const bmDef = resolveBenchmark(fund, { override: overrideOf(row) });
  let bm: BenchmarkReturns | null = null;
  let bmError: string | null = null;
  try {
    bm = await benchmarkReturns(bmDef, asOf, { loadScheme, fetchImpl });
  } catch (e) {
    bmError = errorMessage(e);
    caveats.push('benchmark data unavailable this week');
  }

  const cat = await categoryAverage({
    fund,
    universe,
    getSeries: async (c) => (await loadScheme(c)).series,
    asOf,
    cache: peerCache,
  });
  if (cat.limited) caveats.push('limited peer data');
  if (bmDef.kind === 'category_median') bm = cat.limited ? null : { ...cat.median, lagDays: 0 };
  if (bm?.lagDays != null && bm.lagDays > THRESHOLDS.staleLagDays)
    caveats.push(`benchmark data is ${bm.lagDays} days old`);
  if (/proxy|reference|instead/i.test(bmDef.note) || bmDef.kind === 'category_median')
    caveats.push(
      bmDef.kind === 'category_median' ? 'benchmark is the category median' : 'benchmark is a proxy',
    );

  const win = windowFacts({ fund: fr, bm, cat: cat.limited ? null : cat.median, kind: fund.kind });

  const snapshot: WeeklySnapshot = {
    scheme_code: code,
    week_ending: weekEnding,
    nav: end.nav,
    as_of: asOf,
    wow: fr.wow,
    mom: fr.mom,
    ytd: fr.ytd,
    bm_wow: bm ? bm.wow : null,
    bm_mom: bm ? bm.mom : null,
    bm_ytd: bm ? bm.ytd : null,
    cat_wow: cat.median.wow,
    cat_mom: cat.median.mom,
    cat_ytd: cat.median.ytd,
    peer_count: cat.peerCount,
    market: win.wow.market,
    segment: win.wow.segment,
    selection: win.wow.selection,
    attribution: win.wow.class,
    lag_days: bm ? bm.lagDays : null,
    notes: {
      name: fund.name,
      category: fund.category,
      canonicalCategory: fund.canonicalCategory,
      kind: fund.kind,
      plan: fund.plan,
      benchmarkLabel: bmDef.label,
      benchmarkKind: bmDef.kind,
      benchmarkRef: bmDef.ref,
      benchmarkNote: bmDef.note,
      benchmarkError: bmError,
      calcVersion: CALC_VERSION,
      categoryMean: cat.mean,
      longReturns: longReturnsFor(series, asOf),
      peerNote: [cat.note, universeNote].filter(Boolean).join(' ') || null,
      peers: cat.peers,
      windows: windowsFor(asOf),
      bases: fr.bases,
      attribution: win,
      caveats,
    },
  };

  const fact: FundFact = {
    schemeCode: String(code),
    name: fund.name,
    shortName: fund.shortName,
    categoryName: fund.category,
    asOf,
    returns: { wow: fr.wow, mom: fr.mom, ytd: fr.ytd },
    benchmark: {
      label: bmDef.label,
      kind: bmDef.kind,
      wow: snapshot.bm_wow,
      mom: snapshot.bm_mom,
      ytd: snapshot.bm_ytd,
    },
    category: { median: cat.median, peerCount: cat.peerCount, limited: cat.limited },
    kind: fund.kind,
    attribution: {
      class: win.wow.class,
      market: win.wow.market,
      segment: win.wow.segment,
      selection: win.wow.selection,
      vsBenchmark: win.wow.vsBenchmark,
      relation: win.wow.relation,
    },
    ytdVsPeers: win.ytd.selection,
    lagDays: snapshot.lag_days,
    caveats,
  };
  return { snapshot, fact, fund };
}

export function weekEndingFor(now: Date = new Date()): string {
  return lastFridayOnOrBefore(istNow(now).date);
}

/** A run still marked running after this long has died (Vercel stops functions at 300 s). */
export const STALE_RUN_MIN = 15;

/** Marks runs left 'running' by a killed function as errors, so the run history does not lie. */
export async function closeStaleRuns(store: Store, now: Date = new Date()): Promise<number> {
  let closed = 0;
  try {
    for (const r of await store.listRuns(50)) {
      if (r.status !== 'running' || !r.started_at) continue;
      if (now.getTime() - Date.parse(r.started_at) < STALE_RUN_MIN * 60000) continue;
      await store.saveRun({
        id: r.id,
        status: 'error',
        finished_at: now.toISOString(),
        detail: {
          error: `did not finish: still running after ${STALE_RUN_MIN} minutes (timed out or stopped)`,
        },
      });
      closed++;
    }
  } catch {
    // Housekeeping only; never blocks a run.
  }
  return closed;
}

async function startRun(store: Store, kind: RunKind): Promise<RunRow | null> {
  await closeStaleRuns(store);
  try {
    return await store.saveRun({ kind, started_at: new Date().toISOString(), status: 'running', detail: {} });
  } catch {
    return null;
  }
}

async function finishRun(
  store: Store,
  run: RunRow | null,
  status: RunStatus,
  detail: unknown,
): Promise<RunRow | null> {
  if (!run) return null;
  try {
    return await store.saveRun({ id: run.id, finished_at: new Date().toISOString(), status, detail });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- daily

export interface DailyResult {
  status: 'ok' | 'partial' | 'error';
  at: string;
  funds: number;
  saved: { code: number; date: string; nav: number }[];
  errors: FundError[];
  sentinel: SentinelResult | { error: string };
  runId: number | null;
}

export interface SentinelResult {
  checkedOn: string;
  identity: number;
  news: number;
  duplicates: number;
  errors: string[];
}

/**
 * Blind-spot watcher (lib/sentinel.ts): checks AMFI's scheme list and a per-fund news search, and files
 * what it finds as unconfirmed 'system' signals. Re-running the same day adds nothing new.
 */
export async function runSentinel({
  store,
  fetchImpl,
  now = new Date(),
  universe,
  days = 14,
}: {
  store: Store;
  fetchImpl?: FetchLike | undefined;
  now?: Date;
  universe?: readonly UniverseRow[] | undefined;
  days?: number;
}): Promise<SentinelResult> {
  const today = istNow(now).date;
  const since = shiftDays(today, -days);
  const funds = await store.listFunds({ activeOnly: true });
  const errors: string[] = [];
  const existing = (await store.listSignals({ limit: 1000 })).filter((sg) => sg.author === 'system');
  const seen = new Set(
    existing.flatMap((sg) => [
      `${String(sg.scheme_code)}|${sg.note}`,
      `${String(sg.scheme_code)}|${String(sg.source_url)}`,
    ]),
  );
  let duplicates = 0;
  const file = async (f: Finding, key: string): Promise<boolean> => {
    if (seen.has(key)) {
      duplicates++;
      return false;
    }
    seen.add(key);
    await store.addSignal({
      scheme_code: f.code,
      direction: 'watch',
      note: f.note,
      source_url: f.source_url,
      signal_date: f.signal_date,
      confidence: f.confidence,
      author: 'system',
      confirmed: false,
    });
    return true;
  };

  let identity = 0;
  const uni = await getUniverse({ fetchImpl, universe });
  if (uni.note) errors.push(uni.note);
  for (const f of identityFindings(funds, uni.rows, { today, sourceUrl: amfi.NAVALL_URL })) {
    if (await file(f, `${f.code}|${f.note}`)) identity++;
  }

  let news = 0;
  for (const fund of funds) {
    if (!fund.name) continue;
    try {
      const items = await googleNewsSearch(newsQueryFor(fund.name, days), { fetchImpl });
      for (const f of newsFindings(fund, items, { since }))
        if (await file(f, `${f.code}|${f.source_url}`)) news++;
    } catch (e) {
      errors.push(`news search for ${fund.scheme_code}: ${errorMessage(e)}`);
    }
  }
  return { checkedOn: today, identity, news, duplicates, errors };
}

export async function runDaily({
  store,
  fetchImpl,
  now = new Date(),
}: {
  store: Store;
  fetchImpl?: FetchLike | undefined;
  now?: Date;
}): Promise<DailyResult> {
  const run = await startRun(store, 'daily');
  const saved: DailyResult['saved'] = [];
  const errors: FundError[] = [];
  try {
    const funds = await store.listFunds({ activeOnly: true });
    for (const f of funds) {
      try {
        const latest = await mfapi.getLatest(f.scheme_code, { fetchImpl });
        await store.saveNavDaily([{ scheme_code: f.scheme_code, nav_date: latest.d, nav: latest.nav }]);
        saved.push({ code: f.scheme_code, date: latest.d, nav: latest.nav });
      } catch (e) {
        errors.push({ code: f.scheme_code, error: errorMessage(e) });
      }
    }
    let sentinel: DailyResult['sentinel'];
    try {
      sentinel = await runSentinel({ store, fetchImpl, now });
    } catch (e) {
      sentinel = { error: errorMessage(e) };
    }
    const status = errors.length > 0 ? (saved.length > 0 ? 'partial' : 'error') : 'ok';
    const detail = { at: istNow(now).iso, funds: funds.length, saved, errors, sentinel };
    await finishRun(store, run, status, detail);
    return { status, ...detail, runId: run ? run.id : null };
  } catch (e) {
    await finishRun(store, run, 'error', { error: errorMessage(e), saved, errors });
    throw e;
  }
}

// ---------------------------------------------------------------- weekly

interface WeekContext {
  changes: WeekChange[];
  rulesFired: string[];
  exposureAsOf: Record<string, string>;
}

/**
 * What changed since the previous report (lib/weekDiff.ts), plus the facts the next report compares with.
 * Reads Meera's rules, decisions, exposure and signals; a failure here never stops the report.
 */
async function weekContext({
  store,
  weekEnding,
  label,
  watch,
  facts,
  market,
  previous,
}: {
  store: Store;
  weekEnding: string;
  label: string;
  watch: readonly number[];
  facts: readonly WeekFact[];
  market: readonly MarketItem[];
  previous: ReportRow | null;
}): Promise<WeekContext> {
  const names: Record<string, string> = {};
  for (const f of facts) names[f.schemeCode] = compactName(f.shortName || f.name);
  const rules = await store.listRules({ activeOnly: true });
  const rulesFired: FiredRule[] = [];
  for (const f of facts) {
    const code = Number(f.schemeCode);
    const mine = rules
      .filter((r) => r.scheme_code == null || r.scheme_code === code)
      .map((r) => ({
        id: r.id,
        scheme_code: r.scheme_code,
        kind: r.kind,
        params: { ...r.params },
        label: r.label,
      }));
    if (mine.length === 0) continue;
    const snaps = await store.listSnapshots(code, 12);
    for (const r of evaluateRules(mine, snaps))
      if (r.fired)
        rulesFired.push({ key: `${String(r.rule.id)}:${code}`, code, label: r.rule.label, reason: r.reason });
  }
  const exposureAsOf: Record<string, string> = {};
  for (const e of await store.listExposure()) {
    const k = String(e.scheme_code);
    const was = exposureAsOf[k];
    if (was === undefined || e.as_of > was) exposureAsOf[k] = e.as_of;
  }
  const since = previous?.week_ending ?? shiftDays(weekEnding, -7);
  const notices = (await store.listSignals({ limit: 200 }))
    .filter((sg) => sg.author === 'system' && sg.created_at.slice(0, 10) > since)
    .map((sg) => ({ ...(sg.scheme_code == null ? {} : { code: sg.scheme_code }), text: sg.note }));
  const stale = [
    ...facts.flatMap((f) =>
      f.caveats
        .filter((c) => /^latest NAV is from|days old/.test(c))
        .map((c) => ({ code: Number(f.schemeCode), text: `${names[f.schemeCode] ?? f.schemeCode}: ${c}.` })),
    ),
    ...market.filter((m) => m.stale).map((m) => ({ text: `${m.label}: ${m.note}` })),
  ];
  const changes = weekDiff({
    weekEnding,
    label,
    watch,
    names,
    previous,
    rulesFired,
    decisions: await store.listDecisions(),
    exposureAsOf,
    notices,
    stale,
  });
  return { changes, rulesFired: rulesFired.map((r) => r.key), exposureAsOf };
}

const SERIES_KINDS: readonly NonNullable<MarketItem['kind']>[] = ['price_index', 'index_fund_nav'];

async function marketStrip({
  weekEnding,
  fetchImpl,
  previous,
}: {
  weekEnding: string;
  fetchImpl: FetchLike | undefined;
  previous: readonly StoredMarketItem[] | null | undefined;
}): Promise<MarketItem[]> {
  const out: MarketItem[] = [];
  for (const key of MARKET_KEYS) {
    const cfg = INDEX_SYMBOLS[key];
    try {
      const s = await getIndexSeries(key, { fetchImpl });
      const r = returnsFor(s.series, weekEnding);
      out.push({
        key,
        label: cfg.label,
        wow: r.wow,
        mom: r.mom,
        ytd: r.ytd,
        asOf: r.navDate,
        kind: s.kind,
        note: s.note,
        stale: false,
      });
    } catch (e) {
      const prev = (previous ?? []).find((m) => m.key === key);
      out.push(
        prev
          ? {
              key,
              label: prev.label,
              wow: prev.wow,
              mom: prev.mom ?? null,
              ytd: prev.ytd ?? null,
              asOf: prev.asOf ?? null,
              kind: SERIES_KINDS.find((k) => k === prev.kind) ?? null,
              stale: true,
              note: `Unavailable this week; last value from ${String(prev.asOf)} shown.`,
            }
          : {
              key,
              label: cfg.label,
              wow: null,
              mom: null,
              ytd: null,
              asOf: null,
              kind: null,
              note: `Unavailable: ${errorMessage(e)}`,
              stale: true,
            },
      );
    }
  }
  return out;
}

interface WeekFact extends FundFact {
  monthlySip: number | null;
  fund: Fund;
}

interface ComputedWeek {
  snapshots: WeeklySnapshot[];
  facts: WeekFact[];
  errors: FundError[];
}

async function computeWeek({
  store,
  funds,
  weekEnding,
  fetchImpl,
  universe,
  loadScheme,
  peerCache,
}: {
  store: Store;
  funds: readonly FundRow[];
  weekEnding: string;
  fetchImpl: FetchLike | undefined;
  universe: Universe;
  loadScheme: SchemeLoader;
  peerCache: PeerCache;
}): Promise<ComputedWeek> {
  const snapshots: WeeklySnapshot[] = [];
  const facts: WeekFact[] = [];
  const errors: FundError[] = [];
  for (const row of funds) {
    try {
      const r = await computeFundWeek({
        row,
        weekEnding,
        loadScheme,
        universe: universe.rows,
        universeNote: universe.note,
        peerCache,
        fetchImpl,
      });
      await store.saveSnapshot(r.snapshot);
      snapshots.push(r.snapshot);
      facts.push({ ...r.fact, monthlySip: row.monthly_sip ?? null, fund: r.fund });
    } catch (e) {
      errors.push({ code: row.scheme_code, error: errorMessage(e) });
    }
  }
  return { snapshots, facts, errors };
}

function headlineSourcesLine(env: Env, coverage: HeadlineCoverage | null): string {
  const used = coverage?.providers_contributed;
  if ((used?.length ?? 0) > 0 && used) return `Headlines: ${used.join(', ')}`;
  if (env.FINLIGHT_API_KEY) return 'Headlines: finlight, Google News RSS, publisher RSS';
  return env.NEWS_API_KEY
    ? `Headlines: ${env.NEWS_API_PROVIDER || 'gnews'}, Google News RSS`
    : 'Headlines: Google News RSS';
}

export type TelegramSender = (text: string, env: Env) => Promise<TelegramResult>;

export interface WeeklyOptions {
  store: Store;
  fetchImpl?: FetchLike | undefined;
  now?: Date;
  env?: Env;
  /** A function (tests inject one), true (use the real sender) or false (skip). */
  sendTelegram?: TelegramSender | boolean;
  notify?: boolean;
  weekEnding?: string | undefined;
  universe?: readonly UniverseRow[] | undefined;
}

export interface WeeklyResult {
  status: 'ok' | 'partial';
  report: ReportRow;
  snapshots: WeeklySnapshot[];
  assessment: Assessment;
  market: MarketItem[];
  headlines: Headline[];
  telegram: TelegramResult;
  runId: number | null;
}

export async function runWeekly({
  store,
  fetchImpl,
  now = new Date(),
  env = process.env,
  sendTelegram = defaultSendTelegram,
  notify = true,
  weekEnding,
  universe,
}: WeeklyOptions): Promise<WeeklyResult> {
  const run = await startRun(store, 'weekly');
  try {
    const we = weekEnding || weekEndingFor(now);
    const funds = await store.listFunds({ activeOnly: true });
    if (funds.length === 0) throw new Error('No active funds to report on');
    const uni = await getUniverse({ fetchImpl, universe });
    const loadScheme = makeSchemeLoader(fetchImpl);
    const peerCache = makePeerCache(store);
    const { snapshots, facts, errors } = await computeWeek({
      store,
      funds,
      weekEnding: we,
      fetchImpl,
      universe: uni,
      loadScheme,
      peerCache,
    });
    if (snapshots.length === 0)
      throw new Error(`No fund could be computed: ${errors.map((e) => `${e.code} ${e.error}`).join('; ')}`);

    const history: Record<string, SnapshotRow[]> = {};
    for (const s of snapshots)
      history[String(s.scheme_code)] = await store.listSnapshots(
        s.scheme_code,
        THRESHOLDS.persistence.window,
      );
    // QA-03: a fund whose data could not be fetched stays in the assessment with no snapshot, so it is
    // reported as a data gap instead of silently dropping out of a reassuring answer.
    const failed = funds.filter((r) => errors.some((e) => e.code === r.scheme_code));
    const assessment = assess({
      funds: [
        ...facts.map((f) => ({
          code: Number(f.schemeCode),
          name: f.name,
          kind: f.fund.kind,
          canonicalCategory: f.fund.canonicalCategory,
          monthlySip: f.monthlySip,
          snapshot: snapshots.find((s) => s.scheme_code === Number(f.schemeCode)),
        })),
        ...failed.map((r) => ({
          code: r.scheme_code,
          name: r.name || `Scheme ${r.scheme_code}`,
          monthlySip: r.monthly_sip ?? null,
        })),
      ],
      history,
    });

    let previous: ReportRow | null = null;
    try {
      previous = await store.getLatestReport();
    } catch {
      /* none */
    }
    const market = await marketStrip({ weekEnding: we, fetchImpl, previous: previous?.market });
    let headlines: Headline[] = [];
    let headlineError: string | null = null;
    let headlineCoverage: HeadlineCoverage | null = null;
    try {
      const got = await getHeadlinesDetailed({
        apiKey: env.NEWS_API_KEY,
        provider: env.NEWS_API_PROVIDER,
        finlightKey: env.FINLIGHT_API_KEY,
        fetchImpl,
        // Only the report's own week: a late or re-run report must not quote later news.
        now: new Date(Math.min(now.getTime(), Date.parse(`${we}T18:30:00Z`))),
        max: 8,
      });
      headlines = got.headlines;
      headlineCoverage = got.coverage;
    } catch (e) {
      headlineError = errorMessage(e);
    }

    let context: WeekContext = { changes: [], rulesFired: [], exposureAsOf: {} };
    try {
      context = await weekContext({
        store,
        weekEnding: we,
        label: assessment.label,
        watch: assessment.watch,
        facts,
        market,
        previous: (await store.listReports(12)).find((r) => r.week_ending < we) ?? null,
      });
    } catch (e) {
      context.changes = [
        { kind: 'stale', text: `Changes since last week could not be worked out: ${errorMessage(e)}.` },
      ];
    }

    const label: AssessmentLabel = assessment.label;
    const geminiFacts: ReportFacts = {
      weekEnding: we,
      funds: facts.map(({ fund: _fund, monthlySip: _sip, ...f }) => f),
      market: market.map((m) => ({ label: m.label, wow: m.wow, ytd: m.ytd, stale: m.stale })),
      headlines: headlines.map(({ title, source, date }) => ({ title, source, date })),
      assessment: { label, reason: assessment.reason },
    };
    const gen = await generateReport(geminiFacts, { env, ...(fetchImpl ? { fetchImpl } : {}) });

    const bodyFunds: ReportFund[] = facts.map((f) => {
      const g = gen.funds.find((x) => x.schemeCode === f.schemeCode) ?? { sentences: [] };
      const snap = snapshots.find((s) => s.scheme_code === Number(f.schemeCode));
      return {
        schemeCode: Number(f.schemeCode),
        name: f.name,
        shortName: f.shortName,
        category: f.categoryName,
        asOf: f.asOf,
        sentences: g.sentences,
        returns: f.returns,
        benchmark: { ...f.benchmark, note: snap?.notes.benchmarkNote ?? '' },
        category_median: f.category.median,
        category_mean: (snap?.notes.categoryMean as Partial<WindowValues> | undefined) ?? {},
        peerCount: f.category.peerCount,
        attribution: f.attribution,
        ytdVsPeers: f.ytdVsPeers,
        caveats: f.caveats,
        watch: assessment.watch.includes(Number(f.schemeCode)),
      };
    });
    const reportRow: WeeklyReport = {
      week_ending: we,
      label: assessment.label,
      reason:
        gen.generator === 'gemini' && assessment.details.inconclusive !== true
          ? gen.assessment.reason
          : assessment.reason,
      headline: gen.headline,
      body: {
        funds: bodyFunds,
        footer: FOOTER,
        reasonRule: assessment.reason,
        assessment: assessment.details,
        watch: assessment.watch,
        missing: errors,
        attempts: gen.attempts,
        error: gen.error || null,
        headlineError,
        headlineCoverage,
        changes: context.changes,
        rulesFired: context.rulesFired,
        exposureAsOf: context.exposureAsOf,
        sources: [
          'NAV history: mfapi.in',
          'Peer lists: AMFI NAVAll.txt',
          'Index levels: Yahoo Finance chart API, or an index fund NAV when Yahoo is unavailable',
          headlineSourcesLine(env, headlineCoverage),
        ],
      },
      generator: gen.generator,
      model: gen.model,
      market,
      headlines,
      calc_version: CALC_VERSION,
      rules_version: RULES_VERSION,
      inconclusive: assessment.details.inconclusive === true,
    };
    const saved = await store.saveReport(reportRow);

    const sender: TelegramSender | null =
      typeof sendTelegram === 'function' ? sendTelegram : sendTelegram ? defaultSendTelegram : null;
    let telegram: TelegramResult = { sent: false, skipped: 'notify disabled' };
    if (notify && sender) {
      try {
        telegram = await sender(formatReportText(saved, env), env);
      } catch (e) {
        telegram = { sent: false, error: errorMessage(e) };
      }
    }
    const status = errors.length > 0 ? 'partial' : 'ok';
    const detail = {
      weekEnding: we,
      funds: snapshots.length,
      errors,
      label: assessment.label,
      generator: gen.generator,
      model: gen.model,
      telegram,
      universeNote: uni.note,
    };
    await finishRun(store, run, status, detail);
    return {
      status,
      report: saved,
      snapshots,
      assessment,
      market,
      headlines,
      telegram,
      runId: run ? run.id : null,
    };
  } catch (e) {
    await finishRun(store, run, 'error', { error: errorMessage(e) });
    throw e;
  }
}

// ---------------------------------------------------------------- backfill

export interface BackfillResult {
  status: 'ok' | 'partial';
  weeks: string[];
  snapshots: number;
  errors: (FundError & { weekEnding: string })[];
  note: string;
}

/** Weekly snapshots for the last `weeks` Fridays (oldest first) from NAV history, so trends work on day one. */
export async function backfill({
  store,
  weeks = 12,
  fetchImpl,
  now = new Date(),
  universe,
}: {
  store: Store;
  weeks?: number;
  fetchImpl?: FetchLike | undefined;
  now?: Date;
  universe?: readonly UniverseRow[] | undefined;
}): Promise<BackfillResult> {
  const run = await startRun(store, 'backfill');
  try {
    const funds = await store.listFunds({ activeOnly: true });
    const uni = await getUniverse({ fetchImpl, universe });
    const loadScheme = makeSchemeLoader(fetchImpl);
    const peerCache = makePeerCache(store, { useStore: false });
    const latest = weekEndingFor(now);
    const weekList: string[] = [];
    for (let i = weeks - 1; i >= 0; i--) weekList.push(shiftDays(latest, -7 * i));
    let count = 0;
    const errors: BackfillResult['errors'] = [];
    for (const we of weekList) {
      const r = await computeWeek({
        store,
        funds,
        weekEnding: we,
        fetchImpl,
        universe: uni,
        loadScheme,
        peerCache,
      });
      count += r.snapshots.length;
      errors.push(...r.errors.map((e) => ({ ...e, weekEnding: we })));
    }
    const detail = {
      weeks: weekList,
      snapshots: count,
      errors,
      note: "Peers are today's AMFI list, so schemes closed during the period are not included.",
    };
    await finishRun(store, run, errors.length > 0 ? 'partial' : 'ok', detail);
    return { status: errors.length > 0 ? 'partial' : 'ok', ...detail };
  } catch (e) {
    await finishRun(store, run, 'error', { error: errorMessage(e) });
    throw e;
  }
}

// ---------------------------------------------------------------- preview

export interface PreviewFailure {
  ok: false;
  code: string | number;
  reason: string;
}

export interface PreviewResult {
  ok: boolean;
  code: number;
  name: string;
  shortName: string;
  fundHouse: string;
  category: string;
  canonicalCategory: string;
  kind: Fund['kind'];
  plan: Fund['plan'];
  latestNav: number;
  latestDate: string;
  historyPoints: number;
  growth: boolean;
  idcw: boolean;
  reason: string | null;
  benchmark: BenchmarkDef;
  peerCount: number;
  peerNote: string | null;
}

/**
 * What the add-fund form shows before saving. Never throws for a bad code; returns { ok: false, reason }.
 */
export async function previewFund(
  code: number | string | null | undefined,
  {
    fetchImpl,
    universe,
    override,
  }: {
    fetchImpl?: FetchLike | undefined;
    universe?: readonly UniverseRow[] | undefined;
    override?: BenchmarkOverride | null;
  } = {},
): Promise<PreviewResult | PreviewFailure> {
  const c = String(code ?? '').trim();
  if (!/^\d{3,7}$/.test(c))
    return { ok: false, code: c, reason: 'A scheme code is a number of 3 to 7 digits, for example 118778.' };
  let scheme: Scheme;
  try {
    scheme = await mfapi.getScheme(c, { fetchImpl });
  } catch (e) {
    return {
      ok: false,
      code: Number(c),
      reason: `No scheme found for code ${c} on mfapi.in (${errorMessage(e)}).`,
    };
  }
  const fund = describeFund(c, scheme.meta);
  const last = scheme.series[scheme.series.length - 1];
  if (!last) return { ok: false, code: Number(c), reason: `No scheme found for code ${c} on mfapi.in.` };
  const validity = validateScheme(fund.name);
  const benchmark = resolveBenchmark(fund, { override: override ?? null });
  const uni = await getUniverse({ fetchImpl, universe });
  const { candidates } = selectPeers(fund, uni.rows, { asOf: last.d });
  const stale = daysBetween(last.d, istNow().date) > 7;
  return {
    ok: validity.ok && !!fund.plan,
    code: fund.code,
    name: fund.name,
    shortName: fund.shortName,
    fundHouse: scheme.meta.fundHouse,
    category: fund.category,
    canonicalCategory: fund.canonicalCategory,
    kind: fund.kind,
    plan: fund.plan,
    latestNav: last.nav,
    latestDate: last.d,
    historyPoints: scheme.series.length,
    growth: validity.ok,
    idcw: !validity.ok && (validity.reason || '').includes('IDCW'),
    reason: !validity.ok
      ? validity.reason
      : !fund.plan
        ? 'Could not tell whether this is a Direct or Regular plan.'
        : stale
          ? `Warning: the latest NAV is from ${last.d}.`
          : null,
    benchmark,
    peerCount: candidates.length,
    peerNote: uni.note,
  };
}

/** Tests only: forget the cached AMFI universe. */
export function _resetUniverseCache(): void {
  universeCache = null;
}

/** Namespace default export for the JavaScript app, which imports this module as a default. */
const pipelineModule = {
  runDaily,
  runWeekly,
  backfill,
  previewFund,
  computeFundWeek,
  weekEndingFor,
  getUniverse,
  makeSchemeLoader,
  _resetUniverseCache,
};
export default pipelineModule;
