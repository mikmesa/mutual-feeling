-- Mutual Feeling: Postgres schema (Supabase in production; Neon also supported) (spec section 4).
-- Applied by `npm run db:migrate`, which sets search_path to the target schema first (public by default;
-- the integration tests use a throwaway schema). Every statement is idempotent, so re-running is safe.
-- Row level security is on with no policies: only the table owner (the server's DATABASE_URL role)
-- reads or writes; any other role sees nothing.

-- Meera's funds. The benchmark_* columns hold a per-fund override chosen on the funds page; when
-- benchmark_label and benchmark_kind are null the static mapping in lib/benchmarks.js is used.
create table if not exists funds (
  scheme_code        integer primary key,
  name               text not null,
  category           text,
  canonical_category text,
  plan               text check (plan in ('direct', 'regular')),
  benchmark_label    text,
  benchmark_kind     text check (benchmark_kind in ('index_fund_nav', 'price_index', 'category_median')),
  benchmark_ref      text, -- mfapi scheme code for index_fund_nav, Yahoo symbol for price_index
  monthly_sip        numeric check (monthly_sip is null or monthly_sip >= 0),
  active             boolean not null default true,
  added_at           timestamptz not null default now()
);
comment on table funds is 'Funds Meera tracks. Removing a fund sets active = false so its history stays.';

-- Latest NAV per daily fetch. Full history is re-read from mfapi when needed.
create table if not exists nav_daily (
  scheme_code integer not null,
  nav_date    date not null,
  nav         numeric not null,
  primary key (scheme_code, nav_date)
);
comment on table nav_daily is 'One row per fund per NAV date from the daily cron.';

-- One row per fund per week. Returns are percentages rounded to 2 decimals.
-- market = bm_wow, segment = cat_wow - bm_wow, selection = wow - cat_wow (spec 3.5).
create table if not exists weekly_snapshots (
  scheme_code integer not null,
  week_ending date not null,
  nav         numeric,
  as_of       date,
  wow         numeric,
  mom         numeric,
  ytd         numeric,
  bm_wow      numeric,
  bm_mom      numeric,
  bm_ytd      numeric,
  cat_wow     numeric,
  cat_mom     numeric,
  cat_ytd     numeric,
  peer_count  integer,
  market      numeric,
  segment     numeric,
  selection   numeric,
  attribution text check (attribution in ('broad_market', 'segment_wide', 'fund_specific')),
  lag_days    integer,
  notes       jsonb not null default '{}'::jsonb,
  primary key (scheme_code, week_ending)
);
comment on table weekly_snapshots is 'Weekly snapshot per fund for trend tracking; notes holds benchmark label/kind/note, peers, bases and all windows.';
create index if not exists weekly_snapshots_week_idx on weekly_snapshots (week_ending desc);

-- One report per week.
create table if not exists reports (
  week_ending date primary key,
  created_at  timestamptz not null default now(),
  label       text not null check (label in ('No action needed', 'One fund worth watching', 'Consider reviewing your allocation')),
  reason      text,
  headline    text,
  body        jsonb not null default '{}'::jsonb,
  generator   text check (generator in ('gemini', 'template')),
  model       text,
  market      jsonb,
  headlines   jsonb
);
comment on table reports is 'Saturday report: rule-based label, Gemini (or template) sentences in body, market strip and headlines used.';

-- Cron and manual run log.
create table if not exists runs (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('daily', 'weekly', 'backfill', 'manual')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'ok', 'partial', 'error')),
  detail      jsonb not null default '{}'::jsonb
);
comment on table runs is 'One row per cron or manual run, for visibility.';
create index if not exists runs_started_idx on runs (started_at desc);

-- Per-run cache of peer returns (spec 3.4), keyed by scheme code and as-of date, so a re-run of the
-- same week does not re-fetch every peer from mfapi.
create table if not exists peer_returns (
  scheme_code integer not null,
  as_of       date not null,
  wow         numeric,
  mom         numeric,
  ytd         numeric,
  lag_days    integer,
  fetched_at  timestamptz not null default now(),
  primary key (scheme_code, as_of)
);
comment on table peer_returns is 'Cache of peer WoW/MoM/YTD per as-of date for category averages.';

-- Every change made through the site (QA-22): action, outcome, approximate place, truncated address.
create table if not exists edit_log (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  action  text not null,
  method  text not null,
  path    text not null,
  status  integer,
  ok      boolean,
  place   text,
  client  text,
  device  text,
  detail  jsonb not null default '{}'::jsonb
);
comment on table edit_log is 'Audit trail of writes made through the site; client is a truncated address, kept one year.';
create index if not exists edit_log_at_idx on edit_log (at desc);

alter table funds            enable row level security;
alter table edit_log         enable row level security;
alter table nav_daily        enable row level security;
alter table weekly_snapshots enable row level security;
alter table reports          enable row level security;
alter table runs             enable row level security;
alter table peer_returns     enable row level security;
-- No policies on purpose: only the owner role (server side) reads or writes.

-- ---------------------------------------------------------------------------------------------------
-- Decision support (docs/SPEC_DECISION_SUPPORT.md). Facts and Meera's own notes; nothing here is advice.
-- ---------------------------------------------------------------------------------------------------

-- Portfolio disclosure per fund. Every figure carries its disclosure date (as_of) and where it came from.
-- Only rows read from a published disclosure or imported by Meera are stored; nothing is estimated.
create table if not exists exposure (
  scheme_code integer not null,
  as_of       date not null, -- disclosure date, not the fetch date
  kind        text not null check (kind in ('sector', 'holding')),
  name        text not null,
  sector      text,          -- null when kind = 'sector'
  weight      numeric not null check (weight >= 0), -- percent of fund
  source_url  text,
  primary key (scheme_code, as_of, kind, name)
);
comment on table exposure is 'Lagged, dated portfolio exposure per fund. weight is a percent as disclosed on as_of.';
create index if not exists exposure_scheme_idx on exposure (scheme_code, as_of desc);

-- Meera's own market signals, plus AI-read items that stay unconfirmed until she confirms them.
create table if not exists signals (
  id          bigint generated always as identity primary key,
  scheme_code integer,
  sector      text,
  direction   text not null check (direction in ('up', 'down', 'watch')),
  note        text not null check (length(btrim(note)) > 0),
  source_url  text,
  signal_date date not null,
  confidence  text not null default 'medium' check (confidence in ('low', 'medium', 'high')),
  author      text not null default 'meera' check (author in ('meera', 'ai', 'system')),
  confirmed   boolean not null default false,
  created_at  timestamptz not null default now(),
  check (scheme_code is not null or sector is not null)
);
-- Widen the author check on databases created before 'system' existed (idempotent).
alter table signals drop constraint if exists signals_author_check;
alter table signals add constraint signals_author_check check (author in ('meera', 'ai', 'system'));
comment on table signals is 'Signals about a fund or a sector. author ai rows are not confirmed until Meera confirms.';
create index if not exists signals_created_idx on signals (created_at desc);

-- Decision journal: what she chose and why, so the outcome can be looked at later.
create table if not exists decisions (
  id              bigint generated always as identity primary key,
  scheme_code     integer not null,
  action          text not null check (action in ('continue', 'watch', 'reduce', 'exit')),
  reason          text not null check (length(btrim(reason)) > 0),
  check_back_date date,
  created_at      timestamptz not null default now()
);
comment on table decisions is 'Decision journal. reason is required; removing is not offered, the journal is append only.';
create index if not exists decisions_scheme_idx on decisions (scheme_code, created_at desc);

-- Rules Meera writes for herself. Removing a rule sets active = false.
create table if not exists rules (
  id          bigint generated always as identity primary key,
  scheme_code integer, -- null = applies to every fund
  kind        text not null check (kind in ('behind_peers_weeks', 'ytd_gap_below', 'fund_specific_weeks')),
  params      jsonb not null default '{}'::jsonb,
  label       text not null check (length(btrim(label)) > 0),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
comment on table rules is 'Meera''s own rules, evaluated against weekly snapshots. params depends on kind.';

alter table exposure  enable row level security;
alter table signals   enable row level security;
alter table decisions enable row level security;
alter table rules     enable row level security;

-- ---------------------------------------------------------------------------------------------------
-- Mutual Feeling additions (idempotent). Fund lifecycle, provenance and report versioning.
-- ---------------------------------------------------------------------------------------------------
alter table funds add column if not exists amc text;
alter table funds add column if not exists option text;
alter table funds add column if not exists removed_at timestamptz;
comment on column funds.removed_at is 'When the fund was last removed; null while active. History is kept.';

alter table reports add column if not exists calc_version text;
alter table reports add column if not exists rules_version text;
alter table reports add column if not exists inconclusive boolean not null default false;
comment on column reports.inconclusive is 'True when data quality was not good enough to call the week reassuring.';

-- Headlines used in reports, with provenance. Article text is untrusted and never treated as instructions.
create table if not exists market_news (
  url          text primary key,
  headline     text not null,
  publisher    text,
  published_at timestamptz,
  segment      text,
  retrieved_at timestamptz not null default now()
);
alter table market_news enable row level security;
