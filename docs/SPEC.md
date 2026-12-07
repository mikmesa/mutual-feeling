# Meera's Mutual Fund Tracker: build specification

Final exam submission, AI and its Applications (high difficulty). This document specifies what the system does and the rules behind every number.

## 0. Requirements from the booklet (each one is covered by tests)
1. Live external data wherever possible. The system must already hold real data at submission time.
2. Every AI task uses Gemini Flash (model alias `gemini-flash-latest`). No other model provider is used.
3. Deployed on Vercel. Deliverables: public URL, GitHub repo, Components Map.
4. Daily: fetch the latest NAV of each of Meera's five funds from India's public MF data (mfapi.in, AMFI).
5. Compute week-on-week (WoW), month-on-month (MoM) and year-to-date (YTD) returns per fund.
6. Compare each fund's returns with (a) its stated benchmark index and (b) its category average, both from public MF data.
7. Every Saturday: fetch market context (Nifty 50, Nifty Midcap 150, Nifty Smallcap 100 moves, plus significant macro events) using a news API.
8. Gemini writes a plain-language Saturday report: per fund exactly three sentences (performance, benchmark comparison, what market events explain the gap), then one overall assessment, exactly one of "No action needed", "One fund worth watching", "Consider reviewing your allocation", with a specific reason.
9. All weekly snapshots are stored in Supabase for multi-week trend tracking. *(Build note, October 2026: the store moved to Neon Postgres, the same schema in `db/schema.sql`; see section 4.)*
10. Meera can add or remove a fund by entering its scheme code in a form on the Vercel site. No code change.

## 1. Findings from the live data spike (the design is based on these)
- **mfapi.in works.** `GET https://api.mfapi.in/mf/{code}` returns `meta` (fund_house, scheme_category, scheme_name, scheme_code) and `data` (newest first, `date` as DD-MM-YYYY, `nav` string). Full history back to launch (UTI Nifty 50 Index Direct: 3,392 points since 2013). `GET /mf/{code}/latest` for the latest point. `GET /mf/search?q=` for name search. Latest NAV date seen: 14-10-2026.
- **AMFI `NAVAll.txt` works** at `https://portal.amfiindia.com/spages/NAVAll.txt` (the old www URL answers 302). About 1.5 MB, semicolon separated: `Scheme Code;ISIN Growth;ISIN Reinvest;Scheme Name;Plan;Option;NAV;Date`. Section headers look like `Open Ended Schemes(Equity Scheme - Large Cap Fund)`. Parse `Plan` ("Direct Plan") and `Option` ("Growth Option"); match case-insensitively, plan text varies in case between fund houses. About 1,600 direct-growth schemes across about 90 header strings.
- **Category names are inconsistent.** The same SEBI category appears as `Equity Scheme - Large Cap Fund` and `Equity Schemes - Large Cap Fund`, and overseas FoFs appear as both `Other Scheme - FoF Overseas` and `Overseas Fund of Funds - Fund of Funds investing overseas`. Normalise to a canonical key (strip the prefix up to " - ", singularise "Schemes", lower-case) or the peer group is silently halved. Index funds are lumped under `Other Scheme - Index Funds` (equity and debt together), so an index fund's peers must be narrowed by the benchmark it tracks, not by that header alone.
- **mfapi `scheme_category`** uses the same labels as AMFI headers, so it can be normalised the same way.
- **Index levels (Yahoo chart API, no key):** `^NSEI` (Nifty 50) and `NIFTYMIDCAP150.NS` return about 22 daily points per month. `^CNXSC` (Nifty Smallcap 100) returns only 1 point and is unusable. `NIFTYSMLCAP250.NS` works. Endpoint: `https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=6mo&interval=1d` with a browser User-Agent. Treat Yahoo as best-effort; fall back to an index fund NAV from mfapi for the same index and say so in the report ("Nifty Smallcap 250 used as the proxy for Smallcap 100").
- **News:** Google News RSS works with no key (`https://news.google.com/rss/search?q=...&hl=en-IN&gl=IN&ceid=IN:en`, about 100 items). Headlines can conflict ("ends eight-week losing streak" vs "falls for sixth straight week"), so the model must be given only headline, source and date, must not invent causes, and must hedge ("headlines point to...").
- Gemini keys (`GOOGLE_GEMINI_KEY`, `_2`, `_3`) are rotated on 429 and 5xx. `gemini-2.0-flash` and `gemini-2.5-flash` returned 404 for these keys; `gemini-flash-latest` works.

## 2. Architecture (the class's Trigger, Input, Context, Processing, AI, Output)
- **Trigger:** Vercel Cron (daily NAV job, weekly report job) and a manual "run now" button.
- **Input:** mfapi.in NAV history; AMFI NAVAll.txt (peer lists); Yahoo index series; news API or Google News RSS; Meera's fund list from Supabase.
- **Context:** benchmark mapping table (category to benchmark and proxy), thresholds in `lib/config.ts`, the plain-language style guide for Gemini.
- **Processing (deterministic, no AI):** date alignment, returns, benchmark and category-average comparison, three-way attribution, persistence over the last four weeks, portfolio assessment label.
- **AI (Gemini Flash only):** turn the computed facts into plain language, with structured output and a number-checker.
- **Output:** web report page, Telegram message (existing bot), Supabase snapshots and reports, fund form.

## 3. Algorithms
### 3.1 Date alignment
- `asOf` for a fund = the date of its latest NAV.
- NAV "on or before" date `d` = the last NAV with date <= `d` (handles weekends and holidays).
- WoW base = NAV on or before `asOf - 7 days`. MoM base = NAV on or before the same calendar day one month earlier (clamp to month end). YTD base = NAV on or before 31 Dec of the previous year.
- Returns are simple point-to-point: `(nav_now / nav_base - 1) * 100`.
- Benchmark and category returns are computed over the same `[base date, asOf]` windows using the same on-or-before rule on their own series. Record `lagDays` when a series' latest date is before `asOf` (international FoFs and some indices lag). Flag staleness if `lagDays > 3`.

### 3.2 Which schemes are valid
- Growth option only. Reject IDCW, dividend, payout and bonus options at the form with a plain message (their NAV drops on payout, which would look like underperformance).
- Plan type is taken from the scheme (Direct or Regular). Peers and benchmark proxies must be the same plan type.

### 3.3 Benchmark
- Resolve in this order: (1) per-fund override saved in Supabase; (2) mapping by canonical category and sub-type (see `lib/benchmarks.ts`): Large Cap or Nifty 50 index fund -> Nifty 50; Mid Cap -> Nifty Midcap 150; Small Cap -> Nifty Smallcap 100 (proxy Smallcap 250); Short Duration -> Nifty Short Duration Debt (proxy: the category median, with a note that no public index series is available); overseas FoF -> the S&P 500 or the fund's stated index, proxied by an index fund NAV in INR.
- Prefer an index fund NAV of the same index (direct growth) over a price index series: the fund NAV is net of costs with dividends reinvested, so comparing it with a price-only index understates the benchmark by roughly the dividend yield. Record `benchmarkKind: 'index_fund_nav' | 'price_index' | 'category_median'` and print it in the report footnote.
- Never silently substitute: store `benchmarkLabel` and `benchmarkNote` per fund per snapshot.

### 3.4 Category average
- Peer set = all schemes from AMFI with the same canonical category, same plan type, growth option, at most 40 by an alphabetical stable order, excluding the fund itself. For `Index Funds` narrow by the benchmark keyword in the scheme name (for example "Nifty 50").
- Fetch each peer's history from mfapi with concurrency 6 and a per-run cache in Supabase (`peer_returns`, keyed by scheme code and as-of date) so one weekly run does not hammer the API.
- Report both mean and median; use the **median** as "category average" for attribution (robust to one outlier). Store `peerCount`. If `peerCount < 5`, say "limited peer data" and do not attribute on it.

### 3.5 Three-way attribution (answers Meera's real question: broad market or this fund?)
For a window with returns F (fund), B (benchmark), C (category median):
- `market = B` (what the market did)
- `segment = C - B` (did this part of the market beat or lag the index)
- `selection = F - C` (did this fund beat or lag its own peers)
Classify the week using tolerance `tol` from `lib/config.ts` (equity default 0.75 pp; debt default 0.10 pp; overseas 1.0 pp):
- `broad_market` if `|selection| <= tol` and `|market|` is the larger move.
- `segment_wide` if `|selection| <= tol` and `|segment| > tol`.
- `fund_specific` if `|selection| > tol` (positive: "outperformed peers", negative: "lagged peers").
Store `market`, `segment`, `selection` and the class. Gemini explains only what these numbers say.

### 3.6 Persistence and the portfolio label (rules, never AI)
Use the last four weekly snapshots per fund (the backfill job creates 12 weeks on day one, from NAV history).
- A fund is `watch` if `selection < -tol` in at least 3 of the last 4 weeks, or its YTD selection is below `-3 pp` (equity) or `-0.5 pp` (debt).
- Portfolio label:
  - `Consider reviewing your allocation` if two or more funds are `watch`, or one segment (small cap) accounts for more than 50 percent of SIP value and is itself `watch`, or portfolio YTD is below the benchmark mix by more than 3 pp.
  - `One fund worth watching` if exactly one fund is `watch`.
  - `No action needed` otherwise.
- The reason string is generated deterministically first (for example "Small Cap Fund has trailed its peers in 3 of the last 4 weeks and is 4.1 points behind them this year") and then handed to Gemini to rephrase in plain words without changing any number.
- Allocation weights: optional `monthly_sip` per fund (default equal). Show the weights used.

### 3.7 Gemini
- Model from `GEMINI_MODEL` (default `gemini-flash-latest`); up to three keys rotate on rate limits and errors. `responseMimeType: application/json` with a `responseSchema`.
- Input: one JSON object of facts per fund (all numbers already rounded to 2 decimals), plus up to 8 market headlines `{title, source, date}` and the three index moves. Nothing else.
- Output schema: `{ funds: [{ schemeCode, sentences: [s1, s2, s3] }], assessment: { label, reason } , headline }`.
- System prompt rules: plain English for a non-finance reader; no jargon (alpha, beta, expense ratio, TER, CAGR, drawdown); S1 states the fund's week, month and year-to-date return; S2 compares with benchmark and category and says which is higher or lower; S3 says whether it looks like a market-wide move, a segment move or fund-specific, citing at most one headline and hedging ("headlines point to"); never recommend buying or selling; never invent a figure, name or event not in the input; mention a data caveat when `lagDays`, `peerCount < 5` or a proxy is in play.
- Validator (code, mandatory): exactly three sentences per fund; label is one of the three allowed strings; every number in the text (strip %, commas, "pp") must match a number in the input within 0.01; no forbidden words; no "buy", "sell", "redeem". On failure retry once with the violations listed, then fall back to a deterministic template so a report is always produced. Record `generator: 'gemini' | 'template'` and the model name.
- Always append a fixed footer: "This is a plain-language summary of public data, not investment advice."

## 4. Data model (Postgres; SQL in `db/schema.sql`)
The booklet names Supabase. The build uses Neon Postgres instead, with the same tables, columns and row level security: one managed Postgres, reached from Vercel over Neon's HTTP driver, with per-run branches for integration tests. Nothing in the data model changed.

- `funds(scheme_code pk, name, category, canonical_category, plan, benchmark_label, benchmark_kind, benchmark_ref, monthly_sip, active, added_at)`
- `nav_daily(scheme_code, nav_date, nav, primary key(scheme_code, nav_date))` (latest daily fetch; history is re-read from mfapi)
- `weekly_snapshots(scheme_code, week_ending, nav, as_of, wow, mom, ytd, bm_wow, bm_mom, bm_ytd, cat_wow, cat_mom, cat_ytd, peer_count, market, segment, selection, attribution, lag_days, notes jsonb, primary key(scheme_code, week_ending))`
- `reports(week_ending pk, created_at, label, reason, headline, body jsonb, generator, model, market jsonb, headlines jsonb)`
- `runs(id, kind, started_at, finished_at, status, detail jsonb)` for cron visibility.
Row level security on; the server uses the service role key only on the server. The browser never sees it.

## 5. Web app (Next.js 16 App Router, antd 6, server-rendered with loading skeletons; Swiss style)
- `/` latest report: assessment banner (label and reason), per-fund cards (three sentences, three small return numbers, attribution tag), market strip (Nifty 50, Midcap 150, Smallcap 100), headlines used, data caveats, "as of" date.
- `/funds` fund list, add form (scheme code input, live preview of name, category, latest NAV and the resolved benchmark before saving, rejects IDCW), remove button, per-fund benchmark override, SIP amount. The page and its write routes are open; the site has no login.
- `/history` multi-week trend: for each fund, the last 12 weekly returns vs benchmark vs category (simple table plus sparkline). 
- `/api/cron/daily` (secret header), `/api/cron/weekly`, `/api/run` (manual), `/api/funds` (GET, POST, DELETE), `/api/preview?code=`.
- `vercel.json` crons: daily at `30 19 * * *` UTC (about 01:00 IST, after AMFI publishes), weekly at `30 2 * * 6` UTC (08:00 IST Saturday). Hobby plan allows two daily-or-slower crons.
- Telegram: send the report to the existing bot on Saturday (plain text, under 4,000 characters, assessment first).
- Everything must render with no client JavaScript for first paint, pass Lighthouse 90+, and carry `data-testid` attributes for the Playwright browser tests.

## 6. Fallback and honesty rules
- No `DATABASE_URL`: the store adapter uses a local JSON file in dev and an in-memory map in tests, and the UI shows a "calls held in memory" style notice only in that mode. Production requires Neon (`DATABASE_URL`).
- Any data source down: use the last stored value, mark the section stale with its date, never fabricate.
- The report states its data sources and any proxy in a footnote.

## 7. Seed funds (each code verified live on mfapi.in)
Five direct-growth funds covering Meera's five types: large-cap index (UTI Nifty 50 Index Direct Growth, 120716), mid-cap growth, small-cap (Nippon India Small Cap Direct Growth, 118778), short-duration debt, international fund of funds. Choose well-known schemes whose NAV is current in mfapi.

## 8. Tests (no network in unit tests; recorded fixtures for API shapes)
- Date alignment: weekend and holiday base dates, month-end clamp, year boundary, leap day.
- Returns, attribution classes (each branch), persistence rules, portfolio label (each branch), IDCW rejection, category normalisation (Equity Scheme vs Schemes), plan-type filter, peer count guard, benchmark fallback notes.
- Gemini validator (each failure type, retry, template fallback), number checker, key rotation on 429.
- Store adapter contract: one suite run on the memory and file stores, and on the Neon store against real Postgres (test/integration).
- API routes (auth, validation), form preview, cron secret.
- Selenium: report page, funds add and remove (against the memory store), history table.
- Regression fixtures: five fund histories (synthetic, committed) with golden weekly outputs.

## 9. Class deliverables
- `docs/BRIEF.md`: automation brief (why: pain, user, outcome; the journey today), nine checks with evidence, the Cut, failure risk, owner.
- `docs/COMPONENTS_MAP.svg` and `.png`: Trigger, Input, Context, Processing, AI, Output, with a human boundary and a "why each choice" box. Gemini must sit in the AI column; the data fetchers in Input; the returns and attribution in Processing. The map must match the build exactly.
- `README.md`: how to run, env vars, how to add a fund, how the numbers are computed.
