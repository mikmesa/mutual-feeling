# Test plan

| Layer | Command | Network | What it covers |
| --- | --- | --- | --- |
| Unit | `npm run test:unit` | none | Dates, returns, CAGR, long windows, benchmarks, peers and peer-count guard, attribution, assessment rules incl. DQ-1, Gemini validator and template fallback, store contract, week diff, sentinel, session cookies |
| Contract | `npm run test:contract` | none (recorded responses) | mfapi, AMFI NAVAll, Yahoo, news providers parse their real shapes; AMFI header column moves fail loudly |
| Security | `npm run test:security` | none | Route auth, cron secret, secret scan of files and history |
| Integration | `npm run test:integration` | Postgres | Store contract on real Postgres (needs `TEST_DATABASE_URL`; skipped without it) |
| Smoke | `npm run test:smoke` | none | Production build on sample data; every route, 400s, cron auth |
| End to end | `npm run test:e2e` | none | Playwright: report, add valid/invalid fund, remove, history, phone width, axe WCAG 2.2 AA |
| LLM eval | `npm run eval:llm` | Gemini | Live model against the validator and a tone rubric |

## Worked financial cases (in `test/unit/mutual-feeling.test.ts` and `dates-returns.test.ts`)
- NAV 100 → 105 = 5.00%; 100 → 97 = −3.00%; 100 → 100 = 0.00%.
- Fund −3%, benchmark −2% → −1.00 percentage point.
- Four days of history → weekly return is insufficient data (null), never 0.
- 31 May − 3 months → 28 Feb (29 Feb in a leap year). Weekend base date → previous business day.
- NAV gap of more than 7 days around a base date → insufficient data.
- Year-end: YTD base = last NAV on or before 31 Dec (handles 31 Dec holidays).

## Failure scenarios (brief part 12) and expected behaviour
| # | Situation | Behaviour |
| --- | --- | --- |
| 1-2 | AMFI or mfapi down | Retries with backoff, run marked partial/error; no snapshot for affected funds; report inconclusive (DQ-1) instead of reassuring |
| 3 | NAV delayed | `lag_days` recorded; > 3 days → stale caveat and DQ-1 |
| 4, 22 | Short or incomplete history | Window = "insufficient data" |
| 5 | Invalid scheme code | 400 with a plain message; nothing saved |
| 6-7 | Discontinued / merged | Blind-spot watcher compares with AMFI daily list and files a signal; old NAV date makes data stale |
| 8 | Benchmark unavailable | "benchmark data unavailable this week" caveat; DQ-1 |
| 9 | Wrong mapping | Per-fund override on Funds page; mapping and proxy printed on every report |
| 10 | Too few peers | "limited peer data"; category not used for attribution |
| 11 | News down | Report written without headlines; noted in sources |
| 12-14 | Gemini down / malformed / unsupported claims | Validator rejects; one retry; then deterministic template. Numbers never come from the model |
| 15 | Database down | Job fails and is logged; pages show an error, never zeros |
| 16 | Job runs twice | One report per `week_ending` (primary key, upsert); snapshots keyed by fund and week |
| 17-18 | Fund removed/added near a run | Run reads the active list once at start; a new fund is backfilled on add |
| 19 | Partial data | Run status `partial`; missing funds listed in `body.missing` |
| 20 | Source corrects a NAV | `nav_daily` upsert replaces that date; stored reports are not rewritten |
| 21 | No active funds | Inconclusive with "There are no active funds" |
| 23 | Overseas market closed | Benchmark NAV lag noted; overseas tolerance 1.0 pp |
| 24 | NAV dates differ by fund | Each fund uses its own as-of date; shown per fund |
| 25 | Old report after new data | Reports are stored rows, read as written |

## Results on 2026-12-07
See the implementation report in the conversation / pull request; the local npm registry connection was
unreliable on the build machine, which limited what could be run locally.
