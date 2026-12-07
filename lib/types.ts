import type { LongReturns } from './returns';
// Domain model shared by the engine (lib/), the scripts and the tests. Rows use the snake_case column names
// of db/schema.sql in every store backend. Two kinds of shape appear below:
//   computed  what the pipeline builds in memory: every field present (WeeklySnapshot, WeeklyReport, ...)
//   stored    what a store hands back: only as complete as what was written, so most columns are optional
//             (SnapshotRow, ReportRow, ...). Every computed shape is assignable to its stored shape.
// Values from outside (HTTP, database, files) are validated in lib/schemas.ts before they get these types.

// ---------------------------------------------------------------- environment

/** Every process.env key the engine reads. All optional: a missing key turns a feature off. */
export interface Env {
  readonly NODE_ENV?: string;
  readonly DATABASE_URL?: string;
  readonly DATABASE_SCHEMA?: string;
  readonly STORE?: string;
  readonly STORE_FILE?: string;
  readonly NEWS_API_KEY?: string;
  readonly NEWS_API_PROVIDER?: string;
  readonly FINLIGHT_API_KEY?: string;
  readonly GOOGLE_GEMINI_KEY?: string;
  readonly GOOGLE_GEMINI_KEY_2?: string;
  readonly GOOGLE_GEMINI_KEY_3?: string;
  readonly OPENROUTER_API_KEY?: string;
  readonly OPENROUTER_MODEL?: string;
  readonly GEMINI_MODEL?: string;
  readonly TELEGRAM_BOT_TOKEN?: string;
  readonly TELEGRAM_CHAT_ID?: string;
  readonly APP_URL?: string;
}

/** The subset of fetch the engine uses, so tests can inject a stub that answers only these calls. */
export interface HttpResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export interface HttpRequestInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
  readonly redirect?: 'follow' | 'manual' | 'error';
}

export type FetchLike = (url: string, init?: HttpRequestInit) => Promise<HttpResponse>;

// ---------------------------------------------------------------- dates, NAVs, returns

/** One NAV (or index level) on an ISO date 'YYYY-MM-DD'. Series are sorted ascending by d. */
export interface NavPoint {
  readonly d: string;
  readonly nav: number;
}

export type NavSeries = readonly NavPoint[];

/** Week on week, month on month, year to date. */
export type ReturnWindow = 'wow' | 'mom' | 'ytd';

export type WindowValues = Record<ReturnWindow, number | null>;

export type WindowDates = Record<ReturnWindow, string>;

export interface WindowBase {
  readonly target: string;
  readonly d: string | null;
  readonly nav: number | null;
}

export interface ReturnsResult extends WindowValues {
  lagDays: number | null;
  nav: number | null;
  navDate: string | null;
  bases: Partial<Record<ReturnWindow, WindowBase>>;
}

// ---------------------------------------------------------------- funds and categories

export type Plan = 'direct' | 'regular';

/** How a fund is judged: tolerances and watch limits differ per kind. */
export type FundKind = 'equity' | 'debt' | 'overseas' | 'index';

/** A fund as the engine describes it (from mfapi meta plus the store row). */
export interface Fund {
  readonly code: number;
  readonly name: string;
  readonly shortName: string;
  readonly category: string;
  readonly canonicalCategory: string;
  readonly plan: Plan | null;
  readonly kind: FundKind;
  readonly monthlySip: number | null;
}

/** One scheme from AMFI NAVAll.txt. */
export interface UniverseRow {
  readonly code: number;
  readonly name: string;
  readonly plan: Plan | null;
  readonly option: string;
  readonly category: string;
  readonly canonicalCategory: string;
  readonly nav: number | null;
  readonly date: string | null;
}

/** The fields of a universe row that peer selection reads. */
export type PeerCandidate = Pick<
  UniverseRow,
  'code' | 'name' | 'canonicalCategory' | 'plan' | 'option' | 'date'
>;

export interface SchemeMeta {
  readonly code: number;
  readonly name: string;
  readonly fundHouse: string;
  readonly category: string;
}

export interface Scheme {
  readonly meta: SchemeMeta;
  readonly series: NavSeries;
}

// ---------------------------------------------------------------- benchmarks and indices

export type BenchmarkKind = 'index_fund_nav' | 'price_index' | 'category_median';

/** Plain indices with an index fund proxy (lib/benchmarks.ts). */
export type IndexKey = 'NIFTY50' | 'MIDCAP150' | 'SMALLCAP250' | 'SP500' | 'NASDAQ100';

/** Indices on the market strip (lib/config.ts). */
export type MarketIndexKey = 'NIFTY50' | 'MIDCAP150' | 'SMALLCAP100';

export interface SchemeRef {
  readonly schemeCode: number;
  readonly name?: string;
}

export interface SymbolRef {
  readonly symbol: string;
}

export type BenchmarkRef = SchemeRef | SymbolRef | null;

export interface BenchmarkDef {
  readonly label: string;
  readonly kind: BenchmarkKind;
  readonly ref: BenchmarkRef;
  readonly note: string;
  readonly indexKey?: IndexKey;
  readonly overridden?: boolean;
}

export interface IndexSeries {
  readonly key: MarketIndexKey;
  readonly series: NavSeries;
  readonly label: string;
  readonly kind: 'price_index' | 'index_fund_nav';
  readonly ref: SchemeRef | SymbolRef;
  readonly note: string;
  readonly tried?: readonly string[];
}

// ---------------------------------------------------------------- peers and attribution

export type PeerReturns = WindowValues & { readonly lagDays: number | null };

export interface PeerCache {
  get(key: string): Promise<PeerReturns | null>;
  set(key: string, value: PeerReturns): Promise<unknown>;
}

export interface CategoryAverage {
  readonly median: WindowValues;
  readonly mean: WindowValues;
  readonly peerCount: number;
  readonly peers: number[];
  readonly counts: Record<ReturnWindow, number>;
  readonly limited: boolean;
  readonly note: string | null;
}

/** Which part of the move explains a fund's week (spec 3.5). */
export type AttributionClass = 'fund_specific' | 'segment_wide' | 'broad_market';

/** The fund against both its benchmark and its category median. */
export type Relation = 'beat' | 'lagged' | 'in_line';

export type AttributionDirection =
  | 'outperformed_peers'
  | 'lagged_peers'
  | 'segment_beat_index'
  | 'segment_lagged_index'
  | 'market_up'
  | 'market_down'
  | 'with_peers';

export interface Attribution {
  market: number | null;
  segment: number | null;
  selection: number | null;
  vsBenchmark: number | null;
  relation: Relation | null;
  class: AttributionClass | null;
  direction: AttributionDirection | null;
  tol: number;
}

export interface WindowAttribution extends Attribution {
  F: number | null;
  B: number | null;
  C: number | null;
}

export type WindowFacts = Record<ReturnWindow, WindowAttribution>;

// ---------------------------------------------------------------- weekly snapshots

export interface SnapshotNotes {
  name: string;
  category: string;
  canonicalCategory: string;
  kind: FundKind;
  plan: Plan | null;
  benchmarkLabel: string;
  benchmarkKind: BenchmarkKind;
  benchmarkRef: BenchmarkRef;
  benchmarkNote: string;
  benchmarkError: string | null;
  /** The calculation version that produced this snapshot. */
  calcVersion?: string;
  categoryMean: WindowValues;
  /** 3m, 6m, 1y returns and 3y CAGR with requested and actual base dates (Mutual Feeling). */
  longReturns?: LongReturns;
  peerNote: string | null;
  peers: number[];
  windows: WindowDates;
  bases: Partial<Record<ReturnWindow, WindowBase>>;
  attribution: WindowFacts;
  caveats: string[];
}

/** One weekly_snapshots row as the pipeline computes it. */
export interface WeeklySnapshot {
  scheme_code: number;
  week_ending: string;
  nav: number;
  as_of: string;
  wow: number | null;
  mom: number | null;
  ytd: number | null;
  bm_wow: number | null;
  bm_mom: number | null;
  bm_ytd: number | null;
  cat_wow: number | null;
  cat_mom: number | null;
  cat_ytd: number | null;
  peer_count: number;
  market: number | null;
  segment: number | null;
  selection: number | null;
  attribution: AttributionClass | null;
  lag_days: number | null;
  notes: SnapshotNotes;
}

/** Snapshot notes as read back from a store (jsonb: any key may be missing). */
export interface StoredSnapshotNotes {
  name?: string;
  category?: string;
  canonicalCategory?: string;
  kind?: string;
  plan?: string | null;
  benchmarkLabel?: string | null;
  benchmarkKind?: string | null;
  benchmarkRef?: unknown;
  benchmarkNote?: string | null;
  benchmarkError?: string | null;
  calcVersion?: string;
  categoryMean?: unknown;
  peerNote?: string | null;
  peers?: number[];
  windows?: unknown;
  bases?: unknown;
  attribution?: unknown;
  caveats?: string[];
}

/** A weekly_snapshots row as stored. */
export interface SnapshotRow {
  scheme_code: number;
  week_ending: string;
  nav?: number | null;
  as_of?: string | null;
  wow?: number | null;
  mom?: number | null;
  ytd?: number | null;
  bm_wow?: number | null;
  bm_mom?: number | null;
  bm_ytd?: number | null;
  cat_wow?: number | null;
  cat_mom?: number | null;
  cat_ytd?: number | null;
  peer_count?: number | null;
  market?: number | null;
  segment?: number | null;
  selection?: number | null;
  attribution?: string | null;
  lag_days?: number | null;
  notes?: StoredSnapshotNotes;
}

// ---------------------------------------------------------------- assessment

export type AssessmentLabel =
  'No action needed' | 'One fund worth watching' | 'Consider reviewing your allocation';

export type AssessmentRule =
  'two_or_more_watch' | 'small_cap_concentration' | 'portfolio_gap' | 'one_watch' | 'none';

export type WatchReason = 'persistent' | 'ytd';

/** The snapshot fields the assessment reads. */
export interface AssessSnapshot {
  ytd?: number | null;
  bm_ytd?: number | null;
  cat_ytd?: number | null;
  peer_count?: number | null;
  selection?: number | null;
  wow?: number | null;
  bm_wow?: number | null;
  /** Benchmark staleness in days (as stored on weekly_snapshots.lag_days). */
  lag_days?: number | null;
  /** The fund's own NAV date and the report's week ending; their gap is the fund's staleness. */
  as_of?: string | null;
  week_ending?: string;
}

export interface AssessFund {
  code: number;
  name: string;
  kind?: FundKind;
  canonicalCategory?: string;
  monthlySip?: number | null;
  snapshot?: AssessSnapshot;
}

export interface FundStatus {
  code: number;
  name: string;
  kind: FundKind;
  tol: number;
  ytdLimit: number;
  weeksLagging: number;
  weeksConsidered: number;
  window: number;
  ytdSelection: number | null;
  watch: boolean;
  reasons: WatchReason[];
}

export interface AssessmentWeight {
  code: number;
  weight: number;
  basis: 'monthly_sip' | 'equal';
}

export interface AssessmentDetails {
  rule: AssessmentRule;
  funds: FundStatus[];
  weights: AssessmentWeight[];
  portfolioYtd: number | null;
  benchmarkMixYtd: number | null;
  portfolioGap: number | null;
  smallCapShare: number;
  /** True when data quality is too weak to call the week reassuring (Mutual Feeling rule DQ-1). */
  inconclusive?: boolean;
  dataIssues?: { code: number; name: string; issue: string }[];
  rulesVersion?: string;
}

export interface Assessment {
  label: AssessmentLabel;
  reason: string;
  watch: number[];
  details: AssessmentDetails;
}

// ---------------------------------------------------------------- report facts (what Gemini sees)

export interface FactBenchmark {
  label: string;
  kind: string;
  wow: number | null;
  mom: number | null;
  ytd: number | null;
}

export interface FactCategory {
  median: Partial<WindowValues>;
  peerCount: number;
  limited?: boolean;
}

export interface FactAttribution {
  class: AttributionClass | null;
  market: number | null;
  segment: number | null;
  selection: number | null;
  vsBenchmark?: number | null;
  relation?: Relation | null;
}

/** The per-fund object handed to Gemini and to the template. */
export interface FundFact {
  schemeCode: string;
  name: string;
  shortName: string;
  categoryName?: string;
  asOf?: string;
  kind?: FundKind;
  returns: WindowValues;
  benchmark: FactBenchmark;
  category: FactCategory;
  attribution: FactAttribution;
  ytdVsPeers?: number | null;
  lagDays?: number | null;
  caveats: string[];
}

export interface MarketFact {
  label: string;
  wow: number | null;
  ytd?: number | null;
  stale?: boolean;
}

export interface HeadlineFact {
  title: string;
  source: string;
  date: string | null;
}

export interface ReportFacts {
  weekEnding: string;
  funds: FundFact[];
  market?: MarketFact[];
  headlines?: HeadlineFact[];
  assessment: { label: AssessmentLabel; reason: string };
}

/** Report text from Gemini (normalised) or from the template. */
export interface ReportDraft {
  funds: { schemeCode: string; sentences: string[] }[];
  assessment: { label: string | undefined; reason: string };
  headline: string;
}

export interface ValidationResult {
  ok: boolean;
  violations: string[];
}

export interface GeminiAttempt {
  round: number;
  ok: boolean;
  violations?: string[];
  error?: string;
  tried?: GeminiTry[];
}

export interface GeminiTry {
  slot: number;
  error: string;
}

export type Generator = 'gemini' | 'template';

export interface GeneratedReport extends ReportDraft {
  footer: string;
  generator: Generator;
  model: string | null;
  attempts: GeminiAttempt[];
  violations: string[];
  error?: string | null;
}

// ---------------------------------------------------------------- headlines

/** A news item from any provider, before or after de-duplication. */
export interface NewsItem {
  title: string;
  source: string;
  date: string | null;
  ts?: number | null;
  url: string;
  summary?: string;
  sentiment?: string;
  confidence?: number;
  categories?: string[];
  tickers?: string[];
  also_in?: string[];
  count?: number;
  _provider?: string;
  _providers?: string[];
}

/** A headline as shown and stored (no internal fields). */
export type Headline = Omit<NewsItem, '_provider' | '_providers'>;

export interface HeadlineCoverage {
  providers_tried: string[];
  providers_ok: string[];
  providers_contributed: string[];
  raw_count: number;
  unique_count: number;
  dropped_duplicates: number;
}

export interface PickedHeadline {
  title: string;
  source: string;
  date: string | null;
  url: string | null;
}

// ---------------------------------------------------------------- market strip and reports

export interface MarketItem {
  key: MarketIndexKey;
  label: string;
  wow: number | null;
  mom: number | null;
  ytd: number | null;
  asOf: string | null;
  kind: IndexSeries['kind'] | null;
  note: string;
  stale: boolean;
}

/** A market strip entry as stored inside a report row. */
export interface StoredMarketItem {
  key?: string;
  label: string;
  wow: number | null;
  mom?: number | null;
  ytd?: number | null;
  asOf?: string | null;
  kind?: string | null;
  note?: string;
  stale?: boolean;
}

export interface ReportFund {
  schemeCode: number;
  name: string;
  shortName: string;
  category: string | undefined;
  asOf: string | undefined;
  sentences: string[];
  returns: WindowValues;
  benchmark: FactBenchmark & { note: string };
  category_median: Partial<WindowValues>;
  /** Plain average of the same peers (the brief's "category average"); the median is the comparison used. */
  category_mean?: Partial<WindowValues>;
  peerCount: number;
  attribution: FactAttribution;
  ytdVsPeers: number | null | undefined;
  caveats: string[];
  watch: boolean;
}

export interface FundError {
  code: number;
  error: string;
}

export interface ReportBody {
  funds: ReportFund[];
  footer: string;
  reasonRule: string;
  assessment: AssessmentDetails;
  watch: number[];
  missing: FundError[];
  attempts: GeminiAttempt[];
  error: string | null;
  headlineError: string | null;
  headlineCoverage: HeadlineCoverage | null;
  sources: string[];
  changes: WeekChange[];
  rulesFired: string[];
  exposureAsOf: Record<string, string>;
}

/** A reports row as the pipeline builds it. */
export interface WeeklyReport {
  week_ending: string;
  label: AssessmentLabel;
  reason: string;
  headline: string;
  body: ReportBody;
  generator: Generator;
  model: string | null;
  market: MarketItem[];
  headlines: Headline[];
  calc_version?: string;
  rules_version?: string;
  inconclusive?: boolean;
}

/** A fund entry inside a stored report body. */
export interface StoredReportFund {
  schemeCode?: number | string;
  name?: string;
  shortName?: string;
  sentences?: string[];
}

export interface StoredAttempt {
  ok?: boolean;
  violations?: string[];
  error?: string | null;
}

export interface StoredReportBody {
  funds?: StoredReportFund[];
  footer?: string;
  attempts?: StoredAttempt[];
  watch?: number[];
  changes?: WeekChange[];
  rulesFired?: string[];
  exposureAsOf?: Record<string, string>;
}

/** One line of "what changed since last Saturday". Written by code from stored facts, never by the AI. */
export type ChangeKind =
  | 'first'
  | 'label'
  | 'watch_on'
  | 'watch_off'
  | 'rule_fired'
  | 'check_back'
  | 'exposure'
  | 'notice'
  | 'stale';
export interface WeekChange {
  kind: ChangeKind;
  code?: number;
  text: string;
}

/** A reports row as stored. */
export interface ReportRow {
  week_ending: string;
  created_at?: string;
  label?: string;
  reason?: string | null;
  headline?: string | null;
  body?: StoredReportBody;
  generator?: string | null;
  model?: string | null;
  market?: StoredMarketItem[] | null;
  headlines?: unknown;
  calc_version?: string | null;
  rules_version?: string | null;
  inconclusive?: boolean;
}

// ---------------------------------------------------------------- store rows

export interface FundRow {
  scheme_code: number;
  name?: string;
  category?: string | null;
  canonical_category?: string | null;
  plan?: string | null;
  benchmark_label?: string | null;
  benchmark_kind?: string | null;
  benchmark_ref?: string | number | null;
  monthly_sip?: number | null;
  active?: boolean;
  added_at?: string;
  amc?: string | null;
  option?: string | null;
  removed_at?: string | null;
}

/** Fund columns accepted by upsertFund: codes and SIP amounts may arrive as form strings. */
export interface FundInput {
  scheme_code?: number | string;
  code?: number | string;
  name?: string;
  category?: string | null;
  canonical_category?: string | null;
  plan?: string | null;
  benchmark_label?: string | null;
  benchmark_kind?: string | null;
  benchmark_ref?: string | number | null;
  monthly_sip?: number | string | null;
  active?: boolean;
  added_at?: string;
  amc?: string | null;
  option?: string | null;
  removed_at?: string | null;
}

export interface NavDailyRow {
  scheme_code: number;
  nav_date: string;
  nav: number;
}

export interface NavDailyInput {
  scheme_code: number | string;
  nav_date: string;
  nav: number | string;
}

export type RunKind = 'daily' | 'weekly' | 'backfill' | 'manual';

export type RunStatus = 'running' | 'ok' | 'partial' | 'error';

export interface RunRow {
  id: number;
  kind?: string;
  started_at?: string;
  finished_at?: string | null;
  status?: string;
  detail?: unknown;
}

/** One change made through the site (QA-22): what, when, the outcome and roughly where from. */
export interface EditLogRow {
  id: number;
  at?: string;
  action?: string;
  method?: string;
  path?: string;
  status?: number | null;
  ok?: boolean | null;
  /** Approximate place from the network (city, region, country); never exact. */
  place?: string | null;
  /** Truncated client address (IPv4 /24, IPv6 /48). Stored, never shown on the site. */
  client?: string | null;
  /** Short device and browser label, not the full user agent. */
  device?: string | null;
  detail?: unknown;
}

export interface EditLogInput {
  action: string;
  method: string;
  path: string;
  status?: number | null;
  ok?: boolean | null;
  place?: string | null;
  client?: string | null;
  device?: string | null;
  detail?: unknown;
  at?: string;
}

export interface RunInput {
  id?: number;
  kind?: RunKind;
  started_at?: string;
  finished_at?: string;
  status?: RunStatus;
  detail?: unknown;
}

export interface PeerReturnsRow {
  scheme_code: number;
  as_of?: string | null;
  wow: number | null;
  mom: number | null;
  ytd: number | null;
  lag_days: number | null;
  fetched_at?: string;
}

// ---------------------------------------------------------------- decision support

export type ExposureKind = 'sector' | 'holding';

/** One disclosed sector weight or holding; every figure carries its disclosure date. */
export interface ExposureRow {
  scheme_code: number;
  as_of: string;
  kind: ExposureKind;
  name: string;
  sector?: string | null;
  weight: number;
  source_url?: string | null;
}

/** An exposure row as the app may hand it over (scheme codes as numbers or numeric strings). */
export type ExposureLike = Omit<ExposureRow, 'scheme_code'> & { scheme_code: number | string };

export type StalenessLevel = 'fresh' | 'aging' | 'stale';

export interface Staleness {
  age_days: number | null;
  level: StalenessLevel;
}

export type SignalDirection = 'up' | 'down' | 'watch';

export type Confidence = 'low' | 'medium' | 'high';

/** meera: her own note; ai: a news item Gemini tagged; system: found by the blind-spot watcher. */
export type Author = 'meera' | 'ai' | 'system';

export interface SignalFields {
  scheme_code: number | null;
  sector: string | null;
  direction: SignalDirection;
  note: string;
  source_url: string | null;
  signal_date: string;
  confidence: Confidence;
  author: Author;
  confirmed: boolean;
}

export interface Signal extends SignalFields {
  id: number;
  created_at: string;
}

export type SignalPatch = Partial<
  Pick<SignalFields, 'direction' | 'confidence' | 'note' | 'source_url' | 'signal_date' | 'confirmed'>
>;

export type DecisionAction = 'continue' | 'watch' | 'reduce' | 'exit';

export interface DecisionFields {
  scheme_code: number;
  action: DecisionAction;
  reason: string;
  check_back_date: string | null;
}

export interface Decision extends DecisionFields {
  id: number;
  created_at: string;
}

export interface BehindPeersParams {
  weeks?: number;
  threshold?: number;
}

export interface YtdGapParams {
  points?: number;
}

/** Meera's rules, by kind. Missing params fall back to the defaults in lib/rules.ts. */
export type RuleSpec =
  | { kind: 'behind_peers_weeks'; params: BehindPeersParams }
  | { kind: 'fund_specific_weeks'; params: BehindPeersParams }
  | { kind: 'ytd_gap_below'; params: YtdGapParams };

export type RuleKind = RuleSpec['kind'];

export type RuleFields = RuleSpec & {
  scheme_code: number | null;
  label: string;
  active: boolean;
};

export type Rule = RuleFields & {
  id: number;
  created_at: string;
};

/** What rule evaluation needs; stored rules carry more. Unknown kinds are reported, never fired. */
export interface RuleLike {
  id?: number;
  /** The app passes codes as strings; stores return numbers. */
  scheme_code?: number | string | null;
  kind: string;
  params?: Readonly<Record<string, unknown>> | null;
  label?: string;
  active?: boolean;
}

export interface RuleResult<R extends RuleLike = RuleLike> {
  rule: R;
  fired: boolean;
  reason: string;
}

/** A value whose keys are known but whose values are checked at runtime (validation boundaries). */
export type Unchecked<T> = { readonly [K in keyof T]?: unknown };

/** Store writes that validate their input: the shape is documented, the values are checked. */
export type ExposureInput = Unchecked<ExposureRow>;
export type SignalInput = Unchecked<SignalFields>;
export type SignalPatchInput = Unchecked<SignalPatch> & Readonly<Record<string, unknown>>;
export type DecisionInput = Unchecked<DecisionFields>;
export type RuleInput = Unchecked<RuleFields>;

export interface ExposureFilter {
  scheme_code?: number | string | null;
}

export interface SignalFilter {
  scheme_code?: number | string | null;
  sector?: string | null;
  limit?: number | string | null;
}

export interface DecisionFilter {
  scheme_code?: number | string | null;
  limit?: number | string | null;
}

export interface RuleFilter {
  scheme_code?: number | string | null;
  activeOnly?: boolean;
}

// ---------------------------------------------------------------- store

export type Backend = 'neon' | 'file' | 'memory';

/** One interface, three backends (lib/store/index.ts). Codes may be numbers or numeric strings. */
export interface Store {
  backend(): Backend;
  listFunds(opts?: { activeOnly?: boolean }): Promise<FundRow[]>;
  getFund(code: number | string): Promise<FundRow | null>;
  upsertFund(fund: FundInput): Promise<FundRow>;
  removeFund(code: number | string): Promise<FundRow | null>;
  saveNavDaily(rows: readonly NavDailyInput[] | null | undefined): Promise<number>;
  getNavDaily(code: number | string, n?: number): Promise<NavDailyRow[]>;
  saveSnapshot(row: SnapshotRow): Promise<SnapshotRow>;
  listSnapshots(code: number | string, n?: number): Promise<SnapshotRow[]>;
  listAllSnapshots(weekEnding?: string): Promise<SnapshotRow[]>;
  saveReport(report: ReportRow): Promise<ReportRow>;
  getLatestReport(): Promise<ReportRow | null>;
  listReports(n?: number): Promise<ReportRow[]>;
  saveRun(run: RunInput): Promise<RunRow>;
  listRuns(n?: number): Promise<RunRow[]>;
  addEdit(row: EditLogInput): Promise<EditLogRow>;
  listEdits(n?: number): Promise<EditLogRow[]>;
  getPeerReturns(key: string): Promise<PeerReturns | null>;
  savePeerReturns(key: string, value: Partial<PeerReturns>): Promise<void>;
  upsertExposure(rows: readonly ExposureInput[] | null | undefined): Promise<number>;
  listExposure(filter?: ExposureFilter): Promise<ExposureRow[]>;
  addSignal(row: SignalInput): Promise<Signal>;
  listSignals(filter?: SignalFilter): Promise<Signal[]>;
  updateSignal(id: number | string, patch: SignalPatchInput): Promise<Signal | null>;
  addDecision(row: DecisionInput): Promise<Decision>;
  listDecisions(filter?: DecisionFilter): Promise<Decision[]>;
  addRule(row: RuleInput): Promise<Rule>;
  listRules(filter?: RuleFilter): Promise<Rule[]>;
  removeRule(id: number | string): Promise<Rule | null>;
}

// ---------------------------------------------------------------- SWP

export interface SwpInput {
  corpus?: number | string;
  monthly?: number | string;
  annualReturnPct?: number | string;
  years?: number | string;
}

export interface SwpResult {
  months_lasted: number | null;
  end_balance: number;
  years_target: number;
}

export interface SwpCase extends SwpResult {
  annualReturnPct: number;
}
