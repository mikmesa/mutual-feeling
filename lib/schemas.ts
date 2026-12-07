// Runtime validation for store rows. Every row that comes back from Neon (row_to_json), from the
// local JSON file, or out of the in-memory store is parsed here before the engine sees it, so a renamed or
// retyped column fails loudly instead of flowing on as a wrong value. Objects are "loose": columns the
// engine does not read are kept as they are, so the pages still receive the whole row.

import { z } from 'zod';
import type {
  Decision,
  ExposureRow,
  FundRow,
  NavDailyRow,
  PeerReturnsRow,
  ReportRow,
  Rule,
  RunRow,
  EditLogRow,
  Signal,
  SnapshotRow,
  StoredMarketItem,
  StoredReportBody,
  StoredReportFund,
  StoredSnapshotNotes,
} from './types';

const num = z.number();
const optNum = z.number().nullish();
const optStr = z.string().nullish();

export const fundRowSchema: z.ZodType<FundRow> = z.looseObject({
  scheme_code: num,
  name: z.string().optional(),
  category: optStr,
  canonical_category: optStr,
  plan: optStr,
  benchmark_label: optStr,
  benchmark_kind: optStr,
  benchmark_ref: z.union([z.string(), z.number()]).nullish(),
  monthly_sip: optNum,
  active: z.boolean().optional(),
  added_at: z.string().optional(),
  amc: optStr,
  option: optStr,
  removed_at: optStr,
});

export const navDailyRowSchema: z.ZodType<NavDailyRow> = z.looseObject({
  scheme_code: num,
  nav_date: z.string(),
  nav: num,
});

const storedNotesSchema: z.ZodType<StoredSnapshotNotes> = z.looseObject({
  name: z.string().optional(),
  category: z.string().optional(),
  canonicalCategory: z.string().optional(),
  kind: z.string().optional(),
  plan: optStr,
  benchmarkLabel: optStr,
  benchmarkKind: optStr,
  benchmarkRef: z.unknown().optional(),
  benchmarkNote: optStr,
  benchmarkError: optStr,
  categoryMean: z.unknown().optional(),
  peerNote: optStr,
  peers: z.array(num).optional(),
  windows: z.unknown().optional(),
  bases: z.unknown().optional(),
  attribution: z.unknown().optional(),
  caveats: z.array(z.string()).optional(),
});

export const snapshotRowSchema: z.ZodType<SnapshotRow> = z.looseObject({
  scheme_code: num,
  week_ending: z.string(),
  nav: optNum,
  as_of: optStr,
  wow: optNum,
  mom: optNum,
  ytd: optNum,
  bm_wow: optNum,
  bm_mom: optNum,
  bm_ytd: optNum,
  cat_wow: optNum,
  cat_mom: optNum,
  cat_ytd: optNum,
  peer_count: optNum,
  market: optNum,
  segment: optNum,
  selection: optNum,
  attribution: optStr,
  lag_days: optNum,
  notes: storedNotesSchema.optional(),
});

const storedReportFundSchema: z.ZodType<StoredReportFund> = z.looseObject({
  schemeCode: z.union([z.number(), z.string()]).optional(),
  name: z.string().optional(),
  shortName: z.string().optional(),
  sentences: z.array(z.string()).optional(),
});

const storedReportBodySchema: z.ZodType<StoredReportBody> = z.looseObject({
  funds: z.array(storedReportFundSchema).optional(),
  footer: z.string().optional(),
  attempts: z
    .array(
      z.looseObject({
        ok: z.boolean().optional(),
        violations: z.array(z.string()).optional(),
        error: z.string().nullish(),
      }),
    )
    .optional(),
  watch: z.array(z.number()).optional(),
  changes: z
    .array(
      z.object({
        kind: z.enum([
          'first',
          'label',
          'watch_on',
          'watch_off',
          'rule_fired',
          'check_back',
          'exposure',
          'notice',
          'stale',
        ]),
        code: z.number().optional(),
        text: z.string(),
      }),
    )
    .optional(),
  rulesFired: z.array(z.string()).optional(),
  exposureAsOf: z.record(z.string(), z.string()).optional(),
});

const storedMarketItemSchema: z.ZodType<StoredMarketItem> = z.looseObject({
  key: z.string().optional(),
  label: z.string(),
  wow: z.number().nullable(),
  mom: optNum,
  ytd: optNum,
  asOf: optStr,
  kind: optStr,
  note: z.string().optional(),
  stale: z.boolean().optional(),
});

export const reportRowSchema: z.ZodType<ReportRow> = z.looseObject({
  week_ending: z.string(),
  created_at: z.string().optional(),
  label: z.string().optional(),
  reason: optStr,
  headline: optStr,
  body: storedReportBodySchema.optional(),
  generator: optStr,
  model: optStr,
  market: z.array(storedMarketItemSchema).nullish(),
  headlines: z.unknown().optional(),
});

export const runRowSchema: z.ZodType<RunRow> = z.looseObject({
  id: num,
  kind: z.string().optional(),
  started_at: z.string().optional(),
  finished_at: optStr,
  status: z.string().optional(),
  detail: z.unknown().optional(),
});

export const editLogRowSchema: z.ZodType<EditLogRow> = z.looseObject({
  id: num,
  at: z.string().optional(),
  action: z.string().optional(),
  method: z.string().optional(),
  path: z.string().optional(),
  status: z.number().nullish(),
  ok: z.boolean().nullish(),
  place: optStr,
  client: optStr,
  device: optStr,
  detail: z.unknown().optional(),
});

export const peerReturnsRowSchema: z.ZodType<PeerReturnsRow> = z.looseObject({
  scheme_code: num,
  as_of: z.string().optional(),
  wow: z.number().nullable(),
  mom: z.number().nullable(),
  ytd: z.number().nullable(),
  lag_days: z.number().nullable(),
  fetched_at: z.string().optional(),
});

export const exposureRowSchema: z.ZodType<ExposureRow> = z.looseObject({
  scheme_code: num,
  as_of: z.string(),
  kind: z.enum(['sector', 'holding']),
  name: z.string(),
  sector: optStr,
  weight: num,
  source_url: optStr,
});

export const signalSchema: z.ZodType<Signal> = z.looseObject({
  id: num,
  created_at: z.string(),
  scheme_code: z.number().nullable(),
  sector: z.string().nullable(),
  direction: z.enum(['up', 'down', 'watch']),
  note: z.string(),
  source_url: z.string().nullable(),
  signal_date: z.string(),
  confidence: z.enum(['low', 'medium', 'high']),
  author: z.enum(['meera', 'ai', 'system']),
  confirmed: z.boolean(),
});

export const decisionSchema: z.ZodType<Decision> = z.looseObject({
  id: num,
  created_at: z.string(),
  scheme_code: num,
  action: z.enum(['continue', 'watch', 'reduce', 'exit']),
  reason: z.string(),
  check_back_date: z.string().nullable(),
});

const ruleBase = {
  id: num,
  created_at: z.string(),
  scheme_code: z.number().nullable(),
  label: z.string(),
  active: z.boolean(),
};
const weeksParams = z.looseObject({ weeks: z.number().optional(), threshold: z.number().optional() });

export const ruleSchema: z.ZodType<Rule> = z.discriminatedUnion('kind', [
  z.looseObject({ ...ruleBase, kind: z.literal('behind_peers_weeks'), params: weeksParams }),
  z.looseObject({ ...ruleBase, kind: z.literal('fund_specific_weeks'), params: weeksParams }),
  z.looseObject({
    ...ruleBase,
    kind: z.literal('ytd_gap_below'),
    params: z.looseObject({ points: z.number().optional() }),
  }),
]);

/** The local store's file: every table optional, so a file written before a table existed still loads. */
export const localStateSchema = z.looseObject({
  funds: z.record(z.string(), fundRowSchema).optional(),
  nav_daily: z.record(z.string(), navDailyRowSchema).optional(),
  weekly_snapshots: z.record(z.string(), snapshotRowSchema).optional(),
  reports: z.record(z.string(), reportRowSchema).optional(),
  runs: z.array(runRowSchema).optional(),
  edit_log: z.array(editLogRowSchema).optional(),
  peer_returns: z.record(z.string(), peerReturnsRowSchema).optional(),
  exposure: z.record(z.string(), exposureRowSchema).optional(),
  signals: z.array(signalSchema).optional(),
  decisions: z.array(decisionSchema).optional(),
  rules: z.array(ruleSchema).optional(),
});

/** JSON.parse into `unknown`, so the caller has to validate before using the value. */
export function parseJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  return value;
}
