# Decision support addendum (human layer)

Adds to the built tracker: exposure (lagged, dated), Meera's own signals, rules she writes, a decision journal, SWP planner, rebalance worksheet, news tagging with human confirm.
Principles: facts, dates and which of her own rules fired. Never buy or sell. Never invent a number, a news item, a holding. Every exposure figure carries its disclosure date. Items read by AI or found automatically are marked unconfirmed until she confirms. Information, not personal advice.

## Structure
- Engine: `lib/**`, `db/schema.sql`, `scripts/**`, unit tests. No page code.
- Web: `app/**`, `components/**`, smoke and browser tests. Uses the engine only through the contracts below.

## Store contract (lib/store/index.ts, all backends, all async, snake_case rows)
- `upsertExposure(rows)`; `listExposure({scheme_code?})`
  row: `{scheme_code, as_of (YYYY-MM-DD, disclosure date), kind ('sector'|'holding'), name, sector (null for kind sector), weight (percent number), source_url}`
  key: scheme_code + as_of + kind + name
- `addSignal(row)` returns row with `id`, `created_at`; `listSignals({scheme_code?, sector?, limit?})` newest first; `updateSignal(id, patch)`
  row: `{scheme_code|null, sector|null, direction ('up'|'down'|'watch'), note, source_url|null, signal_date, confidence ('low'|'medium'|'high'), author ('meera'|'ai'), confirmed (bool)}`
  Required: note, signal_date, direction, and one of scheme_code or sector.
- `addDecision(row)`; `listDecisions({scheme_code?, limit?})` newest first
  row: `{scheme_code, action ('continue'|'watch'|'reduce'|'exit'), reason (required, non-empty), check_back_date|null}`
- `addRule(row)`; `listRules({scheme_code?, activeOnly?})`; `removeRule(id)` (sets active=false)
  row: `{scheme_code|null, kind, params (object), label, active}`
  kinds: `behind_peers_weeks` params `{weeks: 4, threshold: 3}` fires when fund is behind category median in at least `threshold` of last `weeks`; `ytd_gap_below` params `{points: -3}` fires when YTD minus category YTD is at or below points; `fund_specific_weeks` params `{weeks: 4, threshold: 2}` fires when attribution is fund_specific in at least threshold of last weeks.

## Lib contract
- `lib/exposure.ts`
  - `staleness(asOf, today)` -> `{age_days, level}`; level `fresh` <= 35 days, `aging` <= 60, `stale` > 60.
  - `lookThrough(exposureRows, weightsByScheme)` -> `{sectors:[{sector, weight, byFund:[{scheme_code, weight}]}], overlap:[{name, funds:[{scheme_code, weight}]}], disclosure:[{scheme_code, as_of, age_days, level}]}`; weightsByScheme optional, defaults to equal weight; uses latest as_of per scheme.
  - `parseExposureCsv(text)` -> `{rows, errors}`; columns `scheme_code,as_of,kind,name,sector,weight,source_url`; rejects missing date or weight; never guesses.
- `lib/blindspots.ts` `blindSpots(fund, {asOf})` -> fixed checklist `[{id, label, why}]`: manager change, AUM inflow/outflow, rating or credit event in holdings, regulatory or scheme notice, sector event since disclosure date, benchmark change.
- `lib/rules.ts` `evaluateRules(rules, snapshotsNewestFirst)` -> `[{rule, fired, reason}]`; reason plain text citing the weeks and numbers.
- `lib/swp.ts` `swp({corpus, monthly, annualReturnPct, years})` -> `{months_lasted (null if outlives 100y), end_balance, years_target}`; `swpCases(input, returns=[4,8,12])` -> array of the same plus `annualReturnPct`. Monthly compounding: balance = balance*(1+r/12) - monthly, withdrawal at month end. Validate non-negative, finite.
- `lib/rebalance.ts` `rebalance({lookThrough, targets})` -> `[{sector, actual, min, max, status ('within'|'over'|'under'), gap}]`. No buy or sell wording.
- `lib/signalTagger.ts` `tagNews(items, funds, {gemini})`; items need `url` and `date` else dropped; returns `[{scheme_code|null, sector, summary, source_url, signal_date, author:'ai', confirmed:false}]`. Falls back to keyword tagging if model unavailable. Never invents an item.
- `lib/decisionSupport.ts` `fundDecisionView({fund, snapshots, rules, signals, decisions, exposure, today})` -> single object for the fund page: label context, rules fired, signals (human first), last decision with outcome since (`return_since` using NAV on or before decision date vs latest), exposure with staleness, blind spots.

## Web contract
Pages: `/exposure`, `/signals`, `/decide` (index) and `/decide/[scheme_code]`, `/swp`. Nav gets links. API: `POST /api/signals`, `PATCH /api/signals/[id]` (confirm), `POST /api/decisions`, `POST /api/rules`, `DELETE /api/rules/[id]`, `POST /api/exposure/import` (CSV), `POST /api/swp`. Write routes are open; the site has no login. Every page shows the not-advice banner; exposure shows disclosure date and staleness badge on every figure; AI items show "AI-read, not confirmed" until confirmed; Meera's items show "Meera".
Style: existing Swiss/Ant Design shell, `data-testid` hooks, `body[data-ready]`, loading skeletons, mobile safe.

## Honesty rules
No factsheet numbers may be invented. If real exposure cannot be fetched, the page shows "No exposure loaded" and the CSV import form. Seed script may only write rows it fetched, with `source_url`.

## Acceptance
`npm run check` passes; new unit tests per lib module (edge cases: stale, missing date, 0 corpus, withdrawal above corpus); smoke covers each new page and write route; e2e covers add signal -> appears with Meera label, decision requires reason, SWP three cases.
