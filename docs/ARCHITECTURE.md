# Mutual Feeling: architecture

## What was in the repository
`meera-mf-tracker` was already a working Next.js 16 (App Router, React 19, antd 6) app with a TypeScript engine
in `lib/`, a store adapter (Neon Postgres / JSON file / memory), Vercel Cron jobs, Gemini report writing with a
number-checking validator and a template fallback, and unit, contract, security, smoke and Playwright tests.
It had no login (every write route was open), used Neon instead of Supabase, and had no rule stopping a
reassuring answer when data was missing. Mutual Feeling keeps that architecture and changes the smallest
sensible set of things.

## Changes made for Mutual Feeling
| Area | Change | Why |
| --- | --- | --- |
| Name and look | Renamed to Mutual Feeling; calmer palette (teal, muted amber, muted rust) | Calm, trustworthy, less red/green |
| Database | `pg` driver added; any non-Neon `DATABASE_URL` (Supabase) uses it; tables live in schema `mf` | Brief requires Supabase; Neon still works |
| Access | Public by the owner's decision; optional owner passcode (signed HttpOnly cookie, `proxy.js` guard, login rate limit) when `APP_PASSCODE` is set; Origin check always on | Public reports, with a switch to make them private |
| Data quality | Rule DQ-1: missing or stale data turns "No action needed" into "Inconclusive" | Never falsely reassure |
| Provenance | Reports store `calc_version`, `rules_version`, `inconclusive`; funds store `amc`, `option`, `removed_at` | Old reports stay explainable |
| Fund lifecycle | Re-adding a removed fund reactivates it and keeps its added date | Brief 3.1 |

## Layers
```
Layer 1  Data collection     lib/sources/{mfapi,amfi,indices,news}.ts   (provider modules, retries, timeouts)
Layer 2  Analytics engine    lib/{dates,returns,benchmarks,peers,attribution}.ts  (pure, deterministic)
Layer 3  Intelligence        lib/assessment.ts (rules), lib/gemini.ts + lib/reportValidator.ts + lib/template.ts
Layer 4  Meera's experience  app/ (server-rendered pages), components/, Telegram note (optional)
Orchestration                lib/pipeline.ts (daily, weekly, backfill), app/api/cron/*
Persistence                  lib/store/index.ts → Supabase Postgres (schema mf) via pg
```

## Runtime
- Vercel (Next.js, Node runtime). Cron: daily `30 19 * * *` UTC (01:00 IST), weekly `30 2 * * 6` UTC
  (**08:00 IST Saturday**; Vercel cron is always UTC and IST is UTC+5:30 with no daylight saving).
- Supabase Postgres in Mumbai (ap-south-1), reached through the transaction pooler (port 6543) as the
  `mf_app` role, which owns schema `mf`. Migrations use the session pooler (port 5432).
- Gemini via REST (`generativelanguage.googleapis.com`), model from `GEMINI_MODEL`.

## Request flow
1. `proxy.js` refuses mutating requests from another origin. Only when `APP_PASSCODE` is set does it also
   check the session cookie (all routes except `/login`, `/api/login`, `/api/health`, `/api/cron/*`).
2. Pages read the latest report and snapshots from the store (server-side only).
3. Cron routes check `Authorization: Bearer $CRON_SECRET` and run the pipeline.
