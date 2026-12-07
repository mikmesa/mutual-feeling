// Decision-support helpers for pages and routes: lib modules in one place, input validation with plain
// messages, and small view builders. Server only. Nothing here invents a figure.
import exposureLib from '../../lib/exposure';
import blindspotsLib from '../../lib/blindspots';
import rulesLib from '../../lib/rules';
import swpLib from '../../lib/swp';
import decisionLib from '../../lib/decisionSupport';
import { getStore } from './engine';
import { listFundsView, cleanCode, CODE_MESSAGE } from './funds';

export const { staleness, lookThrough, parseExposureCsv } = exposureLib;
export const { blindSpots, withChecks } = blindspotsLib;
export const { evaluateRules } = rulesLib;
export const { swp, swpCases } = swpLib;
export const { fundDecisionView } = decisionLib;

export const DIRECTIONS = ['up', 'down', 'watch'];
export const CONFIDENCES = ['low', 'medium', 'high'];
export const ACTIONS = ['continue', 'watch', 'reduce', 'exit'];
export const RULE_KINDS = ['behind_peers_weeks', 'ytd_gap_below', 'fund_specific_weeks'];

export function todayIso(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function isIsoDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max + 1) : '');

// Each validator returns { value } or { error } in words Meera can act on.
export function validateSignal(body, codes) {
  const note = clean(body.note, 1000);
  if (!note) return { error: 'Write a note: what you saw or heard, in your own words.' };
  if (note.length > 1000) return { error: 'The note is too long (1000 characters at most).' };
  if (!DIRECTIONS.includes(body.direction)) return { error: 'Choose a direction: up, down or watch.' };
  if (!isIsoDate(body.signal_date)) return { error: 'Give the date of the signal as YYYY-MM-DD.' };
  const confidence = body.confidence === undefined || body.confidence === '' ? 'medium' : body.confidence;
  if (!CONFIDENCES.includes(confidence)) return { error: 'Confidence must be low, medium or high.' };
  const code =
    body.scheme_code === undefined || body.scheme_code === null ? '' : String(body.scheme_code).trim();
  const sector = clean(body.sector, 80);
  if (!code && !sector) return { error: 'Choose a fund or type a sector. One of the two is needed.' };
  if (sector.length > 80) return { error: 'The sector name is too long (80 characters at most).' };
  let scheme_code = null;
  if (code) {
    scheme_code = cleanCode(code);
    if (!scheme_code) return { error: CODE_MESSAGE };
    if (codes && !codes.has(scheme_code)) return { error: 'This fund is not on the list.' };
  }
  const link = clean(body.source_url, 500);
  if (link) {
    let ok = link.length <= 500;
    try {
      ok = ok && /^https?:$/.test(new URL(link).protocol);
    } catch (_) {
      ok = false;
    }
    if (!ok)
      return { error: 'The source link must start with http:// or https:// (500 characters at most).' };
  }
  return {
    value: {
      scheme_code,
      sector: sector || null,
      direction: body.direction,
      note,
      source_url: link || null,
      signal_date: body.signal_date,
      confidence,
      author: 'meera',
      confirmed: true,
    },
  };
}

export function validateDecision(body, codes) {
  const code = cleanCode(body.scheme_code);
  if (!code) return { error: CODE_MESSAGE };
  if (codes && !codes.has(code)) return { error: 'This fund is not on the list.' };
  if (!ACTIONS.includes(body.action)) return { error: 'Choose one of: continue, watch, reduce, exit.' };
  const reason = clean(body.reason, 1000);
  if (!reason) return { error: 'A decision needs a reason. Write in your own words why you chose this.' };
  if (reason.length > 1000) return { error: 'The reason is too long (1000 characters at most).' };
  const check =
    body.check_back_date === undefined || body.check_back_date === null ? '' : body.check_back_date;
  if (check !== '' && !isIsoDate(check))
    return { error: 'The check-back date must be YYYY-MM-DD, or left empty.' };
  return {
    value: { scheme_code: code, action: body.action, reason, check_back_date: check === '' ? null : check },
  };
}

const RULE_DEFAULTS = {
  behind_peers_weeks: { weeks: 4, threshold: 3 },
  ytd_gap_below: { points: -3 },
  fund_specific_weeks: { weeks: 4, threshold: 2 },
};

export function describeRule(kind, p) {
  if (kind === 'behind_peers_weeks')
    return `Behind similar funds in at least ${p.threshold} of the last ${p.weeks} weeks`;
  if (kind === 'ytd_gap_below')
    return `This year so far is ${p.points} points or lower against similar funds`;
  return `The cause was the fund itself in at least ${p.threshold} of the last ${p.weeks} weeks`;
}

export function validateRule(body, codes) {
  if (!RULE_KINDS.includes(body.kind))
    return { error: 'Choose a rule: behind similar funds, year-to-date gap, or fund-specific weeks.' };
  const raw =
    body.params && typeof body.params === 'object' && !Array.isArray(body.params) ? body.params : {};
  const base = RULE_DEFAULTS[body.kind];
  const params = {};
  const int = (k, lo, hi) => {
    const v = raw[k] === undefined || raw[k] === '' ? base[k] : Number(raw[k]);
    if (!Number.isInteger(v) || v < lo || v > hi) return `${k} must be a whole number from ${lo} to ${hi}.`;
    params[k] = v;
    return null;
  };
  let err = null;
  if (body.kind === 'ytd_gap_below') {
    const v = raw.points === undefined || raw.points === '' ? base.points : Number(raw.points);
    if (!Number.isFinite(v) || v > 0 || v < -100) err = 'points must be a number from -100 to 0.';
    else params.points = v;
  } else {
    err = int('weeks', 1, 12) || int('threshold', 1, 12);
    if (!err && params.threshold > params.weeks) err = 'threshold cannot be more than weeks.';
  }
  if (err) return { error: `The rule is not valid: ${err}` };
  let scheme_code = null;
  if (body.scheme_code !== undefined && body.scheme_code !== null && String(body.scheme_code).trim() !== '') {
    scheme_code = cleanCode(body.scheme_code);
    if (!scheme_code) return { error: CODE_MESSAGE };
    if (codes && !codes.has(scheme_code)) return { error: 'This fund is not on the list.' };
  }
  const label = clean(body.label, 120) || describeRule(body.kind, params);
  if (label.length > 120) return { error: 'The rule name is too long (120 characters at most).' };
  return { value: { scheme_code, kind: body.kind, params, label, active: true } };
}

// SWP: every assumption is typed by the user. Returns default to the contract's 4, 8 and 12 only when the
// caller omits them (the form always sends all three).
export function validateSwp(body) {
  const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));
  const corpus = num(body.corpus);
  const monthly = num(body.monthly);
  const years = num(body.years);
  if (!Number.isFinite(corpus) || corpus <= 0 || corpus > 1e12)
    return { error: 'Type the starting corpus in rupees, a number above zero.' };
  if (!Number.isFinite(monthly) || monthly < 0 || monthly > 1e10)
    return { error: 'Type the monthly withdrawal in rupees, zero or more.' };
  if (!Number.isFinite(years) || years <= 0 || years > 100)
    return { error: 'Type the number of years you want the money to last, above 0 and up to 100.' };
  let returns;
  if (body.returns !== undefined) {
    if (!Array.isArray(body.returns) || body.returns.length !== 3)
      return { error: 'Give exactly three annual return cases.' };
    returns = body.returns.map(num);
    if (returns.some((r) => !Number.isFinite(r) || r < 0 || r > 50))
      return { error: 'Each annual return must be a number from 0 to 50.' };
  }
  return { value: { input: { corpus, monthly, years }, returns } };
}

export async function fundCodeSet() {
  return new Set((await listFundsView()).map((f) => f.code));
}

const LEVEL_RANK = { fresh: 0, aging: 1, stale: 2 };
export const worstLevel = (levels) =>
  levels.reduce((w, l) => (LEVEL_RANK[l] > LEVEL_RANK[w] ? l : w), 'fresh');

// Exposure rows shaped for the page: sectors with a staleness level on every figure.
export function exposureView(rows, today = todayIso()) {
  if (!rows || !rows.length) return null;
  const lt = lookThrough(rows);
  const disc = new Map();
  for (const d of lt.disclosure || []) disc.set(String(d.scheme_code), d);
  const lvl = (code) => (disc.get(String(code)) || { level: 'stale' }).level;
  const fresh = (d) => ({ as_of: d.as_of, age_days: d.age_days, level: d.level });
  return {
    sectors: (lt.sectors || []).map((s) => ({
      ...s,
      level: worstLevel((s.byFund || []).map((b) => lvl(b.scheme_code))),
    })),
    overlap: (lt.overlap || []).map((o) => ({
      ...o,
      level: worstLevel((o.funds || []).map((b) => lvl(b.scheme_code))),
    })),
    disclosure: [...disc.values()].map((d) => ({ ...d, ...fresh(d) })),
    levelOf: lvl,
    today,
  };
}

// All data one fund page needs. Rules, signals and decisions come from the store; rules fired, blind spots
// and the outcome since the last decision come from lib (fundDecisionView first, contract functions as fallback).
export async function loadFundDecision(code, today = todayIso()) {
  const store = getStore();
  const fundRow = await store.getFund(code);
  if (!fundRow) return null;
  const [snapshots, allRules, ownSignals, decisions, exposure, runs] = await Promise.all([
    store.listSnapshots(code, 12),
    store.listRules({ activeOnly: true }),
    store.listSignals({ scheme_code: code, limit: 50 }),
    store.listDecisions({ scheme_code: code, limit: 20 }),
    store.listExposure({ scheme_code: code }),
    store.listRuns(30),
  ]);
  // The day the blind-spot watcher last ran (lib/sentinel.ts, inside the daily job).
  const checked = (runs || []).find(
    (r) => r.kind === 'daily' && r.detail && r.detail.sentinel && r.detail.sentinel.checkedOn,
  );
  const checkedOn = checked ? checked.detail.sentinel.checkedOn : null;
  const rules = (allRules || []).filter(
    (r) => r.scheme_code == null || String(r.scheme_code) === String(code),
  );
  const sectors = new Set(
    (exposure || []).filter((r) => r.kind === 'sector').map((r) => String(r.name).toLowerCase()),
  );
  const sectorSignals = sectors.size
    ? (await store.listSignals({ limit: 200 })).filter(
        (s) => s.scheme_code == null && s.sector && sectors.has(String(s.sector).toLowerCase()),
      )
    : [];
  const seen = new Set();
  const signals = [...(ownSignals || []), ...sectorSignals]
    .filter((s) => (seen.has(s.id) ? false : seen.add(s.id)))
    .sort((a, b) => {
      const human = (x) => (x.author === 'meera' || x.confirmed ? 0 : 1);
      return human(a) - human(b) || String(b.signal_date).localeCompare(String(a.signal_date));
    });

  let view;
  try {
    view = await fundDecisionView({
      fund: fundRow,
      snapshots,
      rules,
      signals,
      decisions,
      exposure,
      today,
    });
  } catch (_) {
    view = null;
  }
  const fired = (view && Array.isArray(view.rules) && view.rules) || evaluateRules(rules, snapshots);
  const spots = withChecks(
    (view && (view.blindSpots || view.blind_spots)) || blindSpots(fundRow, { asOf: today }),
    {
      signals: ownSignals || [],
      checkedOn,
    },
  );
  const last = (view && (view.lastDecision || view.last_decision)) || (decisions && decisions[0]) || null;
  return {
    fund: fundRow,
    snapshots,
    rules,
    rulesEvaluated: fired,
    signals: (view && view.signals) || signals,
    decisions: decisions || [],
    lastDecision: last,
    exposure: exposure || [],
    blindSpots: spots,
    label: (view && view.label) || null,
  };
}
