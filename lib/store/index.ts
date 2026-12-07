// Store adapter. One interface, three backends:
//   neon      Postgres on Neon over the HTTP driver (server only). Used when DATABASE_URL is set.
//             Tables come from db/schema.sql (`npm run db:migrate`).
//   file      local JSON at .data/store.json for development without a database.
//   memory    in-process map for tests (and the fallback when the file system is read-only).
// Rows use the column names of db/schema.sql (snake_case) in every backend, so pages and the
// pipeline see the same shape whichever backend is active. Every row handed out is validated against
// lib/schemas.ts, whichever backend produced it.

import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { neon } from '@neondatabase/serverless';
import { Pool } from 'pg';
import {
  decisionSchema,
  exposureRowSchema,
  fundRowSchema,
  localStateSchema,
  navDailyRowSchema,
  parseJson,
  peerReturnsRowSchema,
  reportRowSchema,
  ruleSchema,
  runRowSchema,
  editLogRowSchema,
  signalSchema,
  snapshotRowSchema,
} from '../schemas';
import { errorMessage, field, firstNonZero, isTruthy, text } from '../guards';
import type {
  Backend,
  Confidence,
  Decision,
  DecisionAction,
  DecisionFields,
  DecisionInput,
  Env,
  ExposureInput,
  ExposureKind,
  ExposureRow,
  FundInput,
  FundRow,
  NavDailyRow,
  PeerReturns,
  PeerReturnsRow,
  ReportRow,
  Rule,
  RuleFields,
  RuleInput,
  RuleKind,
  RunRow,
  EditLogRow,
  Signal,
  SignalDirection,
  SignalFields,
  SignalInput,
  SignalPatch,
  SignalPatchInput,
  SnapshotRow,
  Store,
  Author,
} from '../types';

const nowIso = (): string => new Date().toISOString();

function cmp(a: unknown, b: unknown): number {
  const x = text(a);
  const y = text(b);
  if (typeof a === 'number' && typeof b === 'number') return a < b ? 1 : a > b ? -1 : 0;
  return x < y ? 1 : x > y ? -1 : 0;
}
type Comparator<K extends string> = (
  a: Readonly<Partial<Record<K, unknown>>>,
  b: Readonly<Partial<Record<K, unknown>>>,
) => number;
function byDesc<K extends string>(k: K): Comparator<K> {
  return (a, b) => cmp(a[k], b[k]);
}

function stripUndefined(o: object | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o ?? {})) if (v !== undefined) out[k] = v;
  return out;
}

function normFund(f: FundInput, existing: FundRow | undefined): FundRow {
  const row: Record<string, unknown> = { ...existing, ...stripUndefined(f) };
  row.scheme_code = Number(row.scheme_code ?? f.code);
  if (!Number.isFinite(row.scheme_code)) throw new Error('scheme_code is required');
  delete row.code;
  if (row.active === undefined) row.active = true;
  if (!isTruthy(row.added_at)) row.added_at = nowIso();
  if (row.monthly_sip === '' || row.monthly_sip === undefined) row.monthly_sip = null;
  else if (row.monthly_sip !== null) row.monthly_sip = Number(row.monthly_sip);
  return fundRowSchema.parse(row);
}

// ---- decision-support row validation (shared by every backend; never guesses or coerces silently)

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isIsoDate = (v: unknown): v is string =>
  typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
function oneOf<T extends string>(v: unknown, list: readonly T[], what: string): T {
  const hit = list.find((x) => x === v);
  if (hit === undefined) throw new Error(`${what} must be one of ${list.join(', ')}`);
  return hit;
}
const textOrNull = (v: unknown): string | null => {
  if (v == null) return null;
  const s = text(v).trim();
  return s === '' ? null : s;
};
const codeOrNull = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error('scheme_code must be a number');
  return n;
};

export const EXPOSURE_KINDS: readonly ExposureKind[] = ['sector', 'holding'];
export const DIRECTIONS: readonly SignalDirection[] = ['up', 'down', 'watch'];
export const CONFIDENCES: readonly Confidence[] = ['low', 'medium', 'high'];
const AUTHORS: readonly Author[] = ['meera', 'ai', 'system'];
export const ACTIONS: readonly DecisionAction[] = ['continue', 'watch', 'reduce', 'exit'];
export const RULE_KINDS: readonly RuleKind[] = ['behind_peers_weeks', 'ytd_gap_below', 'fund_specific_weeks'];

function normExposureRow(r: ExposureInput | null | undefined): ExposureRow {
  const scheme_code = codeOrNull(r?.scheme_code);
  if (scheme_code == null) throw new Error('exposure: scheme_code is required');
  const asOf = r?.as_of;
  if (!isIsoDate(asOf)) throw new Error('exposure: as_of must be YYYY-MM-DD (the disclosure date)');
  const kind = oneOf(r?.kind, EXPOSURE_KINDS, 'exposure kind');
  const name = textOrNull(r?.name);
  if (!name) throw new Error('exposure: name is required');
  const w = r?.weight;
  const weight = typeof w === 'string' && w.trim() === '' ? NaN : Number(w);
  if (!Number.isFinite(weight) || weight < 0)
    throw new Error('exposure: weight must be a non-negative number');
  return {
    scheme_code,
    as_of: asOf,
    kind,
    name,
    sector: kind === 'sector' ? null : textOrNull(r?.sector),
    weight,
    source_url: textOrNull(r?.source_url),
  };
}

function normSignal(r: SignalInput | null | undefined): SignalFields {
  if (!r || typeof r !== 'object') throw new Error('signal is required');
  const scheme_code = codeOrNull(r.scheme_code);
  const sector = textOrNull(r.sector);
  if (scheme_code == null && !sector) throw new Error('signal needs a scheme_code or a sector');
  const note = textOrNull(r.note);
  if (!note) throw new Error('signal note is required');
  if (!isIsoDate(r.signal_date)) throw new Error('signal_date must be YYYY-MM-DD');
  const author = oneOf(r.author === undefined ? 'meera' : r.author, AUTHORS, 'author');
  return {
    scheme_code,
    sector,
    direction: oneOf(r.direction, DIRECTIONS, 'direction'),
    note,
    source_url: textOrNull(r.source_url),
    signal_date: r.signal_date,
    confidence: oneOf(r.confidence === undefined ? 'medium' : r.confidence, CONFIDENCES, 'confidence'),
    author,
    // Meera's own entries are confirmed by definition; AI items wait for her confirmation.
    confirmed: r.confirmed === undefined ? author === 'meera' : Boolean(r.confirmed),
  };
}

function normSignalPatch(p: SignalPatchInput | null | undefined): SignalPatch {
  const out: SignalPatch = {};
  const src = p ?? {};
  if (src.direction !== undefined) out.direction = oneOf(src.direction, DIRECTIONS, 'direction');
  if (src.confidence !== undefined) out.confidence = oneOf(src.confidence, CONFIDENCES, 'confidence');
  if (src.note !== undefined) {
    const note = textOrNull(src.note);
    if (!note) throw new Error('signal note is required');
    out.note = note;
  }
  if (src.source_url !== undefined) out.source_url = textOrNull(src.source_url);
  if (src.signal_date !== undefined) {
    if (!isIsoDate(src.signal_date)) throw new Error('signal_date must be YYYY-MM-DD');
    out.signal_date = src.signal_date;
  }
  if (src.confirmed !== undefined) out.confirmed = Boolean(src.confirmed);
  return out;
}

function normDecision(r: DecisionInput | null | undefined): DecisionFields {
  if (!r || typeof r !== 'object') throw new Error('decision is required');
  const scheme_code = codeOrNull(r.scheme_code);
  if (scheme_code == null) throw new Error('decision scheme_code is required');
  const reason = textOrNull(r.reason);
  if (!reason) throw new Error('decision reason is required');
  const check = r.check_back_date == null || r.check_back_date === '' ? null : r.check_back_date;
  if (check !== null && !isIsoDate(check)) throw new Error('check_back_date must be YYYY-MM-DD');
  return { scheme_code, action: oneOf(r.action, ACTIONS, 'action'), reason, check_back_date: check };
}

const paramsSchema = z.record(z.string(), z.unknown());
const weeksParamsSchema = z.looseObject({ weeks: z.number().optional(), threshold: z.number().optional() });
const pointsParamsSchema = z.looseObject({ points: z.number().optional() });

function normRule(r: RuleInput | null | undefined): RuleFields {
  if (!r || typeof r !== 'object') throw new Error('rule is required');
  const kind = oneOf(r.kind, RULE_KINDS, 'rule kind');
  const raw = r.params;
  const params =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? paramsSchema.parse(raw) : null;
  if (!params) throw new Error('rule params must be an object');
  const label = textOrNull(r.label);
  if (!label) throw new Error('rule label is required');
  const base = {
    scheme_code: codeOrNull(r.scheme_code),
    label,
    active: r.active === undefined ? true : Boolean(r.active),
  };
  // Numeric settings are checked when the rule is evaluated; a non-number here is a caller bug.
  if (kind === 'ytd_gap_below') return { ...base, kind, params: pointsParamsSchema.parse(params) };
  return { ...base, kind, params: weeksParamsSchema.parse(params) };
}

const exposureKey = (r: ExposureRow): string => `${r.scheme_code}|${r.as_of}|${r.kind}|${r.name}`;
function matchCode(code: number | string | null | undefined): (r: { scheme_code: number | null }) => boolean {
  return (r) => code == null || r.scheme_code === Number(code);
}
const newestFirst = (a: { created_at: string; id: number }, b: { created_at: string; id: number }): number =>
  firstNonZero(byDesc('created_at')(a, b), b.id - a.id);

export function splitPeerKey(key: string): { scheme_code: number; as_of: string } {
  const [code, asOf] = key.split(':');
  return { scheme_code: Number(code), as_of: asOf ?? 'undefined' };
}

const peerOut = (r: PeerReturnsRow): PeerReturns => ({
  wow: r.wow,
  mom: r.mom,
  ytd: r.ytd,
  lagDays: r.lag_days,
});

/** Edit-log entries kept by the memory and file backends (the database keeps one year). */
const EDIT_LOG_KEEP = 2000;

// ---------------------------------------------------------------- memory / file

interface LocalState {
  funds: Record<string, FundRow>;
  nav_daily: Record<string, NavDailyRow>;
  weekly_snapshots: Record<string, SnapshotRow>;
  reports: Record<string, ReportRow>;
  runs: RunRow[];
  edit_log: EditLogRow[];
  peer_returns: Record<string, PeerReturnsRow>;
  exposure: Record<string, ExposureRow>;
  signals: Signal[];
  decisions: Decision[];
  rules: Rule[];
}

const emptyState = (): LocalState => ({
  funds: {},
  nav_daily: {},
  weekly_snapshots: {},
  reports: {},
  runs: [],
  edit_log: [],
  peer_returns: {},
  exposure: {},
  signals: [],
  decisions: [],
  rules: [],
});

/** A copy that shares nothing with the store's state, validated like every other row handed out. */
function out<T>(schema: z.ZodType<T>, x: unknown): T {
  return schema.parse(parseJson(JSON.stringify(x)));
}
function outList<T>(schema: z.ZodType<T>, xs: readonly unknown[]): T[] {
  return xs.map((x) => out(schema, x));
}

export function createLocalStore({ file }: { file?: string } = {}): Store {
  let state = emptyState();
  let mode: Backend = file ? 'file' : 'memory';
  if (file) {
    try {
      if (fs.existsSync(/*turbopackIgnore: true*/ file))
        state = {
          ...state,
          ...localStateSchema.parse(parseJson(fs.readFileSync(/*turbopackIgnore: true*/ file, 'utf8'))),
        };
    } catch (e) {
      console.warn(`[store] could not read ${file}: ${errorMessage(e)}; starting empty`);
    }
  }
  function persist(): void {
    if (mode !== 'file' || !file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
      fs.renameSync(tmp, file);
    } catch (e) {
      console.warn(
        `[store] file system not writable (${text(field(e, 'code')) || errorMessage(e)}); data is now held in memory only`,
      );
      mode = 'memory';
    }
  }
  const nextId = (rows: readonly { id: number }[]): number => rows.reduce((m, x) => Math.max(m, x.id), 0) + 1;

  return {
    backend: () => mode,
    async listFunds({ activeOnly = true } = {}) {
      return outList(
        fundRowSchema,
        Object.values(state.funds)
          .filter((f) => !activeOnly || f.active)
          .sort((a, b) => {
            const x = a.added_at ?? '';
            const y = b.added_at ?? '';
            return x < y ? -1 : x > y ? 1 : a.scheme_code - b.scheme_code;
          }),
      );
    },
    async getFund(code) {
      const f = state.funds[String(Number(code))];
      return f ? out(fundRowSchema, f) : null;
    },
    async upsertFund(fund) {
      const code = Number(fund.scheme_code ?? fund.code);
      const row = normFund(fund, state.funds[String(code)]);
      state.funds[String(row.scheme_code)] = row;
      persist();
      return out(fundRowSchema, row);
    },
    async removeFund(code) {
      const f = state.funds[String(Number(code))];
      if (!f) return null;
      f.active = false;
      f.removed_at = nowIso();
      persist();
      return out(fundRowSchema, f);
    },
    async saveNavDaily(rows) {
      for (const r of rows ?? []) {
        const row = { scheme_code: Number(r.scheme_code), nav_date: r.nav_date, nav: Number(r.nav) };
        state.nav_daily[`${row.scheme_code}|${row.nav_date}`] = row;
      }
      persist();
      return (rows ?? []).length;
    },
    async getNavDaily(code, n = 30) {
      return outList(
        navDailyRowSchema,
        Object.values(state.nav_daily)
          .filter((r) => r.scheme_code === Number(code))
          .sort(byDesc('nav_date'))
          .slice(0, n),
      );
    },
    async saveSnapshot(row) {
      const r = { ...row, scheme_code: row.scheme_code };
      state.weekly_snapshots[`${r.scheme_code}|${r.week_ending}`] = r;
      persist();
      return out(snapshotRowSchema, r);
    },
    async listSnapshots(code, n = 12) {
      return outList(
        snapshotRowSchema,
        Object.values(state.weekly_snapshots)
          .filter((r) => r.scheme_code === Number(code))
          .sort(byDesc('week_ending'))
          .slice(0, n),
      );
    },
    async listAllSnapshots(weekEnding) {
      return outList(
        snapshotRowSchema,
        Object.values(state.weekly_snapshots)
          .filter((r) => !weekEnding || r.week_ending === weekEnding)
          .sort((a, b) => firstNonZero(byDesc('week_ending')(a, b), a.scheme_code - b.scheme_code)),
      );
    },
    async saveReport(report) {
      const r = { created_at: nowIso(), ...report };
      state.reports[r.week_ending] = r;
      persist();
      return out(reportRowSchema, r);
    },
    async getLatestReport() {
      const r = Object.values(state.reports).sort(byDesc('week_ending'))[0];
      return r ? out(reportRowSchema, r) : null;
    },
    async listReports(n = 12) {
      return outList(reportRowSchema, Object.values(state.reports).sort(byDesc('week_ending')).slice(0, n));
    },
    async saveRun(run) {
      let row: RunRow | undefined;
      if (run.id != null) {
        row = state.runs.find((r) => r.id === run.id);
        if (row) Object.assign(row, stripUndefined(run));
      }
      if (!row) {
        const fields = stripUndefined(run);
        row = runRowSchema.parse({
          started_at: nowIso(),
          status: 'running',
          ...fields,
          id: run.id ?? nextId(state.runs),
        });
        state.runs.push(row);
      }
      persist();
      return out(runRowSchema, row);
    },
    async listRuns(n = 20) {
      return outList(
        runRowSchema,
        [...state.runs].sort((a, b) => firstNonZero(byDesc('started_at')(a, b), b.id - a.id)).slice(0, n),
      );
    },
    async addEdit(row) {
      const saved = editLogRowSchema.parse({
        at: nowIso(),
        ...stripUndefined(row),
        id: nextId(state.edit_log),
      });
      state.edit_log.push(saved);
      // Retention: the newest EDIT_LOG_KEEP entries.
      if (state.edit_log.length > EDIT_LOG_KEEP)
        state.edit_log.splice(0, state.edit_log.length - EDIT_LOG_KEEP);
      persist();
      return out(editLogRowSchema, saved);
    },
    async listEdits(n = 100) {
      return outList(
        editLogRowSchema,
        [...state.edit_log].sort((a, b) => firstNonZero(byDesc('at')(a, b), b.id - a.id)).slice(0, n),
      );
    },
    async getPeerReturns(key) {
      const { scheme_code, as_of } = splitPeerKey(key);
      const r = state.peer_returns[`${scheme_code}|${as_of}`];
      return r ? peerOut(r) : null;
    },
    async savePeerReturns(key, value) {
      const { scheme_code, as_of } = splitPeerKey(key);
      state.peer_returns[`${scheme_code}|${as_of}`] = {
        scheme_code,
        as_of,
        wow: value.wow ?? null,
        mom: value.mom ?? null,
        ytd: value.ytd ?? null,
        lag_days: value.lagDays ?? null,
        fetched_at: nowIso(),
      };
      persist();
    },

    // ---- decision support
    async upsertExposure(rows) {
      const clean = (rows ?? []).map(normExposureRow); // validate everything before writing anything
      for (const r of clean) state.exposure[exposureKey(r)] = r;
      persist();
      return clean.length;
    },
    async listExposure({ scheme_code } = {}) {
      return outList(
        exposureRowSchema,
        Object.values(state.exposure)
          .filter(matchCode(scheme_code))
          .sort((a, b) =>
            firstNonZero(
              a.scheme_code - b.scheme_code,
              byDesc('as_of')(a, b),
              b.weight - a.weight,
              a.name < b.name ? -1 : 1,
            ),
          ),
      );
    },
    async addSignal(row) {
      const r: Signal = { ...normSignal(row), id: nextId(state.signals), created_at: nowIso() };
      state.signals.push(r);
      persist();
      return out(signalSchema, r);
    },
    async listSignals({ scheme_code, sector, limit } = {}) {
      const rows = state.signals
        .filter(matchCode(scheme_code))
        .filter((r) => !sector || r.sector === sector)
        .sort(newestFirst);
      return outList(signalSchema, isTruthy(limit) ? rows.slice(0, Number(limit)) : rows);
    },
    async updateSignal(id, patch) {
      const r = state.signals.find((x) => x.id === Number(id));
      if (!r) return null;
      Object.assign(r, normSignalPatch(patch));
      persist();
      return out(signalSchema, r);
    },
    async addDecision(row) {
      const r: Decision = { ...normDecision(row), id: nextId(state.decisions), created_at: nowIso() };
      state.decisions.push(r);
      persist();
      return out(decisionSchema, r);
    },
    async listDecisions({ scheme_code, limit } = {}) {
      const rows = state.decisions.filter(matchCode(scheme_code)).sort(newestFirst);
      return outList(decisionSchema, isTruthy(limit) ? rows.slice(0, Number(limit)) : rows);
    },
    async addRule(row) {
      const r: Rule = { ...normRule(row), id: nextId(state.rules), created_at: nowIso() };
      state.rules.push(r);
      persist();
      return out(ruleSchema, r);
    },
    async listRules({ scheme_code, activeOnly = false } = {}) {
      return outList(
        ruleSchema,
        state.rules
          .filter(matchCode(scheme_code))
          .filter((r) => !activeOnly || r.active)
          .sort((a, b) => a.id - b.id),
      );
    },
    async removeRule(id) {
      const r = state.rules.find((x) => x.id === Number(id));
      if (!r) return null;
      r.active = false;
      persist();
      return out(ruleSchema, r);
    },
  };
}

// ---------------------------------------------------------------- neon (Postgres over HTTP)

/** Runs one parameterised SQL statement and returns its rows. The Neon HTTP driver in production. */
export type SqlQuery = (text: string, params: readonly unknown[]) => Promise<readonly unknown[]>;

/** Columns per table, in schema order. Only these names ever reach SQL as identifiers. */
const COLUMNS = {
  funds: [
    'scheme_code',
    'name',
    'category',
    'canonical_category',
    'plan',
    'benchmark_label',
    'benchmark_kind',
    'benchmark_ref',
    'monthly_sip',
    'active',
    'added_at',
    'amc',
    'option',
    'removed_at',
  ],
  nav_daily: ['scheme_code', 'nav_date', 'nav'],
  weekly_snapshots: [
    'scheme_code',
    'week_ending',
    'nav',
    'as_of',
    'wow',
    'mom',
    'ytd',
    'bm_wow',
    'bm_mom',
    'bm_ytd',
    'cat_wow',
    'cat_mom',
    'cat_ytd',
    'peer_count',
    'market',
    'segment',
    'selection',
    'attribution',
    'lag_days',
    'notes',
  ],
  reports: [
    'week_ending',
    'created_at',
    'label',
    'reason',
    'headline',
    'body',
    'generator',
    'model',
    'market',
    'headlines',
    'calc_version',
    'rules_version',
    'inconclusive',
  ],
  runs: ['kind', 'started_at', 'finished_at', 'status', 'detail'],
  edit_log: ['at', 'action', 'method', 'path', 'status', 'ok', 'place', 'client', 'device', 'detail'],
  peer_returns: ['scheme_code', 'as_of', 'wow', 'mom', 'ytd', 'lag_days', 'fetched_at'],
  exposure: ['scheme_code', 'as_of', 'kind', 'name', 'sector', 'weight', 'source_url'],
  signals: [
    'scheme_code',
    'sector',
    'direction',
    'note',
    'source_url',
    'signal_date',
    'confidence',
    'author',
    'confirmed',
  ],
  decisions: ['scheme_code', 'action', 'reason', 'check_back_date'],
  rules: ['scheme_code', 'kind', 'params', 'label', 'active'],
} as const satisfies Record<string, readonly string[]>;
type Table = keyof typeof COLUMNS;

const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * createNeonStore({ query, schema }). Reads select `row_to_json(t)`, so numeric columns come back as
 * numbers, dates as YYYY-MM-DD and jsonb as objects: the same shape the file store holds. Writes go
 * through `jsonb_populate_recordset`, which casts JSON values to the column types in one statement, and
 * only the columns present in the input are written, so a partial update never blanks other columns.
 */
export function createNeonStore({ query, schema = 'public' }: { query: SqlQuery; schema?: string }): Store {
  if (!SCHEMA_NAME.test(schema)) throw new Error(`schema name "${schema}" is not a plain identifier`);
  const t = (table: Table): string => `"${schema}"."${table}"`;

  async function run(text: string, params: readonly unknown[], what: string): Promise<unknown[]> {
    try {
      const rows = await query(text, params);
      return rows.map((r) => field(r, 'r'));
    } catch (e) {
      throw new Error(`Neon ${what}: ${errorMessage(e)}`, { cause: e });
    }
  }
  const rowsOf = <T>(schema2: z.ZodType<T>, xs: readonly unknown[]): T[] => xs.map((x) => schema2.parse(x));
  const firstOf = <T>(schema2: z.ZodType<T>, xs: readonly unknown[]): T | null =>
    xs.length > 0 ? schema2.parse(xs[0]) : null;
  const mustFirst = <T>(schema2: z.ZodType<T>, xs: readonly unknown[], what: string): T => {
    const row = firstOf(schema2, xs);
    if (row === null) throw new Error(`Neon returned no row for ${what}`);
    return row;
  };
  const select = (
    table: Table,
    where: string,
    order: string,
    params: readonly unknown[] = [],
    limit?: number,
  ): Promise<unknown[]> =>
    run(
      `select row_to_json(x) as r from ${t(table)} x${where ? ` where ${where}` : ''}${order ? ` order by ${order}` : ''}${
        limit == null ? '' : ` limit ${Math.max(0, Math.trunc(limit))}`
      }`,
      params,
      `select ${table}`,
    );

  /** The input's keys that are real columns of the table, in schema order. */
  function columnsOf(table: Table, rows: readonly Record<string, unknown>[]): string[] {
    const present = new Set(rows.flatMap((r) => Object.keys(r)));
    return COLUMNS[table].filter((c) => present.has(c));
  }
  async function upsert(
    table: Table,
    key: readonly string[],
    rows: readonly Record<string, unknown>[],
  ): Promise<unknown[]> {
    if (rows.length === 0) return [];
    // Postgres refuses one INSERT ... ON CONFLICT that touches the same row twice. The other backends keep
    // the last row for a key, so do the same here before sending the batch.
    const byKey = new Map<string, Record<string, unknown>>();
    for (const r of rows) byKey.set(JSON.stringify(key.map((c) => r[c] ?? null)), r);
    rows = [...byKey.values()];
    const cols = columnsOf(table, rows);
    const list = cols.map((c) => `"${c}"`).join(', ');
    const rest = cols.filter((c) => !key.includes(c));
    const onConflict =
      rest.length > 0
        ? `do update set ${rest.map((c) => `"${c}" = excluded."${c}"`).join(', ')}`
        : 'do nothing';
    return run(
      `insert into ${t(table)} as x (${list}) select ${list} from jsonb_populate_recordset(null::${t(table)}, $1::jsonb)
       on conflict (${key.map((c) => `"${c}"`).join(', ')}) ${onConflict} returning row_to_json(x) as r`,
      [JSON.stringify(rows)],
      `upsert ${table}`,
    );
  }
  async function insert(table: Table, row: Record<string, unknown>): Promise<unknown[]> {
    const cols = columnsOf(table, [row]);
    const list = cols.map((c) => `"${c}"`).join(', ');
    return run(
      `insert into ${t(table)} as x (${list}) select ${list} from jsonb_populate_record(null::${t(table)}, $1::jsonb)
       returning row_to_json(x) as r`,
      [JSON.stringify(row)],
      `insert ${table}`,
    );
  }
  async function update(
    table: Table,
    where: string,
    whereParams: readonly unknown[],
    patch: Record<string, unknown>,
  ): Promise<unknown[]> {
    const cols = columnsOf(table, [patch]);
    // `where` numbers its parameters from $2 ($1 is the patch). With nothing to change, read the row back.
    if (cols.length === 0)
      return select(
        table,
        where.replace(/\$(\d+)/g, (_, n: string) => `$${Number(n) - 1}`),
        '',
        whereParams,
      );
    const list = cols.map((c) => `"${c}"`).join(', ');
    return run(
      `update ${t(table)} as x set (${list}) = (select ${list} from jsonb_populate_record(null::${t(table)}, $1::jsonb))
       where ${where} returning row_to_json(x) as r`,
      [JSON.stringify(patch), ...whereParams],
      `update ${table}`,
    );
  }

  return {
    backend: () => 'neon',
    async listFunds({ activeOnly = true } = {}) {
      return rowsOf(
        fundRowSchema,
        await select('funds', activeOnly ? 'active' : '', 'added_at asc, scheme_code asc'),
      );
    },
    async getFund(code) {
      return firstOf(fundRowSchema, await select('funds', 'scheme_code = $1', '', [Number(code)], 1));
    },
    async upsertFund(fund) {
      const row = stripUndefined(fund);
      row.scheme_code = Number(row.scheme_code ?? row.code);
      delete row.code;
      if (!Number.isFinite(row.scheme_code)) throw new Error('scheme_code is required');
      if (row.monthly_sip === '') row.monthly_sip = null;
      else if (row.monthly_sip != null) row.monthly_sip = Number(row.monthly_sip);
      // A partial update (for example only the plan) must not go through INSERT, where Postgres checks
      // NOT NULL on name before ON CONFLICT is reached. Update first; insert only a fund that is new.
      const { scheme_code, ...patch } = row;
      const updated = await update('funds', 'scheme_code = $2', [scheme_code], patch);
      if (updated.length > 0) return mustFirst(fundRowSchema, updated, 'funds');
      return mustFirst(fundRowSchema, await insert('funds', row), 'funds');
    },
    async removeFund(code) {
      return firstOf(
        fundRowSchema,
        await update('funds', 'scheme_code = $2', [Number(code)], { active: false, removed_at: nowIso() }),
      );
    },
    async saveNavDaily(rows) {
      const clean = (rows ?? []).map((r) => ({
        scheme_code: Number(r.scheme_code),
        nav_date: r.nav_date,
        nav: Number(r.nav),
      }));
      await upsert('nav_daily', ['scheme_code', 'nav_date'], clean);
      return clean.length;
    },
    async getNavDaily(code, n = 30) {
      return rowsOf(
        navDailyRowSchema,
        await select('nav_daily', 'scheme_code = $1', 'nav_date desc', [Number(code)], n),
      );
    },
    async saveSnapshot(row) {
      const rows = await upsert('weekly_snapshots', ['scheme_code', 'week_ending'], [stripUndefined(row)]);
      return mustFirst(snapshotRowSchema, rows, 'weekly_snapshots');
    },
    async listSnapshots(code, n = 12) {
      return rowsOf(
        snapshotRowSchema,
        await select('weekly_snapshots', 'scheme_code = $1', 'week_ending desc', [Number(code)], n),
      );
    },
    async listAllSnapshots(weekEnding) {
      return rowsOf(
        snapshotRowSchema,
        weekEnding
          ? await select('weekly_snapshots', 'week_ending = $1::date', 'week_ending desc, scheme_code asc', [
              weekEnding,
            ])
          : await select('weekly_snapshots', '', 'week_ending desc, scheme_code asc'),
      );
    },
    async saveReport(report) {
      return mustFirst(
        reportRowSchema,
        await upsert('reports', ['week_ending'], [stripUndefined(report)]),
        'reports',
      );
    },
    async getLatestReport() {
      return firstOf(reportRowSchema, await select('reports', '', 'week_ending desc', [], 1));
    },
    async listReports(n = 12) {
      return rowsOf(reportRowSchema, await select('reports', '', 'week_ending desc', [], n));
    },
    async saveRun(run) {
      const { id, ...rest } = stripUndefined(run);
      if (id != null)
        return mustFirst(runRowSchema, await update('runs', 'id = $2', [Number(id)], rest), 'runs');
      return mustFirst(runRowSchema, await insert('runs', { status: 'running', ...rest }), 'runs');
    },
    async listRuns(n = 20) {
      return rowsOf(runRowSchema, await select('runs', '', 'started_at desc, id desc', [], n));
    },
    async addEdit(row) {
      const saved = mustFirst(editLogRowSchema, await insert('edit_log', stripUndefined(row)), 'edit_log');
      // Retention: one year. Cheap: the table is small and indexed on `at`.
      await run(`delete from ${t('edit_log')} where at < now() - interval '365 days'`, [], 'prune edit_log');
      return saved;
    },
    async listEdits(n = 100) {
      return rowsOf(editLogRowSchema, await select('edit_log', '', 'at desc, id desc', [], n));
    },
    async getPeerReturns(key) {
      const { scheme_code, as_of } = splitPeerKey(key);
      const r = firstOf(
        peerReturnsRowSchema,
        await select('peer_returns', 'scheme_code = $1 and as_of = $2::date', '', [scheme_code, as_of], 1),
      );
      return r ? peerOut(r) : null;
    },
    async savePeerReturns(key, value) {
      const { scheme_code, as_of } = splitPeerKey(key);
      await upsert(
        'peer_returns',
        ['scheme_code', 'as_of'],
        [
          {
            scheme_code,
            as_of,
            wow: value.wow ?? null,
            mom: value.mom ?? null,
            ytd: value.ytd ?? null,
            lag_days: value.lagDays ?? null,
            fetched_at: nowIso(),
          },
        ],
      );
    },

    // ---- decision support
    async upsertExposure(rows) {
      const clean = (rows ?? []).map(normExposureRow); // validate everything before writing anything
      await upsert(
        'exposure',
        ['scheme_code', 'as_of', 'kind', 'name'],
        clean.map((r) => ({ ...r })),
      );
      return clean.length;
    },
    async listExposure({ scheme_code } = {}) {
      return rowsOf(
        exposureRowSchema,
        scheme_code == null
          ? await select('exposure', '', 'scheme_code asc, as_of desc, weight desc, name asc')
          : await select('exposure', 'scheme_code = $1', 'as_of desc, weight desc, name asc', [
              Number(scheme_code),
            ]),
      );
    },
    async addSignal(row) {
      return mustFirst(signalSchema, await insert('signals', { ...normSignal(row) }), 'signals');
    },
    async listSignals({ scheme_code, sector, limit } = {}) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (scheme_code != null) where.push(`scheme_code = $${params.push(Number(scheme_code))}`);
      if (sector) where.push(`sector = $${params.push(sector)}`);
      return rowsOf(
        signalSchema,
        await select(
          'signals',
          where.join(' and '),
          'created_at desc, id desc',
          params,
          isTruthy(limit) ? Number(limit) : undefined,
        ),
      );
    },
    async updateSignal(id, patch) {
      return firstOf(
        signalSchema,
        await update('signals', 'id = $2', [Number(id)], { ...normSignalPatch(patch) }),
      );
    },
    async addDecision(row) {
      return mustFirst(decisionSchema, await insert('decisions', { ...normDecision(row) }), 'decisions');
    },
    async listDecisions({ scheme_code, limit } = {}) {
      return rowsOf(
        decisionSchema,
        await select(
          'decisions',
          scheme_code == null ? '' : 'scheme_code = $1',
          'created_at desc, id desc',
          scheme_code == null ? [] : [Number(scheme_code)],
          isTruthy(limit) ? Number(limit) : undefined,
        ),
      );
    },
    async addRule(row) {
      return mustFirst(ruleSchema, await insert('rules', { ...normRule(row) }), 'rules');
    },
    async listRules({ scheme_code, activeOnly = false } = {}) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (scheme_code != null) where.push(`scheme_code = $${params.push(Number(scheme_code))}`);
      if (activeOnly) where.push('active');
      return rowsOf(ruleSchema, await select('rules', where.join(' and '), 'id asc', params));
    },
    async removeRule(id) {
      return firstOf(ruleSchema, await update('rules', 'id = $2', [Number(id)], { active: false }));
    },
  };
}

/** The production query function: Neon's HTTP driver, one round trip per statement, no pool to manage. */
export function neonQuery(url: string): SqlQuery {
  const sql = neon(url);
  return async (text, params) => sql.query(text, [...params]);
}

/**
 * Any other Postgres (Supabase in production): node-postgres with a one-connection pool, reused across
 * requests in one serverless instance. Use the Supabase transaction pooler (port 6543). Parameters are
 * always bound, never interpolated.
 */
declare global {
  var __mfPgPools: Record<string, Pool> | undefined;
}
export function pgQuery(url: string): SqlQuery {
  const pools = (globalThis.__mfPgPools ??= {});
  const local = /@(localhost|127\.0\.0\.1)(:|\/)/.test(url);
  const pool = (pools[url] ??= new Pool({
    connectionString: url.replace(/[?&]sslmode=[^&]*/, ''),
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 20_000,
    ssl: local ? undefined : { rejectUnauthorized: false },
  }));
  return async (text, params) => (await pool.query(text, [...params])).rows as unknown[];
}

/** Neon URLs keep the Neon HTTP driver; every other Postgres URL (Supabase) uses node-postgres. */
export function queryFor(url: string): SqlQuery {
  return /\.neon\.tech\b/.test(url) ? neonQuery(url) : pgQuery(url);
}

// ---------------------------------------------------------------- factory

declare global {
  // Shared across module copies: Next.js may bundle this file once per route.
  var __meeraMemoryStore: Record<string, Store> | undefined;
}
const memoryStores: Record<string, Store> = (globalThis.__meeraMemoryStore ??= {});

function shared(key: string, make: () => Store): Store {
  const existing = memoryStores[key];
  if (existing) return existing;
  const made = make();
  memoryStores[key] = made;
  return made;
}

export interface CreateStoreOptions {
  env?: Env;
  backend?: Backend;
  file?: string;
  /** Replaces the Neon driver (unit tests). */
  query?: SqlQuery;
  /** Postgres schema for the Neon backend; defaults to DATABASE_SCHEMA or public. */
  schema?: string;
  fresh?: boolean;
}

/**
 * createStore({ env, backend, file, query, schema }).
 * backend: force 'neon' | 'file' | 'memory'. Default: neon when DATABASE_URL is set; memory under
 * NODE_ENV=test; otherwise the local file. A fresh memory store is returned when `fresh: true`.
 */
export function createStore({
  env = process.env,
  backend,
  file,
  query,
  schema,
  fresh = false,
}: CreateStoreOptions = {}): Store {
  const want: Backend =
    backend ??
    (env.DATABASE_URL ? 'neon' : env.NODE_ENV === 'test' || env.STORE === 'memory' ? 'memory' : 'file');
  if (want === 'neon') {
    if (!query && !env.DATABASE_URL) throw new Error('Neon backend needs DATABASE_URL');
    return createNeonStore({
      query: query ?? queryFor(env.DATABASE_URL ?? ''),
      schema: schema ?? (env.DATABASE_SCHEMA || 'public'),
    });
  }
  if (want === 'memory') {
    if (fresh) return createLocalStore();
    // Shared per process so every route in one Next.js server sees the same data.
    return shared('default', () => createLocalStore());
  }
  const f = file || env.STORE_FILE || path.join(process.cwd(), '.data', 'store.json');
  return shared(f, () => createLocalStore({ file: f }));
}

/** Namespace default export for the JavaScript app, which imports this module as a default. */
const storeModule = {
  createStore,
  createLocalStore,
  createNeonStore,
  splitPeerKey,
  EXPOSURE_KINDS,
  DIRECTIONS,
  CONFIDENCES,
  ACTIONS,
  RULE_KINDS,
};
export default storeModule;
