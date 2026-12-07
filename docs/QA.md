# Testing strategy

## The app, in the terms the strategy was chosen for

| Field | Value |
| --- | --- |
| App type | Web app: Next.js 16 App Router, server-rendered pages, API routes, two Vercel Cron jobs |
| Stack | Next.js 16, React 19, antd 6, TypeScript engine in `lib/` (strict, zod at every boundary), Neon Postgres |
| Hosting | Vercel (app and cron), Neon (database) |
| AI/LLM | Gemini Flash turns computed numbers into sentences; a code validator, one retry and a template fallback guard it. Gemini also tags news |
| Complex UI | Tables, sparklines, forms with live preview, CSV import. No real-time features |
| Team | Solo developer writing their own tests |
| Starting point | `node:test` suites plus a Selenium suite (one Chrome). Selenium is now replaced by Playwright |
| Tool constraint | Open source and free only |

## Layers

| Layer | Command | Tool | What it protects |
| --- | --- | --- | --- |
| Unit | `npm run test:unit` | `node:test` + `tsx` | Return maths, rules, validators, templates, parsers, the Neon store's SQL shape, on hand-built inputs |
| Contract | `npm run test:contract` | `node:test` on recorded real responses | Parsers in `lib/sources` against what mfapi, AMFI, Yahoo and the news feeds really send |
| Integration | `npm run test:integration` | `node:test` on a Neon branch | The Neon store on real Postgres: the same contract suites as the memory and file stores, plus schema, RLS and check constraints |
| Smoke | `npm run test:smoke` | `node:test` against `next start` | Every page and route on a production build: status codes, validation, auth |
| Security | `npm run test:security`, `scan:secrets` | `node:test`, gitleaks | Every API route classified (public read, open write or cron); cron routes 401 without the secret; no secrets in files or git history |
| E2E | `npm run test:e2e` | Playwright + axe-core | Every user flow in a real browser, phone width on every page, WCAG 2.2 AA on every page |
| LLM eval | `npm run eval:llm` | promptfoo, live Gemini | The production writer on fixed fact sets: answers, passes the validator, plain and honest tone |
| Page quality | `npm run lighthouse` | Lighthouse | Performance, accessibility, best practices, SEO scores |

`npm test` runs unit, contract, security, integration (skipped without `TEST_DATABASE_URL`) and smoke.
`npm run check` adds format, lint and types, and is the pre-push hook. CI (`.github/workflows/ci.yml`) runs
`check`, gitleaks, then integration on a throwaway Neon branch and Playwright in parallel. The LLM eval
has its own workflow (`llm-eval.yml`): weekly on Friday and by hand.

## Why each tool, what it costs, how it is maintained

### Unit, contract, smoke, security: `node:test` with `tsx`
- **Why:** already in place with about 150 tests. It is built into Node, so there is nothing to install or
  configure, and `tsx` runs the TypeScript directly. Vitest or Jest would add a dependency, a config file
  and a second module resolver, and catch nothing more here.
- **Trade-offs:** weaker watch mode, mocking and snapshot tooling than Vitest. Coverage needs
  `--experimental-test-coverage`.
- **Maintenance:** plain assertions on hand-built inputs, no snapshots to re-approve. Contract fixtures are
  re-recorded with `npm run fixtures:record` when a provider changes.

### Integration: the store contract on a Neon branch
- **Why:** the same database engine, driver and SQL as production. A Neon branch is a copy-on-write fork
  made in about a second, with no Docker. Testcontainers needs Docker in CI. PGlite runs a different build
  of Postgres and cannot test the HTTP driver. Each test also works in its own `it_<random>` schema and
  drops it afterwards, so a test branch can be reused safely.
- **Trade-offs:** needs the network and a `NEON_API_KEY` secret plus a `NEON_PROJECT_ID` variable in GitHub.
  Without them the CI job is skipped, and locally the suite is skipped with a message.
- **Maintenance:** one shared contract suite (`test/storeContract.ts`) covers all three backends, so a new
  store method gets one test that runs everywhere. It has already caught a real bug: a partial fund update
  hit the NOT NULL check on the insert path.

### E2E: Playwright with axe-core
- **Why:** TypeScript like the rest of the repo, one runner for Chromium, Firefox and WebKit, phone
  emulation, and locators that wait on their own, so there are no sleeps and no stale-element retries (the
  Selenium suite needed both). Its trace viewer shows each failing step with the DOM, network and console.
  Cypress runs in a single browser tab and charges for parallel runs. Selenium needed a Python toolchain
  next to the Node one.
- **Trade-offs:** CI runs Chromium only. The other engines are one `projects` entry each but cost CI
  minutes. axe finds about a third to half of real accessibility problems; it does not replace testing
  with a keyboard and a screen reader.
- **Maintenance:** locators are `data-testid` values and roles, not CSS paths, so a restyle does not break
  them. `npx playwright codegen` records new flows. Playwright's test agents (planner, generator, healer)
  can propose a fix for a broken locator: the closest open-source match to "AI self-healing", but every
  suggestion is a diff to review, not a silent repair.

### LLM eval: promptfoo against live Gemini
- **Why:** the unit tests stub Gemini, so they cannot tell whether the real model writes text that passes.
  promptfoo is declarative (cases and assertions in YAML), runs any command as the provider, and grades
  with any model. Here the provider is the production writer itself (`eval/generate.ts`), so the real
  system prompt, validator, retry and fallback are what get tested. DeepEval and Ragas are Python and
  aimed at retrieval systems this app does not have.
- **Trade-offs:** output varies from run to run, and each run spends API calls (about 6,000 grading tokens
  plus the writer's calls). That is why it runs weekly rather than on every push. The rubric grader is a
  model too, and can be wrong.
- **Maintenance:** cases are fact sets in `eval/cases/` (a unit test checks that each one is valid). The
  hard checks reuse the code validator. A new failure mode becomes one more rubric line or one more case.
- **What it found on the first live runs (October 2026):**
  1. `gemini-flash-latest` (now `gemini-3.8-flash`) took about 50 s with default thinking for three funds,
     past the 45 s timeout. Every five-fund weekly report would have fallen back to the template. Thinking
     is now off (`thinkingBudget: 0`): about 4 s, the same validator verdict, and the live five-fund
     weekly run took 30 s end to end.
  2. A rejected key (HTTP 401) stopped key rotation, so one bad key meant a template report. Keys now
     rotate on 401 and 403 as well.
  3. Still open: the grader flags "NAV" and "proxy benchmark" as jargon. Both come from the pipeline's own
     caveat strings (`lib/pipeline.ts`), not from the model.

## Not covered
- Browsers: CI runs Chromium only (desktop, plus a phone viewport).
- Gemini in CI: only the weekly eval calls the live model. Pushes test the writer against stubs.
- Contract samples are a snapshot: a provider change after recording shows up only on the next re-record.
- There is no login, so every write route is open to anyone with the link, by design. Only the cron routes are guarded, by `CRON_SECRET`. Deployment config is not tested.
- Cron on Vercel: the schedule in `vercel.json` is checked by reading it, not by waiting for a Saturday.
