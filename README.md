# Mutual Feeling

A personal mutual fund intelligence system for India: it explains what happened to each fund this week, compares it
with the right benchmark and similar funds, tells market moves from fund-specific ones, and gives one calm,
rule-based answer. Built on the original `meera-mf-tracker` engine, used with its author's permission. Product, architecture, data, methodology,
security, test, deployment and limitation docs are in [docs/](docs/) (start with
[docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

**Live:** https://mutual-feeling.vercel.app · **Code:** https://github.com/mikmesa/mutual-feeling ·
**Components Map:** [docs/COMPONENTS_MAP.md](docs/COMPONENTS_MAP.md) · **Walkthrough:** [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) ·
**Migrations:** `npm run db:migrate` applies [db/schema.sql](db/schema.sql); production changes are logged in [db/migrations/](db/migrations/).

**Status in production:** real NAVs, returns, benchmarks, category medians and the rule-based label are live and stored in
Supabase. Gemini writes the report when `GOOGLE_GEMINI_KEY` (Google AI Studio) or `OPENROUTER_API_KEY` (Gemini through OpenRouter) is set; without one, the checked template is used.

**What changed from the original:** Supabase Postgres (schema `mf`) instead of Neon, an optional owner passcode (off
in production, so the site is public), an "Inconclusive" answer when data is missing or stale, 3m/6m/1y returns and 3y CAGR,
version stamps on reports, and fund reactivation. The rest of this README describes the original engine and
still applies.

Every night the site fetches the latest price (NAV) of Meera's five mutual funds. Every Saturday morning it
works out each fund's return for the week, the month and the year so far, compares it with the fund's
benchmark index and with similar funds, and writes a plain-language report: three sentences per fund and one
overall answer ("No action needed", "One fund worth watching" or "Consider reviewing your allocation").
Meera adds or removes a fund by typing its scheme code into a form. No code change is needed.

- **Report** (`/`): the latest Saturday report.
- **History** (`/history`): the last 12 weeks per fund, fund vs benchmark vs similar funds, with a small trend line.
- **Funds** (`/funds`): add, remove, set the monthly SIP or a hand-picked benchmark. There is no login: anyone with the link can change the list.
- **How it works** (`/about`): how every number is calculated, in plain words.

All numbers are computed by fixed rules (`lib/`). Gemini Flash only turns those numbers into sentences, and
every number it writes is checked; if the check fails, a fixed template is used. The full requirements are
in [docs/SPEC.md](docs/SPEC.md).

## Components Map

![Components Map in the course format: actors, the six components (Trigger, Input, Context, Processing, AI, Output) for three flows, tools, the System / AI / Human split with the human boundary, and why each choice](docs/COMPONENTS_MAP.png)

[docs/COMPONENTS_MAP.svg](docs/COMPONENTS_MAP.svg) (vector) and [docs/COMPONENTS_MAP.png](docs/COMPONENTS_MAP.png). It is built
from `scripts/components-map/gen.py`, and `test/unit/components-map.test.ts` fails if any file it names stops existing.

## Run it on your laptop (no accounts needed)

You need Node 22.22 or newer (CI uses Node 24). The app is Next.js 16 with React 19 and antd 6.

```bash
npm install
cp .env.example .env      # leave everything blank for now
npm run dev               # http://localhost:3000
```

With no `DATABASE_URL` the app keeps its data in a local file, `.data/store.json`, and says so at the top of
each page. To fill it:

1. Open http://localhost:3000/funds and add the five scheme codes one by one (for example `120716` for UTI
   Nifty 50 Index Fund Direct Growth and `118778` for Nippon India Small Cap Fund Direct Growth). Each code is
   checked live on mfapi.in before it is saved.
2. Press **Fill 12 weeks of history**, then **Write this week's report**.
3. Open the Report page.

Or from the terminal: `npm run seed -- --backfill` adds the five seed funds and 12 weeks of history.

Want to see the pages without touching the internet? `DEMO_FIXTURE=1 npm run dev` serves sample data from
`test/fixtures-web/` (clearly marked "sample data", held in memory, nothing is fetched).

## Set it up for real

### 1. Neon (the database)

1. Create a free project at [neon.com](https://neon.com), or add the Neon integration in Vercel (it sets
   `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for you).
2. Put the connection string in `.env` as `DATABASE_URL` and run `npm run db:migrate`. It applies
   `db/schema.sql`: the tables `funds`, `nav_daily`, `weekly_snapshots`, `reports`, `runs`, `peer_returns`,
   `exposure`, `signals`, `decisions` and `rules`, with row level security on and no policies, so only the
   owner role in `DATABASE_URL` can read or write. It is safe to run again.
3. `npm run seed -- --backfill` checks the five seed funds live and writes 12 weeks of history.

The app talks to Neon over its HTTP driver (`@neondatabase/serverless`), one round trip per query and no
pool to manage, which suits Vercel functions. The connection string is only ever used on the server.

### 2. Environment variables

Put these in `.env` locally and in **Vercel > Project > Settings > Environment Variables**. Never commit `.env`.

| Name                                                              | Needed?      | What it is for                                                                                                                   |
| ----------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                    | Yes          | Neon connection string (pooled). Server only.                                                                                    |
| `DATABASE_SCHEMA`                                                 | No           | A Postgres schema other than `public`.                                                                                           |
| `TEST_DATABASE_URL`                                               | Tests only   | A Neon test branch for `npm run test:integration`; tests create and drop `it_*` schemas there and never touch `public`.          |
| `CRON_SECRET`                                                     | Yes          | Any long random string. Vercel Cron sends it as `Authorization: Bearer ...`; other callers are refused.                          |
| `GOOGLE_GEMINI_KEY`, `GOOGLE_GEMINI_KEY_2`, `GOOGLE_GEMINI_KEY_3` | One at least | Gemini API keys (Google AI Studio). Rotated when one is rate-limited or rejected. Without any, the template writes the report.   |
| `GEMINI_MODEL`                                                    | No           | Defaults to `gemini-flash-latest`.                                                                                               |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`                          | No           | Sends the Saturday report to Meera on Telegram.                                                                                  |
| `FINLIGHT_API_KEY`                                                | No           | finlight.me news API (header auth). Adds sentiment-tagged headlines; publisher RSS and Google News RSS always run without a key. |
| `NEWS_API_KEY`, `NEWS_API_PROVIDER`                               | No           | GNews or NewsAPI for headlines. Without them Google News RSS is used (no key).                                                   |
| `DEMO_FIXTURE`                                                    | No           | `1` serves the sample data in `test/fixtures-web/`. Tests only; never set it in production.                                      |

`GET /api/health` shows which of these are set (as true or false, never the values), the store in use, the
last job and the latest report date.

### 3. Deploy on Vercel

1. Push the repo to GitHub and import it in Vercel (framework: Next.js; `vercel.json` already says so).
2. Add the environment variables above, then deploy.
3. Open `/funds`, add the five funds, press **Fill 12 weeks of history** and
   **Write this week's report**. The site now holds real data.

### 4. The two scheduled jobs (Vercel Cron)

`vercel.json` sets them up; nothing else to do. Times are UTC.

| Job    | Route              | Schedule      | India time            | What it does                                                                                                     |
| ------ | ------------------ | ------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Daily  | `/api/cron/daily`  | `30 19 * * *` | about 01:00 every day | Fetches each fund's latest NAV after AMFI publishes, then runs the blind-spot watcher.                           |
| Weekly | `/api/cron/weekly` | `30 2 * * 6`  | 08:00 every Saturday  | Weekly snapshots, benchmark and category comparison, what changed since last week, the report, Telegram message. |

Each route answers 401 unless the request carries `Authorization: Bearer <CRON_SECRET>` (when
`CRON_SECRET` is set), which is exactly what Vercel Cron sends. Each has `maxDuration` 60 seconds. Every
run is logged in the `runs` table. The Hobby plan allows two daily-or-slower crons, which is what this uses.
To run a job by hand: the buttons on the Funds page, or

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-app>.vercel.app/api/cron/daily
```

## What changed, the blind-spot watcher and the label replay

- **What changed since last week.** The Saturday note and the report page open with the label, then a short list
  written by code (`lib/weekDiff.ts`): the label changed, a fund joined or left the watch list, one of Meera's
  rules applies for the first time, a check-back date came due, the watcher found something, a newer holdings
  disclosure was loaded, or data is stale. A quiet week says "No change since last week." The three sentences
  per fund follow, unchanged.
- **Blind-spot watcher** (`lib/sentinel.ts`, inside the daily job). Compares each held scheme with AMFI's daily
  scheme list (a name or category change, a missing code, a segregated portfolio) and searches Google News for
  event words (fund manager, merger, suspension, lump sum limit, downgrade, benchmark change). Findings are filed
  as signals marked "Found automatically, not confirmed"; each fund page shows, per blind spot, whether something
  was found, nothing was found up to a date, or it is not checked automatically. It only reports; it never
  changes a fund.
- **Label replay.** `npx tsx scripts/replay-labels.ts --weeks 52 --horizon 12 --out docs/REPLAY.md` rebuilds past
  Saturdays from NAV history in memory and scores the watch flag against what happened next. Results:
  [docs/REPLAY.md](docs/REPLAY.md) and `docs/TEN_X.md` section 8.

## How Meera adds a fund

1. Find the scheme code: it is on the fund's factsheet, or search the name at
   `https://api.mfapi.in/mf/search?q=<fund name>`. Pick the **Direct Plan - Growth** line.
2. Open `/funds` and type the code. The site shows the fund's name, category, latest NAV and the benchmark it will be compared
   with. If it is an IDCW (dividend) option, it says so in plain words and will not save it, because its NAV
   drops on every payout and would look like a loss.
3. Optionally type the monthly SIP (used to weight the overall answer), then **Save fund**.
4. To remove a fund press **Remove**, then confirm. Its past weekly snapshots stay in the database.

To compare a fund with a different benchmark, type the benchmark's name and the scheme code of an index fund
that tracks it (Direct, Growth) on that fund's row, then **Save changes**. **Use the automatic benchmark**
undoes it.

## API

| Route                        | Method | Who                         | What                                                                          |
| ---------------------------- | ------ | --------------------------- | ----------------------------------------------------------------------------- |
| `/api/funds`                 | GET    | anyone                      | Active funds.                                                                 |
| `/api/funds`                 | POST   | anyone                      | `{code, monthlySip?}` adds (checked live); `{code, update: true, ...}` edits. |
| `/api/funds?code=`           | DELETE | anyone                      | Removes a fund.                                                               |
| `/api/preview?code=`         | GET    | anyone                      | What the fund is and whether it can be tracked.                               |
| `/api/run`                   | POST   | anyone                      | `{kind: 'daily' \| 'weekly' \| 'backfill'}`.                                  |
| `/api/cron/daily`, `/weekly` | GET    | Vercel Cron (`CRON_SECRET`) | The scheduled jobs.                                                           |
| `/api/health`                | GET    | anyone                      | Store, last run, latest report, env vars present (booleans).                  |

There is no login. Every route except the two cron jobs is open, by choice: the site holds public fund data
and Meera's own notes. Bad input answers 400 with a plain message.

## Tests and checks

```bash
npm run test:unit            # engine unit tests (no network)
npm run test:integration     # the Neon store on real Postgres (needs TEST_DATABASE_URL; skipped without it)
npm run test:smoke           # starts `next start` on the sample data and checks every route: auth, 400s, cron secret
npm run test:e2e             # Playwright: every user flow, phone width, axe WCAG 2.2 AA on every page
npm run eval:llm             # promptfoo against live Gemini: validator, retries, tone rubric (needs a key)
npm run lighthouse           # Lighthouse, mobile and desktop, on all four pages
npm run lint && npm run format:check && npm run typecheck
npm run check                # all of the above except e2e, eval and lighthouse (also the pre-push hook)
```

Run `npx playwright install chromium` once before the first `npm run test:e2e`. The layers, the tools and
why each was chosen are in [docs/QA.md](docs/QA.md).

The engine (`lib/`), the scripts and the tests are TypeScript with `strict` on and type-aware ESLint
(`eslint.config.js`). Tests and scripts run through `tsx`, for example `npx tsx scripts/run-weekly.ts`.
Values from the network, the database and stored files are validated with `zod` (`lib/schemas.ts`)
before the engine uses them.

The smoke and Playwright tests run against a production build with `DEMO_FIXTURE=1`, so they need no keys and
no network. They build once if `.next/` is missing; run `npx next build` after changing the code.

## Layout

- `app/` pages and API route handlers; `app/_server/` server-only helpers (store access, cron check).
- `components/` page parts. Server-rendered; only the Funds form and the run buttons use client JavaScript.
- `lib/` the engine (TypeScript; shared types in `lib/types.ts`): data sources, date alignment, returns, benchmarks, peers, attribution, the overall
  answer, Gemini, Telegram and the store adapter.
- `db/schema.sql` tables. `scripts/` command-line jobs. `eval/` LLM eval cases. `docs/` spec and class deliverables.

This is a plain-language summary of public data, not investment advice.
