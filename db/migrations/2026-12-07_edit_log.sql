-- Applied to Supabase production (schema mf, role mf_app) on 7 Dec 2026. Also in db/schema.sql.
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
alter table edit_log enable row level security;
