// In-memory store seeded from test/fixtures-web, used when DEMO_FIXTURE=1 (Selenium, smoke test, Lighthouse).
// It implements the same contract as lib/store/index.js so pages and routes cannot tell the difference,
// except that backend() answers 'memory'. Adds and removes live only until the server restarts.
import fundsSeed from '../../test/fixtures-web/funds.json';
import snapshotsSeed from '../../test/fixtures-web/snapshots.json';
import reportsSeed from '../../test/fixtures-web/reports.json';
import runsSeed from '../../test/fixtures-web/runs.json';
import previewsSeed from '../../test/fixtures-web/previews.json';

const clone = (o) => JSON.parse(JSON.stringify(o));
const byWeekDesc = (a, b) => String(b.week_ending).localeCompare(String(a.week_ending));

export function createFixtureStore() {
  const funds = new Map(clone(fundsSeed).map((f) => [String(f.scheme_code), f]));
  const snapshots = clone(snapshotsSeed);
  const reports = clone(reportsSeed).sort(byWeekDesc);
  const runs = clone(runsSeed);
  // Decision-support tables start empty: no exposure, signal or decision is ever invented.
  const exposure = new Map();
  const signals = [];
  const decisions = [];
  const rules = [];
  const edits = [];
  let nextId = 1;
  const newestFirst = (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id;
  return {
    backend: () => 'memory',
    async listFunds({ activeOnly = false } = {}) {
      return [...funds.values()].filter((f) => !activeOnly || f.active !== false);
    },
    async getFund(code) {
      return funds.get(String(code)) || null;
    },
    async upsertFund(fund) {
      const code = String(fund.scheme_code);
      const next = { ...(funds.get(code) || {}), ...fund, scheme_code: code };
      funds.set(code, next);
      return next;
    },
    async removeFund(code) {
      return funds.delete(String(code));
    },
    async listSnapshots(code, n = 12) {
      return snapshots
        .filter((s) => String(s.scheme_code) === String(code))
        .sort(byWeekDesc)
        .slice(0, n);
    },
    async listAllSnapshots(weekEnding) {
      return snapshots.filter((s) => s.week_ending === weekEnding);
    },
    async getLatestReport() {
      return reports[0] || null;
    },
    async listReports(n = 12) {
      return reports.slice(0, n);
    },
    async listRuns(n = 10) {
      return runs.slice(0, n);
    },
    async addEdit(row) {
      const saved = { at: new Date().toISOString(), detail: {}, ...row, id: edits.length + 1 };
      edits.unshift(saved);
      return clone(saved);
    },
    async listEdits(n = 100) {
      return clone(edits.slice(0, n));
    },
    async recordRun(run) {
      runs.unshift({ id: runs.length + 1, ...run });
    },
    async upsertExposure(rows) {
      for (const r of rows || []) {
        const row = { ...r, scheme_code: String(r.scheme_code), sector: r.sector || null };
        exposure.set([row.scheme_code, row.as_of, row.kind, row.name].join('|'), row);
      }
      return (rows || []).length;
    },
    async listExposure({ scheme_code: code } = {}) {
      return clone([...exposure.values()].filter((r) => !code || r.scheme_code === String(code)));
    },
    async addSignal(row) {
      const saved = { confirmed: false, ...clone(row), id: nextId++, created_at: new Date().toISOString() };
      signals.push(saved);
      return clone(saved);
    },
    async listSignals({ scheme_code: code, sector, limit } = {}) {
      const out = signals
        .filter((s) => !code || String(s.scheme_code) === String(code))
        .filter((s) => !sector || String(s.sector || '').toLowerCase() === String(sector).toLowerCase())
        .sort(newestFirst);
      return clone(limit ? out.slice(0, limit) : out);
    },
    async updateSignal(id, patch) {
      const s = signals.find((x) => String(x.id) === String(id));
      if (!s) return null;
      Object.assign(s, clone(patch));
      return clone(s);
    },
    async addDecision(row) {
      const saved = { ...clone(row), id: nextId++, created_at: new Date().toISOString() };
      decisions.push(saved);
      return clone(saved);
    },
    async listDecisions({ scheme_code: code, limit } = {}) {
      const out = decisions.filter((d) => !code || String(d.scheme_code) === String(code)).sort(newestFirst);
      return clone(limit ? out.slice(0, limit) : out);
    },
    async addRule(row) {
      const saved = { active: true, ...clone(row), id: nextId++, created_at: new Date().toISOString() };
      rules.push(saved);
      return clone(saved);
    },
    async listRules({ scheme_code: code, activeOnly = false } = {}) {
      return clone(
        rules.filter(
          (r) => (!activeOnly || r.active !== false) && (!code || String(r.scheme_code) === String(code)),
        ),
      );
    },
    async removeRule(id) {
      const r = rules.find((x) => String(x.id) === String(id));
      if (!r) return false;
      r.active = false;
      return true;
    },
  };
}

// Previews for the fixture codes, so the add-fund flow can be tested without the network.
export function fixturePreview(code) {
  const p = previewsSeed[String(code)];
  return p ? clone(p) : null;
}
