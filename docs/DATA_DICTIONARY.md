# Data dictionary

Database: Supabase Postgres, schema `mf`, owned by role `mf_app`. Source of truth: `db/schema.sql`
(idempotent; applied by `npm run db:migrate`). Row level security is on for every table with no policies, so
the Supabase Data API roles (`anon`, `authenticated`) read nothing; only the server role does. Returns are
percent rounded to 2 decimals; percentage-point gaps are differences of those.

The brief suggested 18 tables. The existing design covers the same facts with fewer tables; the mapping:

| Brief table | Where it lives |
| --- | --- |
| users, portfolios | One owner, one portfolio (passcode auth). Multi-user is a v2 change: add `owner_id` to `funds` |
| portfolio_funds, schemes | `funds` (scheme identity + portfolio membership + lifecycle) |
| nav_history | `nav_daily` (daily observations) + mfapi history re-read per run |
| benchmark_indices, scheme_benchmarks | `lib/benchmarks.ts` mapping + per-fund override columns on `funds`; resolved label/kind/note stored per snapshot |
| benchmark_history, market_indices | Benchmark and index returns stored per snapshot / report (`bm_*`, `reports.market`) |
| category_definitions, category_peer_snapshots | `lib/categories.ts` + `peer_returns` cache + `peer_count`, `cat_*`, `notes.peers` per snapshot |
| market_news | `reports.headlines` (title, publisher, date, URL per report). `market_news` table is created for a shared, de-duplicated store but v1 does not write to it yet |
| weekly_fund_snapshots | `weekly_snapshots` |
| weekly_portfolio_snapshots, weekly_reports, assessment_events | `reports` (label, reason, rule, versions, inconclusive, full body) |
| data_ingestion_runs | `runs` |
| application_settings | `lib/config.ts` (versioned in git) and `rules` (Meera's own rules) |

## Tables
**funds** — `scheme_code` int PK; `name`; `amc`; `category` (AMFI text); `canonical_category`; `plan`
(direct/regular); `option` (Growth); `benchmark_label/kind/ref` (manual override, null = automatic);
`monthly_sip` (weights only); `active`; `added_at`; `removed_at`.

**nav_daily** — (`scheme_code`, `nav_date`) PK; `nav` numeric. Upserted, so a re-run never duplicates; a
corrected NAV for the same date replaces the old one.

**weekly_snapshots** — (`scheme_code`, `week_ending`) PK. `nav`, `as_of` (actual NAV date), `wow/mom/ytd`,
`bm_wow/bm_mom/bm_ytd`, `cat_wow/cat_mom/cat_ytd` (category median), `peer_count`, `market`, `segment`,
`selection` (pp), `attribution` (broad_market/segment_wide/fund_specific), `lag_days`, `notes` jsonb
(benchmark label/kind/note, peer list, requested and actual base dates, category mean, 3m/6m/1y/3y returns).

**reports** — `week_ending` PK (one per week: idempotency key). `created_at`, `label`, `reason`, `headline`,
`body` jsonb (per-fund sentences and numbers, assessment details, sources, changes), `generator`
(gemini/template), `model`, `market`, `headlines`, `calc_version`, `rules_version`, `inconclusive`.

**runs** — one row per job: `kind`, `started_at`, `finished_at`, `status` (running/ok/partial/error), `detail`.

**peer_returns** — cache of peer returns per (`scheme_code`, `as_of`).

**market_news** — `url` PK, `headline`, `publisher`, `published_at`, `segment`, `retrieved_at`. Created, not yet written (v1 keeps headlines inside each report).

**exposure, signals, decisions, rules** — decision-support tables from the original repository (dated
holdings disclosures, Meera's notes, decision journal, her own alert rules).
